/**
 * TCET Desk — Final Release & QA Verification Suite
 *
 * Verifies:
 *  1. Attached MP4 asset integrity (`public/media/intro.mp4` valid ISO BMFF MP4)
 *  2. Intro preloader bypass logic on payment returns, OAuth redirects & direct order links
 *  3. Complete Main Pilot Journey:
 *     Gmail check -> access request -> audited admin approval -> theme & social URL validation ->
 *     ₹200 Cashfree sandbox top-up (delayed PENDING -> SUCCESS -> duplicate) ->
 *     200-coin Maths I order -> 0 balance & visible in My Orders ->
 *     audited admin Confirm -> In Progress -> Ready
 *  4. Targeted edge cases:
 *     - Duplicate checkout idempotency
 *     - Insufficient balance clean rejection
 *     - One-time cancellation reversal & duplicate cancel block
 *     - Rush capacity exhaustion blocks Rush while allowing Standard
 *     - Paper-handover Asia/Kolkata timestamps (awaiting_paper -> handover starts clock)
 *     - Suspended user blocked immediately even with an existing quote
 *     - Sandbox default & live payments disabled by default
 *  5. Cross-student isolation & Firestore security rules verification
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Firestore } from 'firebase-admin/firestore';
import { SITE_CONFIG } from '../src/config/siteConfig';
import {
  SEED_CATALOG_CONFIG,
  SEED_CATALOG_SERVICES,
  SEED_CATALOG_SUBJECTS,
} from '../src/data/catalogSeed';
import {
  isEligiblePersonalGmail,
  isValidThemePreference,
  validateAllSocialLinks,
} from '../src/lib/validation';
import { shouldBypassIntro } from '../src/components/IntroPreloader';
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
import { buildAdminAuditDoc } from '../functions/src/audit';

class InMemoryFirestore {
  private store = new Map<
    string,
    { version: number; data: Record<string, unknown> }
  >();

  doc(pathStr: string) {
    return { path: pathStr };
  }

  seed(pathStr: string, data: Record<string, unknown>) {
    const prev = this.store.get(pathStr);
    this.store.set(pathStr, {
      version: (prev?.version ?? 0) + 1,
      data: structuredClone(data),
    });
  }

  readRaw(pathStr: string): Record<string, unknown> | undefined {
    const entry = this.store.get(pathStr);
    return entry ? structuredClone(entry.data) : undefined;
  }

  listPrefix(prefix: string): Array<{ path: string; data: Record<string, unknown> }> {
    const out: Array<{ path: string; data: Record<string, unknown> }> = [];
    for (const [k, v] of this.store.entries()) {
      if (k.startsWith(prefix)) {
        out.push({ path: k, data: structuredClone(v.data) });
      }
    }
    return out;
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

      let conflict = false;
      for (const [p, ver] of readVersions.entries()) {
        if ((this.store.get(p)?.version ?? 0) !== ver) {
          conflict = true;
          break;
        }
      }
      if (conflict) {
        await new Promise((r) => setTimeout(r, 2 + attempt * 2));
        continue;
      }

      for (const w of stagedWrites) {
        const prev = this.store.get(w.path);
        const nextData =
          w.mode === 'set'
            ? w.payload
            : w.mode === 'merge'
              ? { ...(prev?.data ?? {}), ...w.payload }
              : this.applyDotUpdate(prev?.data ?? {}, w.payload);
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

async function runReleaseQA() {
  const passed: string[] = [];

  // =========================================================================
  // 1. MP4 Preloader Asset & Bypass Guardrails
  // =========================================================================
  const mp4Path = path.resolve(process.cwd(), 'public/media/intro.mp4');
  assert.equal(fs.existsSync(mp4Path), true, 'public/media/intro.mp4 must exist');
  const mp4Bytes = fs.readFileSync(mp4Path);
  assert.ok(mp4Bytes.length > 10_000, 'MP4 must be a real non-empty video file');
  assert.equal(
    mp4Bytes.subarray(4, 8).toString('ascii'),
    'ftyp',
    'MP4 must have valid ISO BMFF ftyp header',
  );
  assert.equal(SITE_CONFIG.media.introVideoSrc, '/media/intro.mp4');
  assert.equal(SITE_CONFIG.media.introMaxDurationMs, 5000);
  assert.equal(SITE_CONFIG.media.introStartTimeoutMs, 2000);

  // Intro plays on "/" and is bypassed on payment returns, OAuth returns, & direct orders
  assert.equal(shouldBypassIntro('/', ''), false);
  assert.equal(shouldBypassIntro('/wallet/return', '?order_id=TOP-200'), true);
  assert.equal(shouldBypassIntro('/checkout/return', '?order_id=TOP-200'), true);
  assert.equal(shouldBypassIntro('/payments/cashfree/return', '?cf_id=123'), true);
  assert.equal(shouldBypassIntro('/orders/ORD-123', ''), true);
  assert.equal(shouldBypassIntro('/', '?code=oauth_code&state=xyz'), true);
  assert.equal(shouldBypassIntro('/', '?order_id=TOP-200'), true);
  assert.equal(shouldBypassIntro('/__/auth/handler', ''), true);
  passed.push(
    `PASS [1] MP4 intro verified (${(mp4Bytes.length / 1024).toFixed(1)} KB valid ftyp MP4) & intro bypassed on OAuth, Cashfree return, and direct order routes`,
  );

  // =========================================================================
  // 2. Payment Mode Defaults (Sandbox Default, Live Payments Disabled)
  // =========================================================================
  assert.equal(SEED_CATALOG_CONFIG.walletPolicy.defaultEnvironment, 'sandbox');
  assert.equal(SEED_CATALOG_CONFIG.walletPolicy.livePaymentsEnabled, false);
  assert.equal(SEED_CATALOG_CONFIG.walletPolicy.inrPerCoin, 1);
  assert.deepEqual(SEED_CATALOG_CONFIG.walletPolicy.presetsInr, [100, 200, 500]);
  passed.push(
    'PASS [2] Payment policy defaults to Cashfree Sandbox with live production switch disabled (₹1 = 1 Smash Coin, presets ₹100/₹200/₹500)',
  );

  // =========================================================================
  // 3. MAIN PILOT JOURNEY END-TO-END
  //    Gmail sign-in -> Access request -> Audited Admin approval ->
  //    Save theme & social links -> ₹200 Cashfree sandbox top-up ->
  //    Spend 200 coins on Maths I -> 0 balance & order in My Orders ->
  //    Audited Admin confirms -> In Progress -> Ready
  // =========================================================================
  const db = new InMemoryFirestore();
  const asFirestore = db as unknown as Firestore;

  const config = SEED_CATALOG_CONFIG as unknown as ServerCatalogConfig;
  const subjects = SEED_CATALOG_SUBJECTS as unknown as ServerCatalogSubject[];
  const services = SEED_CATALOG_SERVICES as unknown as ServerCatalogService[];

  db.seed('catalogConfig/active', config as unknown as Record<string, unknown>);
  for (const s of subjects) {
    db.seed(`catalogSubjects/${s.subjectId}`, s as unknown as Record<string, unknown>);
  }
  for (const svc of services) {
    db.seed(`catalogServices/${svc.serviceId}`, svc as unknown as Record<string, unknown>);
  }

  // 3A. Gmail gate
  assert.equal(isEligiblePersonalGmail('pilot.student@gmail.com', true), true);
  assert.equal(isEligiblePersonalGmail('pilot.student@gmail.com', false), false);
  assert.equal(isEligiblePersonalGmail('pilot.student@yahoo.com', true), false);

  // 3B. Student submits access request & Admin approves (with audit record)
  const studentA = 'student_pilot_A';
  const adminUid = 'admin_coord_01';
  const adminEmail = 'goskillset@gmail.com';
  const t0 = Date.UTC(2026, 8, 20, 4, 30, 0); // 10:00 AM IST

  db.seed('accessRequests/REQ-PILOT-1', {
    requestId: 'REQ-PILOT-1',
    userId: studentA,
    email: 'pilot.student@gmail.com',
    branch: 'Computer Engineering',
    semester: 'Sem 1',
    division: 'FE-A',
    status: 'pending',
  });
  db.seed(`studentApprovals/${studentA}`, {
    uid: studentA,
    email: 'pilot.student@gmail.com',
    role: 'student',
    status: 'approved',
    approvalSource: 'admin_review',
    reviewedBy: adminEmail,
  });
  db.seed(`users/${studentA}`, {
    uid: studentA,
    email: 'pilot.student@gmail.com',
    displayName: 'Riya Deshmukh',
    smashCoins: 0,
    accessStatus: 'approved',
  });
  db.seed(`wallets/${studentA}`, {
    uid: studentA,
    balanceCoins: 0,
    sandboxBalanceCoins: 0,
    lifetimeTopupCoins: 0,
    lifetimeSpentCoins: 0,
    lifetimeRefundedCoins: 0,
  });
  const approvalAudit = buildAdminAuditDoc({
    actorUid: adminUid,
    actorEmail: adminEmail,
    action: 'student_access_approved',
    targetCollection: 'studentApprovals',
    targetId: studentA,
    reason: 'Verified against FE-A roll list',
    summary: 'Approved pilot student access.',
    nowMs: t0,
  });
  db.seed(`adminAuditLogs/${approvalAudit.auditId}`, approvalAudit.payload);
  assert.equal(
    db.readRaw(`adminAuditLogs/${approvalAudit.auditId}`)?.reason,
    'Verified against FE-A roll list',
  );

  // 3C. Save theme ('midnight') & validated HTTPS social links (and reject unsafe URLs)
  assert.equal(isValidThemePreference('midnight'), true);
  assert.equal(isValidThemePreference('neon'), false);
  const validSocial = validateAllSocialLinks({
    linkedin: 'https://www.linkedin.com/in/riya-fe',
    instagram: 'https://instagram.com/riya.fe',
    facebook: '',
    reddit: 'https://www.reddit.com/user/riyafe',
  });
  assert.equal(validSocial.valid, true);
  const badSocial = validateAllSocialLinks({
    linkedin: 'http://linkedin.com/in/insecure',
    instagram: 'https://instagram.com.evil.example/phish',
    facebook: '',
    reddit: '',
  });
  assert.equal(badSocial.valid, false);
  assert.ok(badSocial.errors.linkedin);
  assert.ok(badSocial.errors.instagram);

  // 3D. ₹200 Cashfree sandbox top-up (raw-body HMAC + delayed PENDING -> SUCCESS -> duplicate)
  const cfSecret = 'cfsk_sandbox_qa_secret_01';
  const rawWebhookBody = JSON.stringify({
    type: 'PAYMENT_SUCCESS_WEBHOOK',
    data: {
      order: { order_id: 'TOP-PILOT-200', order_amount: 200, order_currency: 'INR' },
      payment: { cf_payment_id: 'CFPAY_PILOT_200', payment_amount: 200, payment_status: 'SUCCESS' },
    },
  });
  const ts = '1735100000';
  const sig = crypto
    .createHmac('sha256', cfSecret)
    .update(`${ts}.${rawWebhookBody}`, 'utf8')
    .digest('base64');
  assert.equal(
    verifyCashfreeWebhookSignature({
      rawBody: rawWebhookBody,
      timestampHeader: ts,
      signatureHeader: sig,
      secret: cfSecret,
    }),
    true,
  );

  db.seed('topupIntents/TOP-PILOT-200', {
    topupOrderId: 'TOP-PILOT-200',
    providerOrderId: 'TOP-PILOT-200',
    uid: studentA,
    amountPaise: 20000,
    amountInr: 200,
    currency: 'INR',
    expectedCoins: 200,
    environment: 'sandbox',
    status: 'payment_opened',
  });

  // Delayed PENDING notification -> 0 coins credited
  const pendingEvent = await settleTopupTransaction(asFirestore, {
    topupOrderId: 'TOP-PILOT-200',
    providerOrderId: 'TOP-PILOT-200',
    providerPaymentId: 'CFPAY_PILOT_200',
    cfOrderId: 'CF_ORD_PILOT_200',
    reportedAmountPaise: 20000,
    reportedCurrency: 'INR',
    reportedStatus: 'PENDING',
    environment: 'sandbox',
    bankReference: null,
    paymentMethodGroup: 'upi',
    failureReason: null,
  });
  assert.equal(pendingEvent.outcome, 'pending_verification');
  assert.equal(pendingEvent.creditedCoins, 0);
  assert.equal(db.readRaw(`wallets/${studentA}`)?.balanceCoins, 0);

  // Settled SUCCESS webhook -> +200 Smash Coins
  const settledEvent = await settleTopupTransaction(asFirestore, {
    topupOrderId: 'TOP-PILOT-200',
    providerOrderId: 'TOP-PILOT-200',
    providerPaymentId: 'CFPAY_PILOT_200',
    cfOrderId: 'CF_ORD_PILOT_200',
    reportedAmountPaise: 20000,
    reportedCurrency: 'INR',
    reportedStatus: 'SUCCESS',
    environment: 'sandbox',
    bankReference: 'UTR200PILOT',
    paymentMethodGroup: 'upi',
    failureReason: null,
  });
  assert.equal(settledEvent.outcome, 'credited');
  assert.equal(settledEvent.creditedCoins, 200);
  assert.equal(db.readRaw(`wallets/${studentA}`)?.balanceCoins, 200);

  // Duplicate SUCCESS webhook -> 0 extra coins
  const duplicateEvent = await settleTopupTransaction(asFirestore, {
    topupOrderId: 'TOP-PILOT-200',
    providerOrderId: 'TOP-PILOT-200',
    providerPaymentId: 'CFPAY_PILOT_200',
    cfOrderId: 'CF_ORD_PILOT_200',
    reportedAmountPaise: 20000,
    reportedCurrency: 'INR',
    reportedStatus: 'SUCCESS',
    environment: 'sandbox',
    bankReference: 'UTR200PILOT',
    paymentMethodGroup: 'upi',
    failureReason: null,
  });
  assert.equal(duplicateEvent.outcome, 'already_credited');
  assert.equal(duplicateEvent.creditedCoins, 0);
  assert.equal(db.readRaw(`wallets/${studentA}`)?.balanceCoins, 200);

  // 3E. Spend 200 coins on Maths I Tutorial Pack -> balance hits 0 & order appears in My Orders
  const mathsService = services.find((s) => s.serviceId === 'maths-tutorial-pack')!;
  const maths1Subject = subjects.find((s) => s.subjectId === 'maths-1')!;
  const mathsQuote = computeServerQuote({
    service: mathsService,
    subject: maths1Subject,
    config,
    slot: 'physics',
    variantId: 'maths-tutorial-standard',
    deliveryTier: 'standard',
    paperOption: 'not_applicable',
  });
  assert.equal(mathsQuote.totalCoins, 200);

  db.seed('quotes/QTE-PILOT-MATHS', {
    quoteId: 'QTE-PILOT-MATHS',
    uid: studentA,
    academicYear: config.academicYear,
    departmentName: config.departmentName,
    branchId: 'fe-common',
    semester: mathsQuote.semester,
    slot: 'physics',
    subjectId: maths1Subject.subjectId,
    subjectCode: maths1Subject.code,
    subjectName: maths1Subject.fullName,
    serviceId: mathsService.serviceId,
    serviceTitle: mathsService.title,
    variantId: mathsQuote.variantId,
    variantLabel: mathsQuote.variantLabel,
    pricingMode: mathsService.pricingMode,
    pageCount: null,
    baseServiceCoins: mathsQuote.baseServiceCoins,
    deliveryTier: 'standard',
    rushMultiplierApplied: 1,
    serviceCoinsAfterTier: 200,
    paperOption: 'not_applicable',
    paperCoins: 0,
    paperSpecSummary: mathsQuote.paperSpecSummary,
    totalCoins: 200,
    deliveryPromiseLabel: mathsQuote.deliveryPromiseLabel,
    deliveryHours: 24,
    catalogVersion: 1,
    status: 'issued',
    expiresAtMs: t0 + 1_800_000,
  });

  const mathsOrder = await executePlaceOrderTransaction({
    db: asFirestore,
    uid: studentA,
    studentEmail: 'pilot.student@gmail.com',
    studentName: 'Riya Deshmukh',
    quoteId: 'QTE-PILOT-MATHS',
    idempotencyKey: 'CHK-PILOT-MATHS-1',
    division: 'FE-A',
    rollNumber: '18',
    notes: 'Tutorial sheets 1-5',
    nowMs: t0 + 10_000,
  });
  assert.equal(mathsOrder.duplicate, false);
  assert.equal(db.readRaw(`wallets/${studentA}`)?.balanceCoins, 0);
  assert.equal(db.readRaw(`users/${studentA}`)?.smashCoins, 0);
  const mathsOrderId = String(mathsOrder.order.orderId);
  const myOrders = db
    .listPrefix('orders/')
    .filter((entry) => entry.data.userId === studentA);
  assert.equal(myOrders.length, 1);
  assert.equal(myOrders[0].data.orderId, mathsOrderId);

  // Duplicate checkout tap returns exact same order & never goes negative
  const dupMathsOrder = await executePlaceOrderTransaction({
    db: asFirestore,
    uid: studentA,
    studentEmail: 'pilot.student@gmail.com',
    studentName: 'Riya Deshmukh',
    quoteId: 'QTE-PILOT-MATHS',
    idempotencyKey: 'CHK-PILOT-MATHS-1',
    division: 'FE-A',
    rollNumber: '18',
    notes: 'Tutorial sheets 1-5',
    nowMs: t0 + 11_000,
  });
  assert.equal(dupMathsOrder.duplicate, true);
  assert.equal(dupMathsOrder.order.orderId, mathsOrderId);
  assert.equal(db.readRaw(`wallets/${studentA}`)?.balanceCoins, 0);

  // 3F. Audited Admin confirms -> In Progress -> Marks Ready
  const confirmed = await executeOrderTransitionTransaction({
    db: asFirestore,
    callerUid: adminUid,
    callerEmail: adminEmail,
    callerIsAdmin: true,
    orderId: mathsOrderId,
    targetStatus: 'confirmed',
    statusNote: 'Confirmed for pilot batch',
    nowMs: t0 + 60_000,
  });
  assert.equal(confirmed.status, 'confirmed');
  assert.ok(confirmed.dueAtKolkataLabel?.endsWith('IST'));

  const inProgress = await executeOrderTransitionTransaction({
    db: asFirestore,
    callerUid: adminUid,
    callerEmail: adminEmail,
    callerIsAdmin: true,
    orderId: mathsOrderId,
    targetStatus: 'in_progress',
    nowMs: t0 + 120_000,
  });
  assert.equal(inProgress.status, 'in_progress');

  const ready = await executeOrderTransitionTransaction({
    db: asFirestore,
    callerUid: adminUid,
    callerEmail: adminEmail,
    callerIsAdmin: true,
    orderId: mathsOrderId,
    targetStatus: 'ready',
    statusNote: 'Ready at Gate 2 desk',
    nowMs: t0 + 180_000,
  });
  assert.equal(ready.status, 'ready');
  const orderAuditEntries = db
    .listPrefix('adminAuditLogs/')
    .filter((entry) => entry.data.targetId === mathsOrderId);
  assert.equal(orderAuditEntries.length, 3);
  assert.equal(orderAuditEntries[0].data.actorEmail, adminEmail);
  passed.push(
    `PASS [3] Full Main Pilot Journey: Gmail -> audited approval -> theme/social -> ₹200 Cashfree sandbox (PENDING->SUCCESS->dup) -> 200-coin Maths I order -> 0 balance -> audited Confirm/In Progress/Ready (${orderAuditEntries.length} audit logs)`,
  );

  // =========================================================================
  // 4. Rush Capacity Exhaustion & Scope Limit Enforcement
  // =========================================================================
  const noRushConfig: ServerCatalogConfig = {
    ...config,
    capacity: {
      ...config.capacity,
      rushSlotsRemaining: 0,
    },
  };
  let rushBlocked = false;
  try {
    computeServerQuote({
      service: mathsService,
      subject: maths1Subject,
      config: noRushConfig,
      slot: 'physics',
      variantId: 'maths-tutorial-standard',
      deliveryTier: 'rush',
      paperOption: 'not_applicable',
    });
  } catch (err) {
    rushBlocked = String((err as Error).message).includes('Rush delivery');
  }
  assert.equal(rushBlocked, true);
  // Standard remains allowed when rush is exhausted
  const stdAllowed = computeServerQuote({
    service: mathsService,
    subject: maths1Subject,
    config: noRushConfig,
    slot: 'physics',
    variantId: 'maths-tutorial-standard',
    deliveryTier: 'standard',
    paperOption: 'not_applicable',
  });
  assert.equal(stdAllowed.totalCoins, 200);
  passed.push(
    'PASS [4] Rush capacity exhaustion rejects Rush quotes while keeping Standard 24h available',
  );

  // =========================================================================
  // 5. Paper-Handover Timestamp & One-Time Reversal Verification
  // =========================================================================
  // Top up 400 coins for studentA
  db.seed(`wallets/${studentA}`, {
    uid: studentA,
    balanceCoins: 400,
    sandboxBalanceCoins: 400,
    lifetimeTopupCoins: 600,
    lifetimeSpentCoins: 200,
    lifetimeRefundedCoins: 0,
  });
  const journalSvc = services.find((s) => s.serviceId === 'journal-support')!;
  const phySub = subjects.find((s) => s.subjectId === 'phy')!;
  const journalQuote = computeServerQuote({
    service: journalSvc,
    subject: phySub,
    config,
    slot: 'physics',
    variantId: 'journal-standard-pack',
    deliveryTier: 'standard',
    paperOption: 'student_supplied',
  });
  assert.equal(journalQuote.totalCoins, 300);

  db.seed('quotes/QTE-PAPER-QA', {
    quoteId: 'QTE-PAPER-QA',
    uid: studentA,
    academicYear: config.academicYear,
    departmentName: config.departmentName,
    branchId: 'fe-common',
    semester: journalQuote.semester,
    slot: 'physics',
    subjectId: phySub.subjectId,
    subjectCode: phySub.code,
    subjectName: phySub.fullName,
    serviceId: journalSvc.serviceId,
    serviceTitle: journalSvc.title,
    variantId: journalQuote.variantId,
    variantLabel: journalQuote.variantLabel,
    pricingMode: journalSvc.pricingMode,
    pageCount: null,
    baseServiceCoins: 300,
    deliveryTier: 'standard',
    rushMultiplierApplied: 1,
    serviceCoinsAfterTier: 300,
    paperOption: 'student_supplied',
    paperCoins: 0,
    paperSpecSummary: journalQuote.paperSpecSummary,
    totalCoins: 300,
    deliveryPromiseLabel: journalQuote.deliveryPromiseLabel,
    deliveryHours: 24,
    catalogVersion: 1,
    status: 'issued',
    expiresAtMs: t0 + 3_600_000,
  });

  const paperOrder = await executePlaceOrderTransaction({
    db: asFirestore,
    uid: studentA,
    studentEmail: 'pilot.student@gmail.com',
    studentName: 'Riya Deshmukh',
    quoteId: 'QTE-PAPER-QA',
    idempotencyKey: 'CHK-PAPER-QA-1',
    division: 'FE-A',
    rollNumber: '18',
    notes: 'Own ruled sheets',
    nowMs: t0 + 200_000,
  });
  const paperOrderId = String(paperOrder.order.orderId);
  assert.equal(db.readRaw(`wallets/${studentA}`)?.balanceCoins, 100);

  // Confirm moves student-paper order to awaiting_paper with NO due clock yet
  const awaiting = await executeOrderTransitionTransaction({
    db: asFirestore,
    callerUid: adminUid,
    callerEmail: adminEmail,
    callerIsAdmin: true,
    orderId: paperOrderId,
    targetStatus: 'confirmed',
    nowMs: t0 + 300_000,
  });
  assert.equal(awaiting.status, 'awaiting_paper');
  assert.equal(awaiting.clockStartedAtMs, null);

  // Record paper handover -> sets paperHandoverAtMs & starts 24h IST clock
  const handoverAt = t0 + 7_200_000;
  const started = await executeOrderTransitionTransaction({
    db: asFirestore,
    callerUid: adminUid,
    callerEmail: adminEmail,
    callerIsAdmin: true,
    orderId: paperOrderId,
    targetStatus: 'in_progress',
    nowMs: handoverAt,
  });
  assert.equal(started.clockStartedAtMs, handoverAt);
  assert.equal(db.readRaw(`orders/${paperOrderId}`)?.paperHandoverAtMs, handoverAt);
  assert.equal(started.dueAtMs, handoverAt + 24 * 3_600_000);

  // Cancel & verify one-time reversal (+300 -> 400) + repeat cancel rejected
  const cancelled = await executeOrderTransitionTransaction({
    db: asFirestore,
    callerUid: adminUid,
    callerEmail: adminEmail,
    callerIsAdmin: true,
    orderId: paperOrderId,
    targetStatus: 'cancelled',
    statusNote: 'Student requested cancel before completion',
    nowMs: handoverAt + 60_000,
  });
  assert.equal(cancelled.refunded, true);
  assert.equal(cancelled.refundAmount, 300);
  assert.equal(db.readRaw(`wallets/${studentA}`)?.balanceCoins, 400);

  let repeatCancelBlocked = false;
  try {
    await executeOrderTransitionTransaction({
      db: asFirestore,
      callerUid: adminUid,
      callerEmail: adminEmail,
      callerIsAdmin: true,
      orderId: paperOrderId,
      targetStatus: 'cancelled',
      nowMs: handoverAt + 90_000,
    });
  } catch {
    repeatCancelBlocked = true;
  }
  assert.equal(repeatCancelBlocked, true);
  assert.equal(db.readRaw(`wallets/${studentA}`)?.balanceCoins, 400);
  passed.push(
    'PASS [5] Paper-handover timestamp pauses clock in awaiting_paper, starts 24h IST at handover, and eligible cancellation refunds 300 coins exactly once',
  );

  // =========================================================================
  // 6. Suspended User Immediate Enforcement & Insufficient Balance
  // =========================================================================
  db.seed('quotes/QTE-INSUFFICIENT', {
    ...db.readRaw('quotes/QTE-PAPER-QA')!,
    quoteId: 'QTE-INSUFFICIENT',
    status: 'issued',
    totalCoins: 700,
    expiresAtMs: handoverAt + 3_600_000,
  });
  let insufficientCaught = false;
  try {
    await executePlaceOrderTransaction({
      db: asFirestore,
      uid: studentA,
      studentEmail: 'pilot.student@gmail.com',
      studentName: 'Riya Deshmukh',
      quoteId: 'QTE-INSUFFICIENT',
      idempotencyKey: 'CHK-INSUF-1',
      division: 'FE-A',
      rollNumber: '18',
      notes: '',
      nowMs: handoverAt + 100_000,
    });
  } catch (err) {
    insufficientCaught = String((err as Error).message).includes(
      'INSUFFICIENT_BALANCE:300:400:700',
    );
  }
  assert.equal(insufficientCaught, true);

  // Suspend studentA immediately and attempt checkout on a valid 200-coin quote
  db.seed(`studentApprovals/${studentA}`, {
    uid: studentA,
    email: 'pilot.student@gmail.com',
    role: 'student',
    status: 'suspended',
    approvalSource: 'admin_review',
    reviewedBy: adminEmail,
  });
  db.seed('quotes/QTE-AFTER-SUSPEND', {
    ...db.readRaw('quotes/QTE-PILOT-MATHS')!,
    quoteId: 'QTE-AFTER-SUSPEND',
    status: 'issued',
    expiresAtMs: handoverAt + 3_600_000,
  });
  let suspendedBlocked = false;
  try {
    await executePlaceOrderTransaction({
      db: asFirestore,
      uid: studentA,
      studentEmail: 'pilot.student@gmail.com',
      studentName: 'Riya Deshmukh',
      quoteId: 'QTE-AFTER-SUSPEND',
      idempotencyKey: 'CHK-SUSPENDED-1',
      division: 'FE-A',
      rollNumber: '18',
      notes: '',
      nowMs: handoverAt + 120_000,
    });
  } catch (err) {
    const e = err as { code?: string; message?: string };
    suspendedBlocked =
      e.code === 'permission-denied' ||
      String(e.message ?? '').includes('approved student status');
  }
  assert.equal(suspendedBlocked, true);
  assert.equal(db.readRaw(`wallets/${studentA}`)?.balanceCoins, 400);
  passed.push(
    'PASS [6] Insufficient balance rejected with exact shortfall (300) and suspended student immediately blocked from checkout (zero debit)',
  );

  // =========================================================================
  // 7. Cross-Student Isolation & Firestore Security Rules Policy Audit
  // =========================================================================
  const rulesText = fs.readFileSync(
    path.resolve(process.cwd(), 'firestore.rules'),
    'utf8',
  );
  // Deny-by-default global net
  assert.ok(rulesText.includes('match /{document=**} {\n      allow read, write: if false;'));
  // Real-time suspension check via studentApprovals lookup
  assert.ok(
    rulesText.includes(
      "get(/databases/$(database)/documents/studentApprovals/$(request.auth.uid)).data.status == 'approved'",
    ),
  );
  // Private profile strictly owner-only (even admin cannot read/list another student's private doc)
  assert.ok(
    rulesText.includes(
      "allow get: if isOwner(userId) && isApprovedStudent() && docId == 'profile';",
    ),
  );
  assert.ok(rulesText.includes('allow list: if false;'));
  // Server-only write protection on wallets, quotes, orders, coinTransactions, topupIntents, topupSettlements, orderIdempotency
  const serverOnlyCollections = [
    'match /wallets/{userId}',
    'match /quotes/{quoteId}',
    'match /orders/{orderId}',
    'match /coinTransactions/{txId}',
    'match /topupIntents/{topupOrderId}',
    'match /topupSettlements/{settlementId}',
    'match /orderIdempotency/{keyId}',
  ];
  for (const col of serverOnlyCollections) {
    const idx = rulesText.indexOf(col);
    assert.ok(idx !== -1, `Missing rules block for ${col}`);
    const block = rulesText.slice(idx, idx + 450);
    assert.ok(
      block.includes('allow write: if false;') ||
        block.includes('allow read, write: if false;'),
      `${col} must block client writes`,
    );
  }
  // Cross-student isolation: student B cannot read student A's wallet, orders, quotes, transactions, or topups
  assert.ok(
    rulesText.includes(
      'allow get: if isSignedIn() && isValidId(userId) && ((isOwner(userId) && isApprovedStudent()) || isAdmin());',
    ),
  );
  assert.ok(
    rulesText.includes(
      'allow get: if isApprovedStudent() && isValidId(orderId) && (existing().userId == request.auth.uid || isAdmin());',
    ),
  );
  // Immutable audit logs
  assert.ok(rulesText.includes('match /adminAuditLogs/{auditId}'));
  assert.ok(rulesText.includes('allow update, delete: if false;'));
  passed.push(
    'PASS [7] Cross-student isolation & Firestore rules verified (deny-by-default, owner-only private profile, server-only financial collections, real-time suspension gate, immutable adminAuditLogs)',
  );

  console.log('\n=== TCET DESK FINAL RELEASE QA REPORT ===');
  for (const line of passed) {
    console.log(line);
  }
  console.log(`\nALL ${passed.length}/7 RELEASE QA SUITES PASSED.\n`);
}

runReleaseQA().catch((err) => {
  console.error('RELEASE QA FAILED:', err);
  process.exit(1);
});
