import type { Firestore } from 'firebase-admin/firestore';
import { FieldValue } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import {
  computeServerDeliveryClock,
  computeServerQuote,
  isValidOrderTransition,
  QUOTE_TTL_MS,
  type AcademicSlot,
  type DeliveryTier,
  type OrderStatus,
  type PaperOption,
  type ServerCatalogConfig,
  type ServerCatalogService,
  type ServerCatalogSubject,
} from './catalogEngine';
import { clampText } from './validation';
import { buildAdminAuditDoc } from './audit';

const REGION = 'asia-south1';

export interface OrderFunctionsDeps {
  db: Firestore;
  requireVerifiedCaller: (
    auth: { uid: string; token: Record<string, unknown> } | undefined,
  ) => { uid: string; email: string; emailVerified: boolean; isAdmin: boolean };
  assertApprovedCaller: (uid: string) => Promise<void>;
}

function safeId(prefix: string): string {
  const ts = Date.now().toString(36).toUpperCase();
  const rnd = Math.random().toString(36).slice(2, 8).toUpperCase();
  return `${prefix}-${ts}-${rnd}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

function sanitizeKey(raw: string): string {
  return raw.trim().replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80);
}

/**
 * Pure transactional order placement core (exported so unit/emulator tests can exercise
 * duplicate submissions, insufficient balance, rush math, and concurrent wallet debits).
 */
export async function executePlaceOrderTransaction(params: {
  db: Firestore;
  uid: string;
  studentEmail: string;
  studentName: string;
  quoteId: string;
  idempotencyKey: string;
  division: string;
  rollNumber: string;
  notes: string;
  nowMs?: number;
}): Promise<{ order: Record<string, unknown>; duplicate: boolean }> {
  const { db, uid, quoteId, idempotencyKey } = params;
  const nowMs = params.nowMs ?? Date.now();
  const cleanKey = sanitizeKey(idempotencyKey);
  if (!cleanKey || cleanKey.length < 6) {
    throw new HttpsError(
      'invalid-argument',
      'A valid idempotencyKey (min 6 chars) is required.',
    );
  }

  const idemRef = db.doc(`orderIdempotency/${uid}_${cleanKey}`);
  const quoteRef = db.doc(`quotes/${quoteId}`);
  const walletRef = db.doc(`wallets/${uid}`);
  const userRef = db.doc(`users/${uid}`);
  const configRef = db.doc('catalogConfig/active');
  const approvalRef = db.doc(`studentApprovals/${uid}`);

  return await db.runTransaction(async (tx) => {
    const [idemSnap, approvalSnap, quoteSnap, walletSnap, userSnap, configSnap] =
      await Promise.all([
        tx.get(idemRef),
        tx.get(approvalRef),
        tx.get(quoteRef),
        tx.get(walletRef),
        tx.get(userRef),
        tx.get(configRef),
      ]);

    // 1. Idempotency check: repeat submissions return the exact original order
    if (idemSnap.exists) {
      const existingOrderId = String(idemSnap.data()?.orderId ?? '');
      const existingOrderSnap = await tx.get(db.doc(`orders/${existingOrderId}`));
      if (existingOrderSnap.exists) {
        return {
          order: existingOrderSnap.data() as Record<string, unknown>,
          duplicate: true,
        };
      }
    }

    // 2. Enforce server-side active student approval inside transaction
    if (!approvalSnap.exists || approvalSnap.data()?.status !== 'approved') {
      throw new HttpsError(
        'permission-denied',
        'Active approved student status is required to place orders.',
      );
    }

    // 3. Validate server-issued quote ownership, status, and expiry
    if (!quoteSnap.exists) {
      throw new HttpsError('not-found', 'Official quote not found.');
    }
    const quote = quoteSnap.data()!;
    if (quote.uid !== uid) {
      throw new HttpsError('permission-denied', 'Quote belongs to another student.');
    }
    if (quote.status !== 'issued') {
      throw new HttpsError(
        'failed-precondition',
        'This quote has already been used or expired. Generate a fresh quote.',
      );
    }
    if (Number(quote.expiresAtMs ?? 0) < nowMs) {
      tx.update(quoteRef, { status: 'expired', updatedAt: FieldValue.serverTimestamp() });
      throw new HttpsError(
        'failed-precondition',
        'Quote expired. Refresh the official quote before confirming.',
      );
    }

    // 4. Verify Standard & Rush capacity atomically
    if (configSnap.exists) {
      const cap = configSnap.data()?.capacity ?? {};
      if (quote.deliveryTier === 'rush') {
        const slotsLeft = Number(cap.rushSlotsRemaining ?? 0);
        if (!cap.rushEnabled || slotsLeft <= 0) {
          throw new HttpsError(
            'failed-precondition',
            'Rush capacity is no longer available. Generate a standard 24-hour quote.',
          );
        }
        tx.update(configRef, {
          'capacity.rushSlotsRemaining': slotsLeft - 1,
          updatedAt: FieldValue.serverTimestamp(),
        });
      } else if (
        cap.standardEnabled === false ||
        (typeof cap.standardSlotsRemaining === 'number' &&
          Number(cap.standardSlotsRemaining) <= 0)
      ) {
        throw new HttpsError(
          'failed-precondition',
          'Standard daily delivery capacity is currently full.',
        );
      } else if (typeof cap.standardSlotsRemaining === 'number') {
        tx.update(configRef, {
          'capacity.standardSlotsRemaining': Math.max(
            0,
            Number(cap.standardSlotsRemaining) - 1,
          ),
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
    }

    // 5. Verify Smash Coins balance inside transaction
    const totalCoins = Number(quote.totalCoins);
    const currentBalance = walletSnap.exists
      ? Number(walletSnap.data()?.balanceCoins ?? 0)
      : Number(userSnap.data()?.smashCoins ?? 0);

    if (currentBalance < totalCoins) {
      const shortfallCoins = totalCoins - currentBalance;
      throw new HttpsError(
        'failed-precondition',
        `INSUFFICIENT_BALANCE:${shortfallCoins}:${currentBalance}:${totalCoins}`,
        {
          code: 'INSUFFICIENT_BALANCE',
          shortfallCoins,
          balanceCoins: currentBalance,
          totalCoins,
        },
      );
    }

    const nextBalance = currentBalance - totalCoins;
    const orderId = safeId('ORD');
    const debitTxId = `DEBIT_${orderId}`;
    const serverNow = FieldValue.serverTimestamp();

    const snapshot = {
      academicYear: String(quote.academicYear ?? ''),
      departmentName: String(quote.departmentName ?? 'Engineering Sciences and Humanities'),
      branchId: String(quote.branchId ?? 'fe-common'),
      semester: String(quote.semester ?? 'Sem 1'),
      slot: quote.slot as AcademicSlot,
      subjectId: String(quote.subjectId ?? ''),
      subjectCode: String(quote.subjectCode ?? ''),
      subjectName: String(quote.subjectName ?? ''),
      serviceId: String(quote.serviceId ?? ''),
      serviceTitle: String(quote.serviceTitle ?? ''),
      variantId: String(quote.variantId ?? ''),
      variantLabel: String(quote.variantLabel ?? ''),
      pricingMode: quote.pricingMode,
      pageCount: quote.pageCount ?? null,
      baseServiceCoins: Number(quote.baseServiceCoins ?? 0),
      deliveryTier: quote.deliveryTier as DeliveryTier,
      rushMultiplierApplied: Number(quote.rushMultiplierApplied ?? 1),
      serviceCoinsAfterTier: Number(quote.serviceCoinsAfterTier ?? 0),
      paperOption: quote.paperOption as PaperOption,
      paperCoins: Number(quote.paperCoins ?? 0),
      paperSpecSummary: String(quote.paperSpecSummary ?? ''),
      totalCoins,
      deliveryPromiseLabel: String(quote.deliveryPromiseLabel ?? ''),
      deliveryHours: Number(quote.deliveryHours ?? 24),
      catalogVersion: Number(quote.catalogVersion ?? 1),
    };

    const orderDoc = {
      orderId,
      quoteId,
      idempotencyKey: cleanKey,
      userId: uid,
      studentName: params.studentName,
      studentEmail: params.studentEmail,
      division: params.division,
      rollNumber: params.rollNumber,
      notes: params.notes,
      snapshot,
      totalCoins,
      debitTxId,
      refunded: false,
      refundTxId: null,
      status: 'requested' as OrderStatus,
      statusNote: 'Order requested and Smash Coins debited. Awaiting coordinator confirmation.',
      confirmedAtMs: null,
      paperHandoverAtMs: null,
      clockStartedAtMs: null,
      dueAtMs: null,
      dueAtKolkataLabel: null,
      createdAtMs: nowMs,
      updatedAtMs: nowMs,
      createdAt: serverNow,
      updatedAt: serverNow,
    };

    // 6. Atomic debit + append-only ledger + immutable snapshot order + quote consume + idempotency lock
    tx.set(
      walletRef,
      {
        uid,
        balanceCoins: nextBalance,
        sandboxBalanceCoins: walletSnap.exists
          ? Number(walletSnap.data()?.sandboxBalanceCoins ?? 0)
          : 0,
        lifetimeTopupCoins: walletSnap.exists
          ? Number(walletSnap.data()?.lifetimeTopupCoins ?? 0)
          : 0,
        lifetimeSpentCoins:
          (walletSnap.exists ? Number(walletSnap.data()?.lifetimeSpentCoins ?? 0) : 0) +
          totalCoins,
        lifetimeRefundedCoins: walletSnap.exists
          ? Number(walletSnap.data()?.lifetimeRefundedCoins ?? 0)
          : 0,
        updatedAt: serverNow,
      },
      { merge: true },
    );

    if (userSnap.exists) {
      tx.update(userRef, {
        smashCoins: nextBalance,
        updatedAt: serverNow,
      });
    }

    tx.set(db.doc(`coinTransactions/${debitTxId}`), {
      txId: debitTxId,
      userId: uid,
      orderId,
      type: 'purchase_debit',
      amount: -totalCoins,
      balanceAfter: nextBalance,
      description: `${snapshot.serviceTitle} (${snapshot.subjectCode} · ${snapshot.variantLabel})`,
      createdAt: serverNow,
    });

    tx.set(db.doc(`orders/${orderId}`), orderDoc);

    tx.update(quoteRef, {
      status: 'consumed',
      orderId,
      updatedAt: serverNow,
    });

    tx.set(idemRef, {
      uid,
      idempotencyKey: cleanKey,
      orderId,
      quoteId,
      createdAt: serverNow,
    });

    return { order: orderDoc, duplicate: false };
  });
}

/**
 * Pure transactional order lifecycle transition & exactly-once refund core.
 */
export async function executeOrderTransitionTransaction(params: {
  db: Firestore;
  callerUid: string;
  callerEmail?: string;
  callerIsAdmin: boolean;
  orderId: string;
  targetStatus: OrderStatus;
  statusNote?: string;
  nowMs?: number;
}): Promise<{
  orderId: string;
  status: OrderStatus;
  refunded: boolean;
  refundAmount: number;
  clockStartedAtMs: number | null;
  dueAtMs: number | null;
  dueAtKolkataLabel: string | null;
  auditId: string | null;
}> {
  const { db, callerUid, callerIsAdmin, orderId, targetStatus } = params;
  const nowMs = params.nowMs ?? Date.now();
  const orderRef = db.doc(`orders/${orderId}`);

  return await db.runTransaction(async (tx) => {
    const jobRef = db.doc(`partnerJobs/${orderId}`);
    const [orderSnap, jobSnap] = await Promise.all([tx.get(orderRef), tx.get(jobRef)]);
    if (!orderSnap.exists) {
      throw new HttpsError('not-found', 'Order not found.');
    }

    const order = orderSnap.data()!;
    const currentStatus = order.status as OrderStatus;
    const ownerUid = String(order.userId);
    const snapshot = order.snapshot as {
      paperOption: PaperOption;
      deliveryHours: number;
      deliveryTier: DeliveryTier;
      serviceTitle: string;
    };

    if (!callerIsAdmin) {
      const studentCanCancel =
        ownerUid === callerUid &&
        targetStatus === 'cancelled' &&
        (currentStatus === 'requested' || currentStatus === 'awaiting_paper');
      if (!studentCanCancel) {
        throw new HttpsError(
          'permission-denied',
          'Students may only cancel their own Requested or Awaiting Paper orders.',
        );
      }
    }

    // For student-supplied paper, confirming transitions directly to awaiting_paper
    let resolvedTarget: OrderStatus = targetStatus;
    if (
      currentStatus === 'requested' &&
      targetStatus === 'confirmed' &&
      snapshot.paperOption === 'student_supplied'
    ) {
      resolvedTarget = 'awaiting_paper';
    }

    if (!isValidOrderTransition(currentStatus, resolvedTarget)) {
      throw new HttpsError(
        'failed-precondition',
        `Invalid status transition from "${currentStatus}" to "${resolvedTarget}".`,
      );
    }

    let confirmedAtMs: number | null =
      typeof order.confirmedAtMs === 'number' ? order.confirmedAtMs : null;
    let paperHandoverAtMs: number | null =
      typeof order.paperHandoverAtMs === 'number' ? order.paperHandoverAtMs : null;

    if (
      (resolvedTarget === 'confirmed' || resolvedTarget === 'awaiting_paper') &&
      !confirmedAtMs
    ) {
      confirmedAtMs = nowMs;
    }

    if (
      currentStatus === 'awaiting_paper' &&
      resolvedTarget === 'in_progress' &&
      !paperHandoverAtMs
    ) {
      paperHandoverAtMs = nowMs;
      if (!confirmedAtMs) confirmedAtMs = nowMs;
    }

    const clock = computeServerDeliveryClock({
      paperOption: snapshot.paperOption,
      deliveryHours: Number(snapshot.deliveryHours || 24),
      confirmedAtMs,
      paperHandoverAtMs,
    });

    const serverNow = FieldValue.serverTimestamp();
    let refunded = Boolean(order.refunded);
    let refundTxId: string | null = (order.refundTxId as string) || null;
    let refundAmount = 0;

    // Eligible rejection or cancellation reverses original debit EXACTLY ONCE
    if (resolvedTarget === 'rejected' || resolvedTarget === 'cancelled') {
      const deterministicRefundId = `REFUND_${orderId}`;
      const refundRef = db.doc(`coinTransactions/${deterministicRefundId}`);
      const walletRef = db.doc(`wallets/${ownerUid}`);
      const userRef = db.doc(`users/${ownerUid}`);
      const [refundSnap, walletSnap, userSnap] = await Promise.all([
        tx.get(refundRef),
        tx.get(walletRef),
        tx.get(userRef),
      ]);

      if (!refunded && !refundSnap.exists) {
        const debitAmount = Number(order.totalCoins ?? 0);
        const currentBalance = walletSnap.exists
          ? Number(walletSnap.data()?.balanceCoins ?? 0)
          : Number(userSnap.data()?.smashCoins ?? 0);
        const nextBalance = currentBalance + debitAmount;

        tx.set(
          walletRef,
          {
            uid: ownerUid,
            balanceCoins: nextBalance,
            sandboxBalanceCoins: walletSnap.exists
              ? Number(walletSnap.data()?.sandboxBalanceCoins ?? 0)
              : 0,
            lifetimeTopupCoins: walletSnap.exists
              ? Number(walletSnap.data()?.lifetimeTopupCoins ?? 0)
              : 0,
            lifetimeSpentCoins: walletSnap.exists
              ? Number(walletSnap.data()?.lifetimeSpentCoins ?? 0)
              : 0,
            lifetimeRefundedCoins:
              (walletSnap.exists
                ? Number(walletSnap.data()?.lifetimeRefundedCoins ?? 0)
                : 0) + debitAmount,
            updatedAt: serverNow,
          },
          { merge: true },
        );

        if (userSnap.exists) {
          tx.update(userRef, {
            smashCoins: nextBalance,
            updatedAt: serverNow,
          });
        }

        tx.set(refundRef, {
          txId: deterministicRefundId,
          userId: ownerUid,
          orderId,
          type: 'order_refund',
          amount: debitAmount,
          balanceAfter: nextBalance,
          description: `Refund (${resolvedTarget}) · ${snapshot.serviceTitle}`,
          createdAt: serverNow,
        });

        refunded = true;
        refundTxId = deterministicRefundId;
        refundAmount = debitAmount;
      }
    }

    const resolvedNote =
      clampText(params.statusNote, 300) ||
      `Order updated to ${resolvedTarget.replace('_', ' ')}.`;

    tx.update(orderRef, {
      status: resolvedTarget,
      statusNote: resolvedNote,
      confirmedAtMs,
      paperHandoverAtMs,
      clockStartedAtMs: clock.clockStartedAtMs,
      dueAtMs: clock.dueAtMs,
      dueAtKolkataLabel: clock.dueAtKolkataLabel,
      refunded,
      refundTxId,
      updatedAtMs: nowMs,
      updatedAt: serverNow,
    });

    if (jobSnap.exists) {
      const jobStatus = jobSnap.data()?.status;
      const nextJobStatus = resolvedTarget === 'collected' ? 'earned' :
        resolvedTarget === 'rejected' || resolvedTarget === 'cancelled' ? 'cancelled' : jobStatus;
      if (nextJobStatus !== jobStatus) {
        tx.update(jobRef, { status: nextJobStatus, updatedAt: serverNow });
      }
    }

    let auditId: string | null = null;
    if (callerIsAdmin) {
      const built = buildAdminAuditDoc({
        actorUid: callerUid,
        actorEmail: params.callerEmail || 'admin@tcetdesk.in',
        action: `order_${resolvedTarget}`,
        targetCollection: 'orders',
        targetId: orderId,
        reason: resolvedNote,
        summary: `Order ${orderId}: ${currentStatus} -> ${resolvedTarget}${
          refunded && refundAmount > 0 ? ` (refunded ${refundAmount} coins)` : ''
        }${clock.dueAtKolkataLabel ? ` · due ${clock.dueAtKolkataLabel}` : ''}`,
        nowMs,
      });
      auditId = built.auditId;
      tx.set(db.doc(`adminAuditLogs/${auditId}`), built.payload);
    }

    return {
      orderId,
      status: resolvedTarget,
      refunded,
      refundAmount,
      clockStartedAtMs: clock.clockStartedAtMs,
      dueAtMs: clock.dueAtMs,
      dueAtKolkataLabel: clock.dueAtKolkataLabel,
      auditId,
    };
  });
}

export function createOrderFunctions(deps: OrderFunctionsDeps) {
  const { db, requireVerifiedCaller, assertApprovedCaller } = deps;

  const generateOfficialQuote = onCall({ region: REGION }, async (request) => {
    const caller = requireVerifiedCaller(
      request.auth as { uid: string; token: Record<string, unknown> } | undefined,
    );
    await assertApprovedCaller(caller.uid);

    const body = (request.data ?? {}) as Record<string, unknown>;
    const slot = clampText(body.slot, 16) as AcademicSlot;
    const subjectId = clampText(body.subjectId, 40);
    const serviceId = clampText(body.serviceId, 64);
    const variantId = clampText(body.variantId, 64);
    const deliveryTier = clampText(body.deliveryTier, 16) as DeliveryTier;
    const paperOption = clampText(body.paperOption, 24) as PaperOption;
    const pageCount =
      body.pageCount === null || body.pageCount === undefined
        ? null
        : Number(body.pageCount);

    if (!['physics', 'chemistry'].includes(slot)) {
      throw new HttpsError('invalid-argument', 'Select physics or chemistry slot.');
    }
    if (!['standard', 'rush'].includes(deliveryTier)) {
      throw new HttpsError('invalid-argument', 'Select standard or rush delivery.');
    }

    const [configSnap, subjectSnap, serviceSnap] = await Promise.all([
      db.doc('catalogConfig/active').get(),
      db.doc(`catalogSubjects/${subjectId}`).get(),
      db.doc(`catalogServices/${serviceId}`).get(),
    ]);

    if (!configSnap.exists || !subjectSnap.exists || !serviceSnap.exists) {
      throw new HttpsError(
        'failed-precondition',
        'Catalog is not seeded or the selected subject/service does not exist.',
      );
    }

    const config = configSnap.data() as ServerCatalogConfig;
    const subject = subjectSnap.data() as ServerCatalogSubject;
    const service = serviceSnap.data() as ServerCatalogService;

    let computed;
    try {
      computed = computeServerQuote({
        config,
        subject,
        service,
        slot,
        variantId,
        pageCount,
        deliveryTier,
        paperOption,
      });
    } catch (err) {
      throw new HttpsError(
        'failed-precondition',
        err instanceof Error ? err.message : 'Quote calculation failed.',
      );
    }

    const nowMs = Date.now();
    const quoteId = safeId('QTE');
    const quotePayload = {
      quoteId,
      uid: caller.uid,
      academicYear: config.academicYear,
      departmentId: config.departmentId,
      departmentName: config.departmentName,
      branchId: 'fe-common',
      semester: computed.semester,
      slot,
      subjectId: subject.subjectId,
      subjectCode: subject.code,
      subjectName: subject.fullName,
      serviceId: service.serviceId,
      serviceTitle: service.title,
      variantId: computed.variantId,
      variantLabel: computed.variantLabel,
      pricingMode: service.pricingMode,
      pageCount: computed.pageCount,
      baseServiceCoins: computed.baseServiceCoins,
      deliveryTier,
      rushMultiplierApplied: computed.rushMultiplierApplied,
      serviceCoinsAfterTier: computed.serviceCoinsAfterTier,
      paperOption: computed.paperOption,
      paperCoins: computed.paperCoins,
      paperSpecSummary: computed.paperSpecSummary,
      totalCoins: computed.totalCoins,
      deliveryPromiseLabel: computed.deliveryPromiseLabel,
      deliveryHours: computed.deliveryHours,
      clockRuleSummary: computed.clockRuleSummary,
      catalogVersion: Number(service.catalogVersion ?? config.catalogVersion ?? 1),
      status: 'issued',
      orderId: null,
      createdAtMs: nowMs,
      expiresAtMs: nowMs + QUOTE_TTL_MS,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    };

    await db.doc(`quotes/${quoteId}`).set(quotePayload);
    return { quote: quotePayload };
  });

  const placeServiceOrder = onCall({ region: REGION }, async (request) => {
    const caller = requireVerifiedCaller(
      request.auth as { uid: string; token: Record<string, unknown> } | undefined,
    );
    await assertApprovedCaller(caller.uid);

    const body = (request.data ?? {}) as Record<string, unknown>;
    const quoteId = clampText(body.quoteId, 64);
    const idempotencyKey = clampText(body.idempotencyKey, 80);
    const division = clampText(body.division, 16);
    const rollNumber = clampText(body.rollNumber, 24);
    const notes = clampText(body.notes, 400);

    if (!quoteId || !division || !rollNumber) {
      throw new HttpsError(
        'invalid-argument',
        'Provide quoteId, division, and rollNumber.',
      );
    }

    const privateSnap = await db.doc(`users/${caller.uid}/private/profile`).get();
    const studentName =
      clampText(privateSnap.data()?.displayName, 100) ||
      caller.email.split('@')[0] ||
      'TCET Student';

    return await executePlaceOrderTransaction({
      db,
      uid: caller.uid,
      studentEmail: caller.email,
      studentName,
      quoteId,
      idempotencyKey,
      division,
      rollNumber,
      notes,
    });
  });

  const transitionOrderStatus = onCall({ region: REGION }, async (request) => {
    const caller = requireVerifiedCaller(
      request.auth as { uid: string; token: Record<string, unknown> } | undefined,
    );
    await assertApprovedCaller(caller.uid);

    const callerIsAdmin = caller.isAdmin;
    const body = (request.data ?? {}) as Record<string, unknown>;
    const orderId = clampText(body.orderId, 64);
    const targetStatus = clampText(body.targetStatus, 24) as OrderStatus;
    const statusNote = clampText(body.statusNote, 300);

    if (!orderId || !targetStatus) {
      throw new HttpsError(
        'invalid-argument',
        'Provide orderId and targetStatus.',
      );
    }

    return await executeOrderTransitionTransaction({
      db,
      callerUid: caller.uid,
      callerEmail: caller.email,
      callerIsAdmin,
      orderId,
      targetStatus,
      statusNote,
    });
  });

  return {
    generateOfficialQuote,
    placeServiceOrder,
    transitionOrderStatus,
  };
}
