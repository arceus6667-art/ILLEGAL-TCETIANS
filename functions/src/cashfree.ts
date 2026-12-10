import crypto from 'node:crypto';
import type { Firestore } from 'firebase-admin/firestore';
import { FieldValue } from 'firebase-admin/firestore';

export type PaymentEnvironment = 'sandbox' | 'production';

export const CASHFREE_API_VERSION = '2025-01-01';

export function getCashfreeBaseUrl(env: PaymentEnvironment): string {
  return env === 'production'
    ? 'https://api.cashfree.com/pg'
    : 'https://sandbox.cashfree.com/pg';
}

/**
 * Verifies Cashfree webhook HMAC-SHA256 signature using the EXACT raw request body.
 * Cashfree v2025-01-01 signed payload: `${x-webhook-timestamp}.${rawBody}` (or `${x-webhook-timestamp}${rawBody}` on legacy headers).
 * Always uses crypto.timingSafeEqual to prevent timing side-channels.
 */
export function verifyCashfreeWebhookSignature(params: {
  rawBody: string;
  timestampHeader: string | undefined;
  signatureHeader: string | undefined;
  secret: string;
}): boolean {
  const { rawBody, timestampHeader, signatureHeader, secret } = params;
  if (!rawBody || !timestampHeader || !signatureHeader || !secret) {
    return false;
  }

  const candidates = [
    `${timestampHeader}.${rawBody}`,
    `${timestampHeader}${rawBody}`,
  ];

  const receivedBuf = Buffer.from(signatureHeader.trim(), 'utf8');

  for (const signedPayload of candidates) {
    const computed = crypto
      .createHmac('sha256', secret)
      .update(signedPayload, 'utf8')
      .digest('base64');
    const computedBuf = Buffer.from(computed, 'utf8');
    if (
      computedBuf.length === receivedBuf.length &&
      crypto.timingSafeEqual(computedBuf, receivedBuf)
    ) {
      return true;
    }
  }
  return false;
}

export interface CashfreeCreateOrderRequest {
  orderId: string;
  amountPaise: number;
  customerUid: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  returnUrl: string;
  notifyUrl: string;
  environment: PaymentEnvironment;
  clientId: string;
  clientSecret: string;
}

export interface CashfreeOrderResponse {
  cf_order_id: string;
  order_id: string;
  order_amount: number;
  order_currency: string;
  order_status: string;
  payment_session_id: string;
}

export interface CashfreePaymentItem {
  cf_payment_id: string | number;
  order_id: string;
  payment_amount: number;
  payment_currency: string;
  payment_status: string;
  payment_group?: string;
  bank_reference?: string | null;
  payment_message?: string | null;
}

/**
 * Creates a Cashfree PG Order (`v2025-01-01`) outside any Firestore transaction.
 * Supports safe recoverable retry: if a transient error occurs or Cashfree reports
 * the stable `order_id` already exists (HTTP 409), fetches the existing order session.
 */
export async function createCashfreeOrderWithRetry(
  req: CashfreeCreateOrderRequest,
): Promise<CashfreeOrderResponse> {
  const baseUrl = getCashfreeBaseUrl(req.environment);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'x-api-version': CASHFREE_API_VERSION,
    'x-client-id': req.clientId,
    'x-client-secret': req.clientSecret,
  };

  const payload = {
    order_id: req.orderId,
    order_amount: Number((req.amountPaise / 100).toFixed(2)),
    order_currency: 'INR',
    customer_details: {
      customer_id: req.customerUid,
      customer_name: req.customerName,
      customer_email: req.customerEmail,
      customer_phone: req.customerPhone,
    },
    order_meta: {
      return_url: req.returnUrl,
      notify_url: req.notifyUrl,
      payment_methods: 'upi,cc,dc,nb',
    },
    order_note: 'ILLEGAL TCETIANS Smash Coins closed-loop top-up (1 INR = 1 Smash Coin)',
  };

  let lastError: Error | null = null;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const response = await fetch(`${baseUrl}/orders`, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      });

      if (response.ok) {
        const data = (await response.json()) as CashfreeOrderResponse;
        if (!data.payment_session_id) {
          throw new Error('Cashfree response missing payment_session_id.');
        }
        return data;
      }

      // Recoverable duplicate order_id: fetch existing order session
      if (response.status === 409) {
        return await fetchCashfreeOrder({
          orderId: req.orderId,
          environment: req.environment,
          clientId: req.clientId,
          clientSecret: req.clientSecret,
        });
      }

      if (response.status >= 500 && attempt < 2) {
        await new Promise((r) => setTimeout(r, 350));
        continue;
      }

      const errText = await response.text();
      throw new Error(
        `Cashfree create order failed (${response.status}): ${errText.slice(0, 200)}`,
      );
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
      if (attempt < 2) {
        await new Promise((r) => setTimeout(r, 350));
      }
    }
  }

  throw lastError ?? new Error('Cashfree create order failed after retries.');
}

export async function fetchCashfreeOrder(params: {
  orderId: string;
  environment: PaymentEnvironment;
  clientId: string;
  clientSecret: string;
}): Promise<CashfreeOrderResponse> {
  const baseUrl = getCashfreeBaseUrl(params.environment);
  const res = await fetch(`${baseUrl}/orders/${encodeURIComponent(params.orderId)}`, {
    method: 'GET',
    headers: {
      'x-api-version': CASHFREE_API_VERSION,
      'x-client-id': params.clientId,
      'x-client-secret': params.clientSecret,
    },
  });
  if (!res.ok) {
    throw new Error(`Cashfree fetch order failed (${res.status})`);
  }
  return (await res.json()) as CashfreeOrderResponse;
}

export async function fetchCashfreeOrderPayments(params: {
  orderId: string;
  environment: PaymentEnvironment;
  clientId: string;
  clientSecret: string;
}): Promise<CashfreePaymentItem[]> {
  const baseUrl = getCashfreeBaseUrl(params.environment);
  const res = await fetch(
    `${baseUrl}/orders/${encodeURIComponent(params.orderId)}/payments`,
    {
      method: 'GET',
      headers: {
        'x-api-version': CASHFREE_API_VERSION,
        'x-client-id': params.clientId,
        'x-client-secret': params.clientSecret,
      },
    },
  );
  if (!res.ok) {
    throw new Error(`Cashfree fetch payments failed (${res.status})`);
  }
  const data = (await res.json()) as CashfreePaymentItem[];
  return Array.isArray(data) ? data : [];
}

export interface VerifiedSettlementInput {
  topupOrderId: string;
  providerOrderId: string;
  providerPaymentId: string;
  cfOrderId: string | null;
  reportedAmountPaise: number;
  reportedCurrency: string;
  reportedStatus: 'SUCCESS' | 'FAILED' | 'USER_DROPPED' | 'PENDING';
  environment: PaymentEnvironment;
  bankReference: string | null;
  paymentMethodGroup: string | null;
  failureReason: string | null;
}

export interface SettlementResult {
  outcome:
    | 'credited'
    | 'already_credited'
    | 'failed'
    | 'cancelled'
    | 'pending_verification'
    | 'mismatch_rejected';
  creditedCoins: number;
  balanceAfter: number | null;
  ledgerTxId: string | null;
  reason?: string;
}

/**
 * Shared atomic settlement transaction used by BOTH verified Cashfree webhooks
 * and authenticated `recheckTopupStatus` calls.
 *
 * Guarantees:
 * - Zero external API calls inside the Firestore transaction.
 * - Strict verification of order ID, integer paise amount, INR currency, and environment.
 * - Uniqueness enforced on BOTH `topupIntents/{topupOrderId}` AND `topupSettlements/{providerPaymentId}`.
 * - Safe under duplicate webhooks, out-of-order events, and concurrent service purchases.
 */
export async function settleTopupTransaction(
  db: Firestore,
  input: VerifiedSettlementInput,
): Promise<SettlementResult> {
  const intentRef = db.doc(`topupIntents/${input.topupOrderId}`);
  const cleanPaymentId = input.providerPaymentId
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_');

  return await db.runTransaction(async (tx) => {
    const intentSnap = await tx.get(intentRef);
    if (!intentSnap.exists) {
      return {
        outcome: 'mismatch_rejected',
        creditedCoins: 0,
        balanceAfter: null,
        ledgerTxId: null,
        reason: 'Top-up intent not found.',
      };
    }

    const intent = intentSnap.data()!;
    const uid = String(intent.uid);
    const expectedPaise = Number(intent.amountPaise);
    const expectedCoins = Number(intent.expectedCoins);
    const expectedEnv = String(intent.environment);
    const expectedProviderOrderId = String(intent.providerOrderId);

    // Already credited: idempotent no-op (even if out-of-order failed/duplicate webhook arrives later)
    if (intent.status === 'credited') {
      return {
        outcome: 'already_credited',
        creditedCoins: 0,
        balanceAfter: null,
        ledgerTxId: (intent.ledgerTxId as string) || null,
      };
    }

    // Strict provider order ID, environment, currency, and integer paise verification
    if (
      input.providerOrderId !== expectedProviderOrderId ||
      input.environment !== expectedEnv ||
      input.reportedCurrency.toUpperCase() !== 'INR'
    ) {
      return {
        outcome: 'mismatch_rejected',
        creditedCoins: 0,
        balanceAfter: null,
        ledgerTxId: null,
        reason: 'Order ID, environment, or currency mismatch.',
      };
    }

    // Non-success statuses never credit coins
    if (input.reportedStatus === 'PENDING') {
      tx.update(intentRef, {
        status: 'pending_verification',
        updatedAt: FieldValue.serverTimestamp(),
      });
      return {
        outcome: 'pending_verification',
        creditedCoins: 0,
        balanceAfter: null,
        ledgerTxId: null,
      };
    }

    if (input.reportedStatus === 'USER_DROPPED') {
      tx.update(intentRef, {
        status: 'cancelled',
        failureReason: input.failureReason || 'Payment cancelled before completion.',
        updatedAt: FieldValue.serverTimestamp(),
      });
      return {
        outcome: 'cancelled',
        creditedCoins: 0,
        balanceAfter: null,
        ledgerTxId: null,
      };
    }

    if (input.reportedStatus === 'FAILED') {
      tx.update(intentRef, {
        status: 'failed',
        failureReason: input.failureReason || 'Payment failed at Cashfree.',
        updatedAt: FieldValue.serverTimestamp(),
      });
      return {
        outcome: 'failed',
        creditedCoins: 0,
        balanceAfter: null,
        ledgerTxId: null,
      };
    }

    // SUCCESS: require exact integer paise match and non-empty providerPaymentId
    if (!cleanPaymentId || input.reportedAmountPaise !== expectedPaise) {
      tx.update(intentRef, {
        status: 'failed',
        failureReason: `Amount mismatch: expected ${expectedPaise} paise, got ${input.reportedAmountPaise} paise.`,
        updatedAt: FieldValue.serverTimestamp(),
      });
      return {
        outcome: 'mismatch_rejected',
        creditedCoins: 0,
        balanceAfter: null,
        ledgerTxId: null,
        reason: 'Amount mismatch — zero coins credited.',
      };
    }

    // Enforce global uniqueness on providerPaymentId + deterministic ledgerTxId
    const settlementRef = db.doc(
      `topupSettlements/${expectedEnv}_${cleanPaymentId}`,
    );
    const ledgerTxId = `TOPUP_${input.topupOrderId}`;
    const ledgerRef = db.doc(`coinTransactions/${ledgerTxId}`);
    const walletRef = db.doc(`wallets/${uid}`);
    const userRef = db.doc(`users/${uid}`);

    const [settlementSnap, ledgerSnap, walletSnap, userSnap] = await Promise.all([
      tx.get(settlementRef),
      tx.get(ledgerRef),
      tx.get(walletRef),
      tx.get(userRef),
    ]);

    if (settlementSnap.exists || ledgerSnap.exists) {
      return {
        outcome: 'already_credited',
        creditedCoins: 0,
        balanceAfter: walletSnap.exists
          ? Number(walletSnap.data()?.balanceCoins ?? 0)
          : null,
        ledgerTxId,
      };
    }

    const currentBalance = walletSnap.exists
      ? Number(walletSnap.data()?.balanceCoins ?? 0)
      : Number(userSnap.data()?.smashCoins ?? 0);
    const currentSandboxBalance = walletSnap.exists
      ? Number(walletSnap.data()?.sandboxBalanceCoins ?? 0)
      : 0;
    const nextBalance = currentBalance + expectedCoins;
    const nextSandboxBalance =
      expectedEnv === 'sandbox'
        ? currentSandboxBalance + expectedCoins
        : currentSandboxBalance;
    const now = FieldValue.serverTimestamp();

    tx.set(
      walletRef,
      {
        uid,
        balanceCoins: nextBalance,
        sandboxBalanceCoins: nextSandboxBalance,
        lifetimeTopupCoins:
          (walletSnap.exists ? Number(walletSnap.data()?.lifetimeTopupCoins ?? 0) : 0) +
          expectedCoins,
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
      tx.update(userRef, {
        smashCoins: nextBalance,
        updatedAt: now,
      });
    }

    tx.set(ledgerRef, {
      txId: ledgerTxId,
      userId: uid,
      orderId: input.topupOrderId,
      type: 'topup_credit',
      amount: expectedCoins,
      balanceAfter: nextBalance,
      description: `Wallet top-up (₹${expectedCoins} · ${expectedEnv})`,
      environment: expectedEnv,
      providerOrderId: input.providerOrderId,
      providerPaymentId: input.providerPaymentId,
      createdAt: now,
    });

    tx.set(settlementRef, {
      providerPaymentId: input.providerPaymentId,
      topupOrderId: input.topupOrderId,
      providerOrderId: input.providerOrderId,
      uid,
      amountPaise: expectedPaise,
      creditedCoins: expectedCoins,
      environment: expectedEnv,
      bankReference: input.bankReference,
      paymentMethodGroup: input.paymentMethodGroup,
      settledAt: now,
    });

    tx.update(intentRef, {
      status: 'credited',
      cfOrderId: input.cfOrderId || intent.cfOrderId || null,
      providerPaymentId: input.providerPaymentId,
      bankReference: input.bankReference,
      paymentMethodGroup: input.paymentMethodGroup,
      failureReason: null,
      ledgerTxId,
      creditedAt: now,
      updatedAt: now,
    });

    return {
      outcome: 'credited',
      creditedCoins: expectedCoins,
      balanceAfter: nextBalance,
      ledgerTxId,
    };
  });
}
