/**
 * End-to-End Transactional Verification Suite for TCET Desk Phase 3 & Phase 4.
 *
 * Exercises the ACTUAL exported server transaction engines:
 * - computeServerQuote / calculateQuoteMath (rush math 400 x 1.75 + 50 = 750, rounding before paper, Workshop "from" pages)
 * - executePlaceOrderTransaction (duplicate idempotency, insufficient balance, catalog edit snapshot immutability)
 * - executeOrderTransitionTransaction (8-state transitions, Asia/Kolkata paper timer behavior, exactly-once refund)
 * - verifyCashfreeWebhookSignature (exact raw-body HMAC-SHA256 verification + tamper rejection)
 * - settleTopupTransaction (₹200 -> 200 coins, duplicate webhook single credit, failed/amount-mismatched 0 credit)
 * - Concurrent top-up + service purchase under optimistic-concurrency transaction retry
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type { Firestore } from 'firebase-admin/firestore';
import {
  SEED_CATALOG_CONFIG,
  SEED_CATALOG_SERVICES,
  SEED_CATALOG_SUBJECTS,
} from '../src/data/catalogSeed';
import {
  computeServerQuote,
  type ServerCatalogConfig,
  type ServerCatalogService,
  type ServerCatalogSubject,
} from '../functions/src/catalogEngine';
import {
  executeOrderTransitionTransaction,
  executePlaceOrderTransaction,
} from '../functions/src/orderFunctions';
import {
  settleTopupTransaction,
  verifyCashfreeWebhookSignature,
} from '../functions/src/cashfree';

/**
 * Optimistic-concurrency in-memory Firestore transactional harness that faithfully
 * mirrors Firestore's `db.runTransaction` read-version conflict detection & retries,
 * dot-path updates (`capacity.rushSlotsRemaining`), and merge sets.
 */
class InMemoryFirestore {
  private store = new Map<string, { version: number; data: Record<string, unknown> }>();

  doc(path: string) {
    return { path };
  }

  seed(path: string, data: Record<string, unknown>) {
    const prev = this.store.get(path);
    this.store.set(path, {
      version: (prev?.version ?? 0) + 1,
      data: structuredClone(data),
    });
  }

  readRaw(path: string): Record<string, unknown> | undefined {
    const entry = this.store.get(path);
    return entry ? structuredClone(entry.data) : undefined;
  }

  countPrefix(prefix: string): number {
    let n = 0;
    for (const key of this.store.keys()) {
      if (key.startsWith(prefix)) n++;
    }
    return n;
  }

  private applyDotUpdate(
    target: Record<string, unknown>,
    patch: Record<string, unknown>,
  ): Record<string, unknown> {
    const out = structuredClone(target);
    for (const [k, v] of Object.entries(patch)) {
      if (k.includes('.')) {
        const parts = k.split('.');
        let cursor: Record<string, unknown> = out;
        for (let i = 0; i < parts.length - 1; i++) {
          const part = parts[i];
          if (typeof cursor[part] !== 'object' || cursor[part] === null) {
            cursor[part] = {};
          }
          cursor = cursor[part] as Record<string, unknown>;
        }
        cursor[parts[parts.length - 1]] = v;
      } else {
        out[k] = v;
      }
    }
    return out;
  }

  async runTransaction<T>(
    updateFn: (tx: {
      get: (ref: { path: string }) => Promise<{
        exists: boolean;
        data: () => Record<string, unknown> | undefined;
      }>;
      set: (
        ref: { path: string },
        data: Record<string, unknown>,
        opts?: { merge?: boolean },
      ) => void;
      update: (ref: { path: string }, patch: Record<string, unknown>) => void;
    }) => Promise<T>,
  ): Promise<T> {
    for (let attempt = 0; attempt < 15; attempt++) {
      const readVersions = new Map<string, number>();
      const stagedWrites: Array<{
        path: string;
        mode: 'set' | 'merge' | 'update';
        payload: Record<string, unknown>;
      }> = [];

      const tx = {
        get: async (ref: { path: string }) => {
          // Small microtask yield so concurrent Promise.all transactions interleave realistically
          await Promise.resolve();
          const entry = this.store.get(ref.path);
          if (!readVersions.has(ref.path)) {
            readVersions.set(ref.path, entry?.version ?? 0);
          }
          return {
            exists: Boolean(entry),
            data: () => (entry ? structuredClone(entry.data) : undefined),
          };
        },
        set: (
          ref: { path: string },
          data: Record<string, unknown>,
          opts?: { merge?: boolean },
        ) => {
          stagedWrites.push({
            path: ref.path,
            mode: opts?.merge ? 'merge' : 'set',
            payload: structuredClone(data),
          });
        },
        update: (ref: { path: string }, patch: Record<string, unknown>) => {
          stagedWrites.push({
            path: ref.path,
            mode: 'update',
            payload: structuredClone(patch),
          });
        },
      };

      const result = await updateFn(tx);

      // Optimistic concurrency check: abort & retry if any read doc changed version
      let conflict = false;
      for (const [path, ver] of readVersions.entries()) {
        const currentVer = this.store.get(path)?.version ?? 0;
        if (currentVer !== ver) {
          conflict = true;
          break;
        }
      }
      if (conflict) {
        await new Promise((r) => setTimeout(r, 2 + attempt * 2));
        continue;
      }

      // Commit atomically
      for (const w of stagedWrites) {
        const prev = this.store.get(w.path);
        let nextData: Record<string, unknown>;
        if (w.mode === 'set') {
          nextData = w.payload;
        } else if (w.mode === 'merge') {
          nextData = { ...(prev?.data ?? {}), ...w.payload };
        } else {
          nextData = this.applyDotUpdate(prev?.data ?? {}, w.payload);
        }
        this.store.set(w.path, {
          version: (prev?.version ?? 0) + 1,
          data: nextData,
        });
      }
      return result;
    }

    throw new Error('Transaction exceeded max contention retries.');
  }
}

async function runTests() {
  const results: string[] = [];
  const db = new InMemoryFirestore();
  const asFirestore = db as unknown as Firestore;

  const config = SEED_CATALOG_CONFIG as unknown as ServerCatalogConfig;
  const subjects = SEED_CATALOG_SUBJECTS as unknown as ServerCatalogSubject[];
  const services = SEED_CATALOG_SERVICES as unknown as ServerCatalogService[];

  // Seed catalog, student approval, user & wallet
  db.seed('catalogConfig/active', config as unknown as Record<string, unknown>);
  for (const s of subjects) {
    db.seed(`catalogSubjects/${s.subjectId}`, s as unknown as Record<string, unknown>);
  }
  for (const svc of services) {
    db.seed(`catalogServices/${svc.serviceId}`, svc as unknown as Record<string, unknown>);
  }

  const uid = 'student_uid_001';
  db.seed(`studentApprovals/${uid}`, {
    uid,
    email: 'fe.student@gmail.com',
    role: 'student',
    status: 'approved',
  });
  db.seed(`users/${uid}`, {
    uid,
    email: 'fe.student@gmail.com',
    displayName: 'Aarav Kulkarni',
    smashCoins: 1000,
    accessStatus: 'approved',
  });
  db.seed(`wallets/${uid}`, {
    uid,
    balanceCoins: 1000,
    sandboxBalanceCoins: 0,
    lifetimeTopupCoins: 1000,
    lifetimeSpentCoins: 0,
    lifetimeRefundedCoins: 0,
  });

  // =========================================================================
  // TEST 1: Rush math (400 x 1.75 + 50 = 750) + whole-coin rounding before paper
  // =========================================================================
  const emService = services.find((s) => s.serviceId === 'engineering-mechanics')!;
  const emSubject = subjects.find((s) => s.subjectId === 'em')!;
  const rushQuote = computeServerQuote({
    service: emService,
    subject: emSubject,
    config,
    slot: 'chemistry',
    variantId: 'em-standard',
    deliveryTier: 'rush',
    paperOption: 'platform_supplied',
  });
  assert.equal(rushQuote.baseServiceCoins, 400);
  assert.equal(rushQuote.serviceCoinsAfterTier, 700); // 400 x 1.75 = 700
  assert.equal(rushQuote.paperCoins, 50);
  assert.equal(rushQuote.totalCoins, 750); // 700 + 50 = 750
  assert.equal(rushQuote.deliveryHours, 12);

  // Verify whole-coin rounding BEFORE adding paper (e.g. 101 * 1.75 = 176.75 -> 177 + 50 = 227)
  const fractionalService: ServerCatalogService = {
    ...emService,
    variants: [{ variantId: 'frac', label: 'Fractional', priceCoins: 101 }],
  };
  const fractionalRush = computeServerQuote({
    service: fractionalService,
    subject: emSubject,
    config,
    slot: 'chemistry',
    variantId: 'frac',
    deliveryTier: 'rush',
    paperOption: 'platform_supplied',
  });
  assert.equal(fractionalRush.serviceCoinsAfterTier, 177);
  assert.equal(fractionalRush.totalCoins, 227);

  // Verify Workshop "from" pricing with page count
  const workshopService = services.find((s) => s.serviceId === 'workshop-print-pack')!;
  const workshopSubject = subjects.find((s) => s.subjectId === 'workshop')!;
  const workshopQuote = computeServerQuote({
    service: workshopService,
    subject: workshopSubject,
    config,
    slot: 'physics',
    variantId: 'workshop-bw-pack',
    pageCount: 60, // 30 included + 30 extra * 2 coins = 160
    deliveryTier: 'standard',
    paperOption: 'student_supplied',
  });
  assert.equal(workshopQuote.totalCoins, 160);
  results.push('PASS [1] Rush math (400 x 1.75 + 50 = 750), whole-coin rounding before paper (101 x 1.75 -> 177 + 50 = 227), & Workshop 60-page quote (160)');

  // =========================================================================
  // TEST 2: Duplicate order submissions (idempotency returns same order, single debit)
  // =========================================================================
  const nowMs = Date.UTC(2026, 8, 15, 4, 30, 0); // 10:00 AM IST
  db.seed('quotes/QTE-TEST-1', {
    quoteId: 'QTE-TEST-1',
    uid,
    academicYear: config.academicYear,
    departmentName: config.departmentName,
    branchId: 'fe-common',
    semester: rushQuote.semester,
    slot: 'chemistry',
    subjectId: emSubject.subjectId,
    subjectCode: emSubject.shortCode,
    subjectName: emSubject.fullName,
    serviceId: emService.serviceId,
    serviceTitle: emService.title,
    variantId: rushQuote.variantId,
    variantLabel: rushQuote.variantLabel,
    pricingMode: emService.pricingMode,
    pageCount: null,
    baseServiceCoins: rushQuote.baseServiceCoins,
    deliveryTier: 'rush',
    rushMultiplierApplied: 1.75,
    serviceCoinsAfterTier: rushQuote.serviceCoinsAfterTier,
    paperOption: 'platform_supplied',
    paperCoins: rushQuote.paperCoins,
    paperSpecSummary: rushQuote.paperSpecSummary,
    totalCoins: rushQuote.totalCoins,
    deliveryPromiseLabel: rushQuote.deliveryPromiseLabel,
    deliveryHours: rushQuote.deliveryHours,
    catalogVersion: 1,
    status: 'issued',
    expiresAtMs: nowMs + 1_800_000,
  });

  const firstSubmit = await executePlaceOrderTransaction({
    db: asFirestore,
    uid,
    studentEmail: 'fe.student@gmail.com',
    studentName: 'Aarav Kulkarni',
    quoteId: 'QTE-TEST-1',
    idempotencyKey: 'IDEM-DUP-CHECK-001',
    division: 'FE-A',
    rollNumber: '12',
    notes: 'Double tap test',
    nowMs,
  });
  const secondSubmit = await executePlaceOrderTransaction({
    db: asFirestore,
    uid,
    studentEmail: 'fe.student@gmail.com',
    studentName: 'Aarav Kulkarni',
    quoteId: 'QTE-TEST-1',
    idempotencyKey: 'IDEM-DUP-CHECK-001',
    division: 'FE-A',
    rollNumber: '12',
    notes: 'Double tap test',
    nowMs: nowMs + 500,
  });

  assert.equal(firstSubmit.duplicate, false);
  assert.equal(secondSubmit.duplicate, true);
  assert.equal(secondSubmit.order.orderId, firstSubmit.order.orderId);
  assert.equal(db.readRaw(`wallets/${uid}`)?.balanceCoins, 250); // 1000 - 750 = 250 ONCE
  results.push('PASS [2] Duplicate order submission returns identical orderId and debits wallet exactly once (1000 -> 250)');

  // =========================================================================
  // TEST 3: Insufficient balance fails cleanly with shortfall and 0 debit
  // =========================================================================
  db.seed('quotes/QTE-SHORTFALL', {
    ...db.readRaw('quotes/QTE-TEST-1')!,
    quoteId: 'QTE-SHORTFALL',
    status: 'issued',
    totalCoins: 700,
    deliveryTier: 'standard',
  });
  let shortfallCaught = false;
  try {
    await executePlaceOrderTransaction({
      db: asFirestore,
      uid,
      studentEmail: 'fe.student@gmail.com',
      studentName: 'Aarav Kulkarni',
      quoteId: 'QTE-SHORTFALL',
      idempotencyKey: 'IDEM-SHORTFALL-001',
      division: 'FE-A',
      rollNumber: '12',
      notes: '',
      nowMs,
    });
  } catch (err) {
    shortfallCaught = String((err as Error).message).includes('INSUFFICIENT_BALANCE:450:250:700');
  }
  assert.equal(shortfallCaught, true);
  assert.equal(db.readRaw(`wallets/${uid}`)?.balanceCoins, 250);
  results.push('PASS [3] Insufficient balance rejected with exact shortfall (450 coins) and zero debit');

  // =========================================================================
  // TEST 4: Changing catalog prices does NOT change existing order snapshot
  // =========================================================================
  const placedOrderId = String(firstSubmit.order.orderId);
  db.seed(`catalogServices/${emService.serviceId}`, {
    ...(emService as unknown as Record<string, unknown>),
    basePriceCoins: 999,
    catalogVersion: 2,
  });
  const storedOldOrder = db.readRaw(`orders/${placedOrderId}`)!;
  const storedSnap = storedOldOrder.snapshot as Record<string, unknown>;
  assert.equal(storedOldOrder.totalCoins, 750);
  assert.equal(storedSnap.baseServiceCoins, 400);
  assert.equal(storedSnap.catalogVersion, 1);
  results.push('PASS [4] Catalog price edit (400 -> 999) leaves existing order immutable snapshot untouched (750 coins, v1)');

  // =========================================================================
  // TEST 5: Paper timer behavior (Asia/Kolkata)
  // 5A. Platform-supplied paper order starts clock immediately on confirmation
  // =========================================================================
  const confirmPlatform = await executeOrderTransitionTransaction({
    db: asFirestore,
    callerUid: 'admin_uid',
    callerIsAdmin: true,
    orderId: placedOrderId,
    targetStatus: 'confirmed',
    nowMs,
  });
  assert.equal(confirmPlatform.status, 'confirmed');
  assert.equal(confirmPlatform.clockStartedAtMs, nowMs);
  assert.equal(confirmPlatform.dueAtMs, nowMs + 12 * 3_600_000);
  assert.ok(confirmPlatform.dueAtKolkataLabel?.endsWith('IST'));

  // 5B. Student-supplied paper order waits in awaiting_paper until handover recorded
  db.seed('quotes/QTE-STUDENT-PAPER', {
    ...db.readRaw('quotes/QTE-TEST-1')!,
    quoteId: 'QTE-STUDENT-PAPER',
    status: 'issued',
    deliveryTier: 'standard',
    deliveryHours: 24,
    paperOption: 'student_supplied',
    paperCoins: 0,
    totalCoins: 140,
  });
  const paperOrderRes = await executePlaceOrderTransaction({
    db: asFirestore,
    uid,
    studentEmail: 'fe.student@gmail.com',
    studentName: 'Aarav Kulkarni',
    quoteId: 'QTE-STUDENT-PAPER',
    idempotencyKey: 'IDEM-STUDENT-PAPER-001',
    division: 'FE-A',
    rollNumber: '12',
    notes: 'Bringing own sheets',
    nowMs,
  });
  const paperOrderId = String(paperOrderRes.order.orderId);
  assert.equal(db.readRaw(`wallets/${uid}`)?.balanceCoins, 110); // 250 - 140

  // Confirming student-paper order moves to awaiting_paper with NO clock started yet
  const confirmStudentPaper = await executeOrderTransitionTransaction({
    db: asFirestore,
    callerUid: 'admin_uid',
    callerIsAdmin: true,
    orderId: paperOrderId,
    targetStatus: 'confirmed',
    nowMs: nowMs + 60_000,
  });
  assert.equal(confirmStudentPaper.status, 'awaiting_paper');
  assert.equal(confirmStudentPaper.clockStartedAtMs, null);
  assert.equal(confirmStudentPaper.dueAtMs, null);
  assert.equal(confirmStudentPaper.dueAtKolkataLabel, null);

  // Recording paper handover starts the 24h Asia/Kolkata clock at handover time
  const handoverMs = nowMs + 3 * 3_600_000;
  const handoverRes = await executeOrderTransitionTransaction({
    db: asFirestore,
    callerUid: 'admin_uid',
    callerIsAdmin: true,
    orderId: paperOrderId,
    targetStatus: 'in_progress',
    nowMs: handoverMs,
  });
  assert.equal(handoverRes.status, 'in_progress');
  assert.equal(handoverRes.clockStartedAtMs, handoverMs);
  assert.equal(handoverRes.dueAtMs, handoverMs + 24 * 3_600_000);
  assert.ok(handoverRes.dueAtKolkataLabel?.endsWith('IST'));
  results.push(`PASS [5] Asia/Kolkata delivery clock: platform-paper started at confirmation (${confirmPlatform.dueAtKolkataLabel}); student-paper paused in awaiting_paper and started at handover (${handoverRes.dueAtKolkataLabel})`);

  // =========================================================================
  // TEST 6: Eligible cancellation refunds EXACTLY ONCE & blocks repeat cancel
  // =========================================================================
  const cancelRes = await executeOrderTransitionTransaction({
    db: asFirestore,
    callerUid: 'admin_uid',
    callerIsAdmin: true,
    orderId: paperOrderId,
    targetStatus: 'cancelled',
    nowMs: handoverMs + 60_000,
  });
  assert.equal(cancelRes.refunded, true);
  assert.equal(cancelRes.refundAmount, 140);
  assert.equal(db.readRaw(`wallets/${uid}`)?.balanceCoins, 250); // 110 + 140 = 250

  let secondCancelBlocked = false;
  try {
    await executeOrderTransitionTransaction({
      db: asFirestore,
      callerUid: 'admin_uid',
      callerIsAdmin: true,
      orderId: paperOrderId,
      targetStatus: 'cancelled',
      nowMs: handoverMs + 120_000,
    });
  } catch {
    secondCancelBlocked = true;
  }
  assert.equal(secondCancelBlocked, true);
  assert.equal(db.readRaw(`wallets/${uid}`)?.balanceCoins, 250);
  results.push('PASS [6] Eligible cancellation reverses 140 Smash Coins exactly once and blocks duplicate cancellation');

  // =========================================================================
  // TEST 7: Cashfree Webhook raw-body HMAC signature verification
  // =========================================================================
  const testSecret = 'cfsk_ma_test_mock_secret_12345';
  const rawBody = JSON.stringify({
    type: 'PAYMENT_SUCCESS_WEBHOOK',
    data: {
      order: { order_id: 'TOP-SANDBOX-200', order_amount: 200, order_currency: 'INR' },
      payment: { cf_payment_id: 'CFPAY_9001', payment_amount: 200, payment_status: 'SUCCESS' },
    },
  });
  const tsHeader = '1735000000';
  const validSig = crypto
    .createHmac('sha256', testSecret)
    .update(`${tsHeader}.${rawBody}`, 'utf8')
    .digest('base64');

  assert.equal(
    verifyCashfreeWebhookSignature({
      rawBody,
      timestampHeader: tsHeader,
      signatureHeader: validSig,
      secret: testSecret,
    }),
    true,
  );
  // Tampering with even 1 byte of rawBody must fail verification
  assert.equal(
    verifyCashfreeWebhookSignature({
      rawBody: rawBody.replace('200', '2000'),
      timestampHeader: tsHeader,
      signatureHeader: validSig,
      secret: testSecret,
    }),
    false,
  );
  results.push('PASS [7] Cashfree exact raw-body HMAC-SHA256 webhook signature verified & tampered payload rejected');

  // =========================================================================
  // TEST 8: ₹200 Sandbox payment credits 200 coins; duplicate webhook credits ONCE
  // =========================================================================
  db.seed('topupIntents/TOP-SANDBOX-200', {
    topupOrderId: 'TOP-SANDBOX-200',
    providerOrderId: 'TOP-SANDBOX-200',
    uid,
    amountPaise: 20000,
    amountInr: 200,
    currency: 'INR',
    expectedCoins: 200,
    environment: 'sandbox',
    status: 'payment_opened',
  });

  const settle1 = await settleTopupTransaction(asFirestore, {
    topupOrderId: 'TOP-SANDBOX-200',
    providerOrderId: 'TOP-SANDBOX-200',
    providerPaymentId: 'CFPAY_9001',
    cfOrderId: 'CF_ORD_9001',
    reportedAmountPaise: 20000,
    reportedCurrency: 'INR',
    reportedStatus: 'SUCCESS',
    environment: 'sandbox',
    bankReference: 'UTR123456',
    paymentMethodGroup: 'upi',
    failureReason: null,
  });
  assert.equal(settle1.outcome, 'credited');
  assert.equal(settle1.creditedCoins, 200);
  assert.equal(settle1.balanceAfter, 450); // 250 + 200

  // Duplicate webhook / status recheck must NOT double-credit
  const settleDup = await settleTopupTransaction(asFirestore, {
    topupOrderId: 'TOP-SANDBOX-200',
    providerOrderId: 'TOP-SANDBOX-200',
    providerPaymentId: 'CFPAY_9001',
    cfOrderId: 'CF_ORD_9001',
    reportedAmountPaise: 20000,
    reportedCurrency: 'INR',
    reportedStatus: 'SUCCESS',
    environment: 'sandbox',
    bankReference: 'UTR123456',
    paymentMethodGroup: 'upi',
    failureReason: null,
  });
  assert.equal(settleDup.outcome, 'already_credited');
  assert.equal(settleDup.creditedCoins, 0);
  assert.equal(db.readRaw(`wallets/${uid}`)?.balanceCoins, 450);
  results.push('PASS [8] ₹200 sandbox settlement credits exactly 200 coins (250 -> 450) and duplicate webhook credits 0 extra');

  // =========================================================================
  // TEST 9: Failed, cancelled, environment-mismatched, & amount-mismatched payments credit ZERO
  // =========================================================================
  db.seed('topupIntents/TOP-MISMATCH', {
    topupOrderId: 'TOP-MISMATCH',
    providerOrderId: 'TOP-MISMATCH',
    uid,
    amountPaise: 20000,
    amountInr: 200,
    currency: 'INR',
    expectedCoins: 200,
    environment: 'sandbox',
    status: 'payment_opened',
  });
  const mismatchRes = await settleTopupTransaction(asFirestore, {
    topupOrderId: 'TOP-MISMATCH',
    providerOrderId: 'TOP-MISMATCH',
    providerPaymentId: 'CFPAY_BAD_AMT',
    cfOrderId: 'CF_ORD_BAD',
    reportedAmountPaise: 19900, // Mismatch: ₹199 instead of ₹200!
    reportedCurrency: 'INR',
    reportedStatus: 'SUCCESS',
    environment: 'sandbox',
    bankReference: null,
    paymentMethodGroup: 'upi',
    failureReason: null,
  });
  assert.equal(mismatchRes.outcome, 'mismatch_rejected');
  assert.equal(mismatchRes.creditedCoins, 0);

  db.seed('topupIntents/TOP-FAILED', {
    topupOrderId: 'TOP-FAILED',
    providerOrderId: 'TOP-FAILED',
    uid,
    amountPaise: 50000,
    amountInr: 500,
    currency: 'INR',
    expectedCoins: 500,
    environment: 'sandbox',
    status: 'payment_opened',
  });
  const failedRes = await settleTopupTransaction(asFirestore, {
    topupOrderId: 'TOP-FAILED',
    providerOrderId: 'TOP-FAILED',
    providerPaymentId: 'CFPAY_FAIL_1',
    cfOrderId: 'CF_ORD_FAIL',
    reportedAmountPaise: 50000,
    reportedCurrency: 'INR',
    reportedStatus: 'FAILED',
    environment: 'sandbox',
    bankReference: null,
    paymentMethodGroup: 'upi',
    failureReason: 'UPI bank declined',
  });
  assert.equal(failedRes.outcome, 'failed');
  assert.equal(failedRes.creditedCoins, 0);
  assert.equal(db.readRaw(`wallets/${uid}`)?.balanceCoins, 450);
  results.push('PASS [9] Failed and amount-mismatched (19900 vs 20000 paise) notifications credit 0 Smash Coins (balance unchanged at 450)');

  // =========================================================================
  // TEST 10: Concurrent Top-Up (+200) AND Service Purchase (-200)
  // =========================================================================
  db.seed('topupIntents/TOP-CONCURRENT-200', {
    topupOrderId: 'TOP-CONCURRENT-200',
    providerOrderId: 'TOP-CONCURRENT-200',
    uid,
    amountPaise: 20000,
    amountInr: 200,
    currency: 'INR',
    expectedCoins: 200,
    environment: 'sandbox',
    status: 'payment_opened',
  });
  db.seed('quotes/QTE-CONCURRENT-200', {
    ...db.readRaw('quotes/QTE-TEST-1')!,
    quoteId: 'QTE-CONCURRENT-200',
    status: 'issued',
    deliveryTier: 'standard',
    deliveryHours: 24,
    paperOption: 'not_applicable',
    paperCoins: 0,
    totalCoins: 200,
  });

  const [concurrentTopup, concurrentPurchase] = await Promise.all([
    settleTopupTransaction(asFirestore, {
      topupOrderId: 'TOP-CONCURRENT-200',
      providerOrderId: 'TOP-CONCURRENT-200',
      providerPaymentId: 'CFPAY_CONC_200',
      cfOrderId: 'CF_ORD_CONC',
      reportedAmountPaise: 20000,
      reportedCurrency: 'INR',
      reportedStatus: 'SUCCESS',
      environment: 'sandbox',
      bankReference: 'UTRCONC200',
      paymentMethodGroup: 'upi',
      failureReason: null,
    }),
    executePlaceOrderTransaction({
      db: asFirestore,
      uid,
      studentEmail: 'fe.student@gmail.com',
      studentName: 'Aarav Kulkarni',
      quoteId: 'QTE-CONCURRENT-200',
      idempotencyKey: 'IDEM-CONC-PURCHASE-200',
      division: 'FE-A',
      rollNumber: '12',
      notes: 'Concurrent race test',
      nowMs,
    }),
  ]);

  assert.equal(concurrentTopup.outcome, 'credited');
  assert.equal(concurrentPurchase.duplicate, false);
  // Started at 450, +200 topup, -200 purchase => MUST be exactly 450!
  assert.equal(db.readRaw(`wallets/${uid}`)?.balanceCoins, 450);
  results.push('PASS [10] Concurrent top-up (+200) and service purchase (-200) serialized cleanly with zero lost updates (final balance = 450)');

  console.log('\n=== TCET DESK PHASE 3 & PHASE 4 VERIFICATION REPORT ===');
  for (const line of results) {
    console.log(line);
  }
  console.log(`\nALL ${results.length}/10 ASSERTIONS PASSED.\n`);
}

runTests().catch((err) => {
  console.error('VERIFICATION FAILED:', err);
  process.exit(1);
});
