import type { Firestore } from 'firebase-admin/firestore';
import { FieldValue } from 'firebase-admin/firestore';
import { defineSecret } from 'firebase-functions/params';
import { HttpsError, onCall, onRequest } from 'firebase-functions/v2/https';
import {
  createCashfreeOrderWithRetry,
  fetchCashfreeOrder,
  fetchCashfreeOrderPayments,
  settleTopupTransaction,
  verifyCashfreeWebhookSignature,
  type PaymentEnvironment,
} from './cashfree';
import { clampText } from './validation';
import { recordAdminAuditLog } from './audit';

const REGION = 'asia-south1';

// Firebase Functions Secrets — never stored in frontend code, logs, or Git
export const CASHFREE_SANDBOX_CLIENT_ID = defineSecret('CASHFREE_SANDBOX_CLIENT_ID');
export const CASHFREE_SANDBOX_CLIENT_SECRET = defineSecret('CASHFREE_SANDBOX_CLIENT_SECRET');
export const CASHFREE_PROD_CLIENT_ID = defineSecret('CASHFREE_PROD_CLIENT_ID');
export const CASHFREE_PROD_CLIENT_SECRET = defineSecret('CASHFREE_PROD_CLIENT_SECRET');

export interface WalletFunctionsDeps {
  db: Firestore;
  requireVerifiedCaller: (
    auth: { uid: string; token: Record<string, unknown> } | undefined,
  ) => { uid: string; email: string; emailVerified: boolean };
  assertApprovedCaller: (uid: string) => Promise<void>;
  isAdminUid: (uid: string) => Promise<boolean>;
}

function getCashfreeSecrets(env: PaymentEnvironment): {
  clientId: string;
  clientSecret: string;
} {
  if (env === 'production') {
    return {
      clientId: CASHFREE_PROD_CLIENT_ID.value().trim(),
      clientSecret: CASHFREE_PROD_CLIENT_SECRET.value().trim(),
    };
  }
  return {
    clientId: CASHFREE_SANDBOX_CLIENT_ID.value().trim(),
    clientSecret: CASHFREE_SANDBOX_CLIENT_SECRET.value().trim(),
  };
}

function sanitizeKey(raw: string): string {
  return raw.trim().replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48);
}

function validateIndianPhone(raw: unknown): string {
  const digits = String(raw ?? '').replace(/\D/g, '');
  const normalized = digits.length === 12 && digits.startsWith('91')
    ? digits.slice(2)
    : digits;
  if (!/^[6-9]\d{9}$/.test(normalized)) {
    throw new HttpsError(
      'invalid-argument',
      'Cashfree hosted checkout requires a valid 10-digit Indian mobile number.',
    );
  }
  return normalized;
}

export function createWalletFunctions(deps: WalletFunctionsDeps) {
  const { db, requireVerifiedCaller, assertApprovedCaller, isAdminUid } = deps;

  /**
   * Authenticated callable to create a Smash Coins top-up intent & Cashfree order session.
   * - Starts in sandbox; production requires server-side live-payment switch to be enabled.
   * - External Cashfree API call runs strictly outside any Firestore transaction.
   * - Returns ONLY client-safe paymentSessionId and metadata (zero secrets).
   */
  const createTopupIntent = onCall(
    {
      region: REGION,
      secrets: [
        CASHFREE_SANDBOX_CLIENT_ID,
        CASHFREE_SANDBOX_CLIENT_SECRET,
        CASHFREE_PROD_CLIENT_ID,
        CASHFREE_PROD_CLIENT_SECRET,
      ],
    },
    async (request) => {
      const caller = requireVerifiedCaller(
        request.auth as { uid: string; token: Record<string, unknown> } | undefined,
      );
      await assertApprovedCaller(caller.uid);

      const body = (request.data ?? {}) as Record<string, unknown>;
      const rawRupees = Number(body.amountInr);
      const customerPhone = validateIndianPhone(body.customerPhone);
      const idempotencyKey = sanitizeKey(String(body.idempotencyKey ?? ''));
      const sourceCheckoutDraftId =
        clampText(body.sourceCheckoutDraftId, 64) || null;
      const requestedEnv: PaymentEnvironment =
        body.environment === 'production' ? 'production' : 'sandbox';

      const configSnap = await db.doc('catalogConfig/active').get();
      const policy = configSnap.exists ? configSnap.data()?.walletPolicy ?? {} : {};
      const minTopupInr = Number(policy.minTopupInr ?? 100);
      const maxTopupInr = Number(policy.maxTopupInr ?? 5000);
      const liveSwitchEnabled =
        policy.livePaymentsEnabled === true &&
        process.env.CASHFREE_LIVE_ENABLED === 'true';

      if (requestedEnv === 'production' && !liveSwitchEnabled) {
        throw new HttpsError(
          'failed-precondition',
          'Live production Cashfree top-ups are currently disabled on the server. Use Sandbox until live merchant activation is complete.',
        );
      }

      if (
        !Number.isInteger(rawRupees) ||
        rawRupees < minTopupInr ||
        rawRupees > maxTopupInr
      ) {
        throw new HttpsError(
          'invalid-argument',
          `Top-up amount must be a whole rupee amount between ₹${minTopupInr} and ₹${maxTopupInr}.`,
        );
      }

      if (!idempotencyKey || idempotencyKey.length < 6) {
        throw new HttpsError(
          'invalid-argument',
          'A valid idempotencyKey is required.',
        );
      }

      const amountPaise = rawRupees * 100;
      const expectedCoins = rawRupees;
      const envPrefix = requestedEnv === 'production' ? 'LIVE' : 'SBX';
      const topupOrderId = `TOPUP_${envPrefix}_${idempotencyKey}`;
      const providerOrderId = `CF_${envPrefix}_${idempotencyKey}`;

      const intentRef = db.doc(`topupIntents/${topupOrderId}`);
      const existingSnap = await intentRef.get();
      if (existingSnap.exists) {
        const existing = existingSnap.data()!;
        if (existing.uid !== caller.uid) {
          throw new HttpsError('permission-denied', 'Duplicate key conflict.');
        }
        if (existing.paymentSessionId && existing.status !== 'failed') {
          return {
            topupOrderId,
            providerOrderId: existing.providerOrderId,
            paymentSessionId: existing.paymentSessionId,
            environment: existing.environment,
            amountPaise: existing.amountPaise,
            expectedCoins: existing.expectedCoins,
            status: existing.status,
          };
        }
      }

      const { clientId, clientSecret } = getCashfreeSecrets(requestedEnv);
      if (!clientId || !clientSecret) {
        throw new HttpsError(
          'failed-precondition',
          `Cashfree ${requestedEnv} credentials are not configured in Firebase Functions secrets yet.`,
        );
      }

      const privateSnap = await db.doc(`users/${caller.uid}/private/profile`).get();
      const customerName =
        clampText(privateSnap.data()?.displayName, 100) ||
        caller.email.split('@')[0] ||
        'TCET Student';

      const appBaseUrl = (
        process.env.APP_PUBLIC_URL || 'https://tcetdesk.in'
      ).replace(/\/+$/, '');
      const webhookBaseUrl = (
        process.env.CASHFREE_WEBHOOK_URL ||
        `https://${REGION}-${process.env.GCLOUD_PROJECT}.cloudfunctions.net/cashfreeWebhook`
      ).trim();

      const returnUrl = `${appBaseUrl}/wallet/return?order_id=${encodeURIComponent(topupOrderId)}`;

      // Persist intent BEFORE calling external gateway so retries stay recoverable
      const now = FieldValue.serverTimestamp();
      await intentRef.set(
        {
          topupOrderId,
          providerOrderId,
          uid: caller.uid,
          amountPaise,
          amountInr: rawRupees,
          currency: 'INR',
          expectedCoins,
          environment: requestedEnv,
          status: 'created',
          paymentSessionId: '',
          cfOrderId: null,
          providerPaymentId: null,
          bankReference: null,
          paymentMethodGroup: null,
          failureReason: null,
          ledgerTxId: null,
          sourceCheckoutDraftId,
          createdAt: now,
          updatedAt: now,
          creditedAt: null,
        },
        { merge: true },
      );

      // External API call strictly OUTSIDE any Firestore transaction
      const cfOrder = await createCashfreeOrderWithRetry({
        orderId: providerOrderId,
        amountPaise,
        customerUid: caller.uid,
        customerName,
        customerEmail: caller.email,
        customerPhone,
        returnUrl,
        notifyUrl: webhookBaseUrl,
        environment: requestedEnv,
        clientId,
        clientSecret,
      });

      await intentRef.update({
        status: 'payment_opened',
        paymentSessionId: cfOrder.payment_session_id,
        cfOrderId: String(cfOrder.cf_order_id ?? ''),
        updatedAt: FieldValue.serverTimestamp(),
      });

      return {
        topupOrderId,
        providerOrderId,
        paymentSessionId: cfOrder.payment_session_id,
        environment: requestedEnv,
        amountPaise,
        expectedCoins,
        status: 'payment_opened',
      };
    },
  );

  /**
   * Authenticated status recheck called by the /wallet/return route or Wallet page.
   * Queries Cashfree server-side and feeds into the EXACT same settlement transaction as webhooks.
   */
  const recheckTopupStatus = onCall(
    {
      region: REGION,
      secrets: [
        CASHFREE_SANDBOX_CLIENT_ID,
        CASHFREE_SANDBOX_CLIENT_SECRET,
        CASHFREE_PROD_CLIENT_ID,
        CASHFREE_PROD_CLIENT_SECRET,
      ],
    },
    async (request) => {
      const caller = requireVerifiedCaller(
        request.auth as { uid: string; token: Record<string, unknown> } | undefined,
      );
      await assertApprovedCaller(caller.uid);

      const body = (request.data ?? {}) as Record<string, unknown>;
      const topupOrderId = clampText(body.topupOrderId, 80);
      if (!topupOrderId) {
        throw new HttpsError('invalid-argument', 'Provide topupOrderId.');
      }

      const intentSnap = await db.doc(`topupIntents/${topupOrderId}`).get();
      if (!intentSnap.exists) {
        throw new HttpsError('not-found', 'Top-up intent not found.');
      }

      const intent = intentSnap.data()!;
      const callerIsAdmin = await isAdminUid(caller.uid);
      if (intent.uid !== caller.uid && !callerIsAdmin) {
        throw new HttpsError('permission-denied', 'Access denied.');
      }

      if (intent.status === 'credited') {
        return {
          status: 'credited',
          creditedCoins: Number(intent.expectedCoins),
          ledgerTxId: intent.ledgerTxId,
          alreadyCredited: true,
        };
      }

      const env = (intent.environment as PaymentEnvironment) || 'sandbox';
      const { clientId, clientSecret } = getCashfreeSecrets(env);
      if (!clientId || !clientSecret) {
        throw new HttpsError(
          'failed-precondition',
          `Cashfree ${env} credentials are not configured in Firebase Functions secrets.`,
        );
      }

      // External Cashfree verification strictly outside Firestore transaction
      const [cfOrder, cfPayments] = await Promise.all([
        fetchCashfreeOrder({
          orderId: String(intent.providerOrderId),
          environment: env,
          clientId,
          clientSecret,
        }),
        fetchCashfreeOrderPayments({
          orderId: String(intent.providerOrderId),
          environment: env,
          clientId,
          clientSecret,
        }),
      ]);

      const successfulPayment = cfPayments.find(
        (p) => String(p.payment_status).toUpperCase() === 'SUCCESS',
      );
      const latestPayment = successfulPayment ?? cfPayments[0] ?? null;

      let reportedStatus: 'SUCCESS' | 'FAILED' | 'USER_DROPPED' | 'PENDING' =
        'PENDING';
      if (
        successfulPayment &&
        String(cfOrder.order_status).toUpperCase() === 'PAID'
      ) {
        reportedStatus = 'SUCCESS';
      } else if (latestPayment) {
        const st = String(latestPayment.payment_status).toUpperCase();
        if (st === 'FAILED') reportedStatus = 'FAILED';
        else if (st === 'USER_DROPPED' || st === 'CANCELLED') {
          reportedStatus = 'USER_DROPPED';
        }
      }

      const reportedAmountPaise = latestPayment
        ? Math.round(Number(latestPayment.payment_amount) * 100)
        : Math.round(Number(cfOrder.order_amount) * 100);

      const settlement = await settleTopupTransaction(db, {
        topupOrderId,
        providerOrderId: String(cfOrder.order_id),
        providerPaymentId: latestPayment
          ? String(latestPayment.cf_payment_id)
          : '',
        cfOrderId: String(cfOrder.cf_order_id ?? ''),
        reportedAmountPaise,
        reportedCurrency: String(
          latestPayment?.payment_currency ?? cfOrder.order_currency ?? 'INR',
        ),
        reportedStatus,
        environment: env,
        bankReference: latestPayment?.bank_reference ?? null,
        paymentMethodGroup: latestPayment?.payment_group ?? null,
        failureReason: latestPayment?.payment_message ?? null,
      });

      if (callerIsAdmin) {
        await recordAdminAuditLog(db, {
          actorUid: caller.uid,
          actorEmail: caller.email,
          action: 'payment_reconciliation_recheck',
          targetCollection: 'topupIntents',
          targetId: topupOrderId,
          reason: settlement.reason || 'Coordinator triggered Cashfree server status recheck.',
          summary: `Rechecked ${topupOrderId} (${env}): ${settlement.outcome}${
            settlement.creditedCoins > 0 ? ` (+${settlement.creditedCoins} coins)` : ''
          }`,
        });
      }

      return {
        status:
          settlement.outcome === 'already_credited'
            ? 'credited'
            : settlement.outcome === 'mismatch_rejected'
              ? 'failed'
              : settlement.outcome,
        creditedCoins: settlement.creditedCoins,
        balanceAfter: settlement.balanceAfter,
        ledgerTxId: settlement.ledgerTxId,
        reason: settlement.reason ?? null,
      };
    },
  );

  /**
   * Verified Cashfree Webhook receiver (`v2025-01-01`).
   * - Verifies HMAC-SHA256 using the EXACT raw request body (`req.rawBody`).
   * - Routes into the shared `settleTopupTransaction` atomic settlement helper.
   */
  const cashfreeWebhook = onRequest(
    {
      region: REGION,
      secrets: [CASHFREE_SANDBOX_CLIENT_SECRET, CASHFREE_PROD_CLIENT_SECRET],
    },
    async (req, res) => {
      if (req.method !== 'POST') {
        res.status(405).send('Method Not Allowed');
        return;
      }

      const rawBody = req.rawBody ? req.rawBody.toString('utf8') : '';
      const timestamp = req.header('x-webhook-timestamp');
      const signature = req.header('x-webhook-signature');

      if (!rawBody || !timestamp || !signature) {
        res.status(401).json({ error: 'Missing Cashfree webhook signature headers.' });
        return;
      }

      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(rawBody) as Record<string, unknown>;
      } catch {
        res.status(400).json({ error: 'Malformed JSON body.' });
        return;
      }

      const data = (parsed.data ?? {}) as Record<string, unknown>;
      const orderObj = (data.order ?? {}) as Record<string, unknown>;
      const paymentObj = (data.payment ?? {}) as Record<string, unknown>;
      const providerOrderId = clampText(orderObj.order_id, 100);

      if (!providerOrderId) {
        res.status(400).json({ error: 'Missing order_id in webhook payload.' });
        return;
      }

      const intentQuery = await db
        .collection('topupIntents')
        .where('providerOrderId', '==', providerOrderId)
        .limit(1)
        .get();

      if (intentQuery.empty) {
        res.status(404).json({ error: 'Unknown provider order.' });
        return;
      }

      const intentDoc = intentQuery.docs[0];
      const intentData = intentDoc.data();
      const env = (intentData.environment as PaymentEnvironment) || 'sandbox';
      const secret =
        env === 'production'
          ? CASHFREE_PROD_CLIENT_SECRET.value().trim()
          : CASHFREE_SANDBOX_CLIENT_SECRET.value().trim();

      const validSig = verifyCashfreeWebhookSignature({
        rawBody,
        timestampHeader: timestamp,
        signatureHeader: signature,
        secret,
      });

      if (!validSig) {
        res.status(401).json({ error: 'Invalid Cashfree webhook signature.' });
        return;
      }

      const rawStatus = String(paymentObj.payment_status ?? '').toUpperCase();
      let reportedStatus: 'SUCCESS' | 'FAILED' | 'USER_DROPPED' | 'PENDING' =
        'PENDING';
      if (rawStatus === 'SUCCESS') reportedStatus = 'SUCCESS';
      else if (rawStatus === 'FAILED') reportedStatus = 'FAILED';
      else if (rawStatus === 'USER_DROPPED' || rawStatus === 'CANCELLED') {
        reportedStatus = 'USER_DROPPED';
      }

      const reportedAmountPaise = Math.round(
        Number(paymentObj.payment_amount ?? orderObj.order_amount ?? 0) * 100,
      );

      const settlement = await settleTopupTransaction(db, {
        topupOrderId: intentDoc.id,
        providerOrderId,
        providerPaymentId: String(paymentObj.cf_payment_id ?? ''),
        cfOrderId: orderObj.cf_order_id ? String(orderObj.cf_order_id) : null,
        reportedAmountPaise,
        reportedCurrency: String(
          paymentObj.payment_currency ?? orderObj.order_currency ?? 'INR',
        ),
        reportedStatus,
        environment: env,
        bankReference: paymentObj.bank_reference
          ? String(paymentObj.bank_reference)
          : null,
        paymentMethodGroup: paymentObj.payment_group
          ? String(paymentObj.payment_group)
          : null,
        failureReason: paymentObj.payment_message
          ? String(paymentObj.payment_message)
          : null,
      });

      res.status(200).json({ ok: true, outcome: settlement.outcome });
    },
  );

  /**
   * Emulator-only test coin fixture helper.
   * Strictly refuses to run outside the isolated Firebase Emulator Suite!
   */
  const grantEmulatorCoinFixture = onCall({ region: REGION }, async (request) => {
    if (process.env.FUNCTIONS_EMULATOR !== 'true') {
      throw new HttpsError(
        'failed-precondition',
        'Coin fixtures are permitted ONLY inside the isolated Firebase Emulator Suite.',
      );
    }

    const caller = requireVerifiedCaller(
      request.auth as { uid: string; token: Record<string, unknown> } | undefined,
    );
    const body = (request.data ?? {}) as Record<string, unknown>;
    const amount = Math.floor(Number(body.amountCoins ?? 0));
    if (!Number.isInteger(amount) || amount <= 0 || amount > 10000) {
      throw new HttpsError(
        'invalid-argument',
        'Fixture coins must be an integer between 1 and 10000.',
      );
    }

    const walletRef = db.doc(`wallets/${caller.uid}`);
    const userRef = db.doc(`users/${caller.uid}`);
    const txId = `EMU_FIX_${Date.now().toString(36).toUpperCase()}`;

    const balanceAfter = await db.runTransaction(async (tx) => {
      const [walletSnap, userSnap] = await Promise.all([
        tx.get(walletRef),
        tx.get(userRef),
      ]);
      const current = walletSnap.exists
        ? Number(walletSnap.data()?.balanceCoins ?? 0)
        : Number(userSnap.data()?.smashCoins ?? 0);
      const next = current + amount;
      const now = FieldValue.serverTimestamp();

      tx.set(
        walletRef,
        {
          uid: caller.uid,
          balanceCoins: next,
          sandboxBalanceCoins:
            (walletSnap.exists ? Number(walletSnap.data()?.sandboxBalanceCoins ?? 0) : 0) +
            amount,
          lifetimeTopupCoins:
            (walletSnap.exists ? Number(walletSnap.data()?.lifetimeTopupCoins ?? 0) : 0) +
            amount,
          lifetimeSpentCoins: walletSnap.exists
            ? Number(walletSnap.data()?.lifetimeSpentCoins ?? 0)
            : 0,
          lifetimeRefundedCoins: walletSnap.exists
            ? Number(walletSnap.data()?.lifetimeRefundedCoins ?? 0)
            : 0,
          updatedAt: now,
        },
        { merge: true },
      );

      if (userSnap.exists) {
        tx.update(userRef, { smashCoins: next, updatedAt: now });
      }

      tx.set(db.doc(`coinTransactions/${txId}`), {
        txId,
        userId: caller.uid,
        orderId: 'EMULATOR_FIXTURE',
        type: 'emulator_fixture',
        amount,
        balanceAfter: next,
        description: `Isolated Emulator coin fixture (+${amount} coins)`,
        environment: 'sandbox',
        createdAt: now,
      });

      return next;
    });

    return { ok: true, txId, balanceAfter };
  });

  return {
    createTopupIntent,
    recheckTopupStatus,
    cashfreeWebhook,
    grantEmulatorCoinFixture,
  };
}
