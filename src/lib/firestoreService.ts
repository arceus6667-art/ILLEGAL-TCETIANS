import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { SITE_CONFIG } from '../config/siteConfig';
import {
  SEED_CATALOG_CONFIG,
  SEED_CATALOG_SERVICES,
  SEED_CATALOG_SUBJECTS,
} from '../data/catalogSeed';
import {
  FIELD_LIMITS,
  type AcademicSlot,
  type AccessRequestRecord,
  type AccessRequestStatus,
  type AdminAuditLogRecord,
  type ApprovalSource,
  type CatalogBatchConfig,
  type CatalogService,
  type CatalogSubject,
  type CoinTransactionRecord,
  type CoinTxType,
  type DeliveryTier,
  type EnrollmentAllowlistRecord,
  type OfficialQuoteRecord,
  type OrderRecord,
  type OrderSnapshot,
  type OrderStatus,
  type PaperOption,
  type PaymentEnvironment,
  type PrivateProfileRecord,
  type SocialLinks,
  type StudentApprovalRecord,
  type StudentApprovalStatus,
  type StudentRole,
  type ThemePreference,
  type TopupIntentRecord,
  type TopupIntentStatus,
  type UserProfile,
  type WalletRecord,
} from '../types/models';
import {
  db,
  functions,
  handleFirestoreError,
  OperationType,
} from './firebase';
import {
  isEligiblePersonalGmail,
  isValidThemePreference,
  normalizeEmail,
  validateAllSocialLinks,
  validateDisplayName,
} from './validation';

function clampString(value: string, max: number): string {
  return value.trim().slice(0, max);
}

function generateSafeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8).toUpperCase();
  const ts = Date.now().toString(36).toUpperCase();
  return `${prefix}-${ts}-${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

function toMillis(ts: unknown): number {
  if (ts instanceof Timestamp) {
    return ts.toMillis();
  }
  if (typeof ts === 'number') {
    return ts;
  }
  return Date.now();
}

export function isBootstrappedAdminEmail(
  email: string | null | undefined,
  emailVerified: boolean | null | undefined,
): boolean {
  if (!emailVerified) return false;
  return (
    normalizeEmail(email) === normalizeEmail(SITE_CONFIG.admin.bootstrapEmail)
  );
}

function mapApprovalDoc(
  data: Record<string, unknown>,
  fallbackUid: string,
): StudentApprovalRecord {
  return {
    uid: String(data.uid ?? fallbackUid),
    email: String(data.email ?? ''),
    role: (data.role as StudentRole) || 'student',
    status: (data.status as StudentApprovalStatus) || 'pending',
    approvalSource: (data.approvalSource as ApprovalSource) || 'request',
    branch: String(data.branch ?? ''),
    semester: String(data.semester ?? ''),
    division: String(data.division ?? ''),
    reviewNote: String(data.reviewNote ?? ''),
    reviewedBy: String(data.reviewedBy ?? ''),
    createdAtMs: toMillis(data.createdAt),
    updatedAtMs: toMillis(data.updatedAt),
  };
}

function mapPrivateProfileDoc(
  data: Record<string, unknown>,
  fallbackUid: string,
): PrivateProfileRecord {
  const rawSocial =
    typeof data.socialLinks === 'object' && data.socialLinks !== null
      ? (data.socialLinks as Record<string, unknown>)
      : {};
  const rawTheme = data.theme;

  return {
    uid: String(data.uid ?? fallbackUid),
    googleEmail: String(data.googleEmail ?? ''),
    googleName: String(data.googleName ?? ''),
    displayName: String(data.displayName ?? ''),
    branch: String(data.branch ?? ''),
    semester: String(data.semester ?? ''),
    division: String(data.division ?? ''),
    rollNumber: String(data.rollNumber ?? ''),
    phone: String(data.phone ?? ''),
    socialLinks: {
      linkedin: String(rawSocial.linkedin ?? ''),
      instagram: String(rawSocial.instagram ?? ''),
      facebook: String(rawSocial.facebook ?? ''),
      reddit: String(rawSocial.reddit ?? ''),
    },
    theme: isValidThemePreference(rawTheme) ? rawTheme : 'system',
    createdAtMs: toMillis(data.createdAt),
    updatedAtMs: toMillis(data.updatedAt),
  };
}

function mapOrderDoc(data: Record<string, unknown>): OrderRecord {
  const rawSnap = (data.snapshot ?? {}) as Record<string, unknown>;
  const snapshot: OrderSnapshot = {
    academicYear: String(rawSnap.academicYear ?? '2026-27'),
    departmentName: String(
      rawSnap.departmentName ?? 'Engineering Sciences and Humanities',
    ),
    branchId: String(rawSnap.branchId ?? 'fe-common'),
    semester: String(rawSnap.semester ?? 'Sem 1'),
    slot: (rawSnap.slot as AcademicSlot) || 'physics',
    subjectId: String(rawSnap.subjectId ?? ''),
    subjectCode: String(rawSnap.subjectCode ?? ''),
    subjectName: String(rawSnap.subjectName ?? ''),
    serviceId: String(rawSnap.serviceId ?? data.serviceId ?? ''),
    serviceTitle: String(rawSnap.serviceTitle ?? data.serviceTitle ?? 'Service Order'),
    variantId: String(rawSnap.variantId ?? ''),
    variantLabel: String(rawSnap.variantLabel ?? 'Standard'),
    pricingMode: rawSnap.pricingMode === 'from' ? 'from' : 'fixed',
    pageCount: typeof rawSnap.pageCount === 'number' ? rawSnap.pageCount : null,
    baseServiceCoins: Number(rawSnap.baseServiceCoins ?? data.totalCoins ?? 0),
    deliveryTier: rawSnap.deliveryTier === 'rush' ? 'rush' : 'standard',
    rushMultiplierApplied: Number(rawSnap.rushMultiplierApplied ?? 1),
    serviceCoinsAfterTier: Number(
      rawSnap.serviceCoinsAfterTier ?? data.totalCoins ?? 0,
    ),
    paperOption: (rawSnap.paperOption as PaperOption) || 'not_applicable',
    paperCoins: Number(rawSnap.paperCoins ?? 0),
    paperSpecSummary: String(rawSnap.paperSpecSummary ?? ''),
    totalCoins: Number(rawSnap.totalCoins ?? data.totalCoins ?? 0),
    deliveryPromiseLabel: String(
      rawSnap.deliveryPromiseLabel ?? '24-hour standard delivery',
    ),
    deliveryHours: Number(rawSnap.deliveryHours ?? 24),
    catalogVersion: Number(rawSnap.catalogVersion ?? 1),
  };

  return {
    orderId: String(data.orderId ?? ''),
    quoteId: String(data.quoteId ?? ''),
    idempotencyKey: String(data.idempotencyKey ?? ''),
    userId: String(data.userId ?? ''),
    studentName: String(data.studentName ?? ''),
    studentEmail: String(data.studentEmail ?? ''),
    division: String(data.division ?? ''),
    rollNumber: String(data.rollNumber ?? ''),
    notes: String(data.notes ?? ''),
    snapshot,
    totalCoins: Number(data.totalCoins ?? snapshot.totalCoins),
    debitTxId: String(data.debitTxId ?? ''),
    refunded: Boolean(data.refunded),
    refundTxId: data.refundTxId ? String(data.refundTxId) : null,
    status: (data.status as OrderStatus) || 'requested',
    statusNote: String(data.statusNote ?? ''),
    confirmedAtMs:
      typeof data.confirmedAtMs === 'number' ? data.confirmedAtMs : null,
    paperHandoverAtMs:
      typeof data.paperHandoverAtMs === 'number' ? data.paperHandoverAtMs : null,
    clockStartedAtMs:
      typeof data.clockStartedAtMs === 'number' ? data.clockStartedAtMs : null,
    dueAtMs: typeof data.dueAtMs === 'number' ? data.dueAtMs : null,
    dueAtKolkataLabel: data.dueAtKolkataLabel
      ? String(data.dueAtKolkataLabel)
      : null,
    createdAtMs: toMillis(data.createdAtMs ?? data.createdAt),
    updatedAtMs: toMillis(data.updatedAtMs ?? data.updatedAt),
  };
}

function mapTopupIntentDoc(data: Record<string, unknown>): TopupIntentRecord {
  return {
    topupOrderId: String(data.topupOrderId ?? ''),
    providerOrderId: String(data.providerOrderId ?? ''),
    uid: String(data.uid ?? ''),
    amountPaise: Number(data.amountPaise ?? 0),
    amountInr: Number(data.amountInr ?? Math.round(Number(data.amountPaise ?? 0) / 100)),
    currency: 'INR',
    expectedCoins: Number(data.expectedCoins ?? 0),
    environment: data.environment === 'production' ? 'production' : 'sandbox',
    status: (data.status as TopupIntentStatus) || 'created',
    paymentSessionId: String(data.paymentSessionId ?? ''),
    cfOrderId: data.cfOrderId ? String(data.cfOrderId) : null,
    providerPaymentId: data.providerPaymentId
      ? String(data.providerPaymentId)
      : null,
    bankReference: data.bankReference ? String(data.bankReference) : null,
    paymentMethodGroup: data.paymentMethodGroup
      ? String(data.paymentMethodGroup)
      : null,
    failureReason: data.failureReason ? String(data.failureReason) : null,
    ledgerTxId: data.ledgerTxId ? String(data.ledgerTxId) : null,
    sourceCheckoutDraftId: data.sourceCheckoutDraftId
      ? String(data.sourceCheckoutDraftId)
      : null,
    createdAtMs: toMillis(data.createdAt),
    updatedAtMs: toMillis(data.updatedAt),
    creditedAtMs: data.creditedAt ? toMillis(data.creditedAt) : null,
  };
}

// ==================== CATALOG (EDITABLE FIRESTORE) ====================

export interface LoadedCatalogBundle {
  config: CatalogBatchConfig;
  subjects: CatalogSubject[];
  services: CatalogService[];
  isSeededInFirestore: boolean;
}

export async function fetchCatalogData(
  includeInactive = false,
): Promise<LoadedCatalogBundle> {
  try {
    const configSnap = await getDoc(doc(db, 'catalogConfig', 'active'));
    if (!configSnap.exists()) {
      return {
        config: SEED_CATALOG_CONFIG,
        subjects: SEED_CATALOG_SUBJECTS,
        services: SEED_CATALOG_SERVICES,
        isSeededInFirestore: false,
      };
    }

    const subjectsQuery = includeInactive
      ? query(collection(db, 'catalogSubjects'), limit(50))
      : query(
          collection(db, 'catalogSubjects'),
          where('active', '==', true),
          limit(50),
        );
    const servicesQuery = includeInactive
      ? query(collection(db, 'catalogServices'), limit(50))
      : query(
          collection(db, 'catalogServices'),
          where('available', '==', true),
          limit(50),
        );

    const [subjectsSnap, servicesSnap] = await Promise.all([
      getDocs(subjectsQuery),
      getDocs(servicesQuery),
    ]);

    const rawConfig = configSnap.data();
    const config: CatalogBatchConfig = {
      ...SEED_CATALOG_CONFIG,
      ...(rawConfig as Partial<CatalogBatchConfig>),
      updatedAtMs: toMillis(rawConfig.updatedAt),
    };

    const subjects = subjectsSnap.docs
      .map((d) => ({
        ...(d.data() as CatalogSubject),
        subjectId: d.id,
        updatedAtMs: toMillis(d.data().updatedAt),
      }))
      .sort((a, b) => a.sortOrder - b.sortOrder);

    const services = servicesSnap.docs
      .map((d) => ({
        ...(d.data() as CatalogService),
        serviceId: d.id,
        updatedAtMs: toMillis(d.data().updatedAt),
      }))
      .sort((a, b) => a.sortOrder - b.sortOrder);

    return {
      config,
      subjects: subjects.length > 0 ? subjects : SEED_CATALOG_SUBJECTS,
      services: services.length > 0 ? services : SEED_CATALOG_SERVICES,
      isSeededInFirestore: subjects.length > 0 && services.length > 0,
    };
  } catch (err) {
    console.warn('Catalog read fallback to seed defaults:', err);
    return {
      config: SEED_CATALOG_CONFIG,
      subjects: SEED_CATALOG_SUBJECTS,
      services: SEED_CATALOG_SERVICES,
      isSeededInFirestore: false,
    };
  }
}

export async function seedCatalogAdmin(): Promise<void> {
  const batch = writeBatch(db);
  const now = serverTimestamp();

  const { updatedAtMs: _cMs, ...cleanConfig } = SEED_CATALOG_CONFIG;
  void _cMs;
  batch.set(doc(db, 'catalogConfig', 'active'), {
    ...cleanConfig,
    updatedAt: now,
  });

  for (const subject of SEED_CATALOG_SUBJECTS) {
    const { updatedAtMs: _sMs, ...cleanSubject } = subject;
    void _sMs;
    batch.set(doc(db, 'catalogSubjects', subject.subjectId), {
      ...cleanSubject,
      updatedAt: now,
    });
  }

  for (const service of SEED_CATALOG_SERVICES) {
    const { updatedAtMs: _svMs, ...cleanService } = service;
    void _svMs;
    batch.set(doc(db, 'catalogServices', service.serviceId), {
      ...cleanService,
      updatedAt: now,
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'catalogConfig/active');
  }
}

export async function saveCatalogConfigAdmin(
  config: CatalogBatchConfig,
  auditMeta?: { actorUid: string; actorEmail: string; reason?: string },
): Promise<void> {
  const { updatedAtMs: _ms, ...rest } = config;
  void _ms;
  try {
    await setDoc(doc(db, 'catalogConfig', 'active'), {
      ...rest,
      configId: 'active',
      catalogVersion: (config.catalogVersion || 1) + 1,
      updatedAt: serverTimestamp(),
    });
    if (auditMeta) {
      await recordAdminAuditClient({
        actorUid: auditMeta.actorUid,
        actorEmail: auditMeta.actorEmail,
        action: 'catalog_config_update',
        targetCollection: 'catalogConfig',
        targetId: 'active',
        reason: auditMeta.reason || 'Updated batch, capacity, or scope settings.',
        summary: `Catalog v${(config.catalogVersion || 1) + 1}: std=${config.capacity.standardSlotsRemaining ?? 25}, rush=${config.capacity.rushEnabled ? config.capacity.rushSlotsRemaining : 'OFF'}, maxTopup=₹${config.walletPolicy.maxTopupInr}`,
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, 'catalogConfig/active');
  }
}

export async function saveCatalogServiceAdmin(
  service: CatalogService,
  auditMeta?: { actorUid: string; actorEmail: string; reason?: string },
): Promise<void> {
  const { updatedAtMs: _ms, ...rest } = service;
  void _ms;
  try {
    await setDoc(doc(db, 'catalogServices', service.serviceId), {
      ...rest,
      catalogVersion: (service.catalogVersion || 1) + 1,
      updatedAt: serverTimestamp(),
    });
    if (auditMeta) {
      await recordAdminAuditClient({
        actorUid: auditMeta.actorUid,
        actorEmail: auditMeta.actorEmail,
        action: 'catalog_service_update',
        targetCollection: 'catalogServices',
        targetId: service.serviceId,
        reason: auditMeta.reason || 'Updated service price or availability.',
        summary: `${service.title} (${service.available ? 'Available' : 'Paused'}, base ${service.baseCoins} coins)`,
      });
    }
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `catalogServices/${service.serviceId}`,
    );
  }
}

export async function recordAdminAuditClient(params: {
  actorUid: string;
  actorEmail: string;
  action: string;
  targetCollection: string;
  targetId: string;
  reason: string;
  summary: string;
}): Promise<void> {
  const auditId = generateSafeId('AUD');
  const nowMs = Date.now();
  try {
    await setDoc(doc(db, 'adminAuditLogs', auditId), {
      auditId,
      actorUid: clampString(params.actorUid, FIELD_LIMITS.uidMax),
      actorEmail: clampString(normalizeEmail(params.actorEmail), FIELD_LIMITS.emailMax),
      action: clampString(params.action, 64),
      targetCollection: clampString(params.targetCollection, 48),
      targetId: clampString(params.targetId, 128),
      reason: clampString(params.reason, 300),
      summary: clampString(params.summary, 300),
      createdAtMs: nowMs,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    console.warn('Audit log write skipped:', err);
  }
}

export async function fetchAdminAuditLogsAdmin(): Promise<
  AdminAuditLogRecord[]
> {
  const path = 'adminAuditLogs';
  try {
    const q = query(collection(db, path), limit(60));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data();
        return {
          auditId: String(data.auditId ?? d.id),
          actorUid: String(data.actorUid ?? ''),
          actorEmail: String(data.actorEmail ?? ''),
          action: String(data.action ?? ''),
          targetCollection: String(data.targetCollection ?? ''),
          targetId: String(data.targetId ?? ''),
          reason: String(data.reason ?? ''),
          summary: String(data.summary ?? ''),
          createdAtMs: toMillis(data.createdAtMs ?? data.createdAt),
        };
      })
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveCatalogSubjectAdmin(
  subject: CatalogSubject,
): Promise<void> {
  const { updatedAtMs: _ms, ...rest } = subject;
  void _ms;
  try {
    await setDoc(doc(db, 'catalogSubjects', subject.subjectId), {
      ...rest,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `catalogSubjects/${subject.subjectId}`,
    );
  }
}

// ==================== TRUSTED CLOUD FUNCTIONS (QUOTES, ORDERS, WALLET) ====================

export async function requestOfficialQuote(params: {
  slot: AcademicSlot;
  subjectId: string;
  serviceId: string;
  variantId: string;
  pageCount?: number | null;
  deliveryTier: DeliveryTier;
  paperOption: PaperOption;
}): Promise<OfficialQuoteRecord> {
  const callable = httpsCallable<
    typeof params,
    { quote: OfficialQuoteRecord }
  >(functions, 'generateOfficialQuote');
  const res = await callable(params);
  return res.data.quote;
}

export async function placeSmashCoinsOrder(params: {
  quoteId: string;
  idempotencyKey: string;
  division: string;
  rollNumber: string;
  notes: string;
}): Promise<{ order: OrderRecord; duplicate: boolean }> {
  const callable = httpsCallable<
    typeof params,
    { order: Record<string, unknown>; duplicate: boolean }
  >(functions, 'placeServiceOrder');
  const res = await callable(params);
  return {
    order: mapOrderDoc(res.data.order),
    duplicate: Boolean(res.data.duplicate),
  };
}

export async function transitionOrderStatusRemote(params: {
  orderId: string;
  targetStatus: OrderStatus;
  statusNote?: string;
}): Promise<{
  orderId: string;
  status: OrderStatus;
  refunded: boolean;
  refundAmount: number;
  dueAtKolkataLabel: string | null;
}> {
  const callable = httpsCallable<
    typeof params,
    {
      orderId: string;
      status: OrderStatus;
      refunded: boolean;
      refundAmount: number;
      dueAtKolkataLabel: string | null;
    }
  >(functions, 'transitionOrderStatus');
  const res = await callable(params);
  return res.data;
}

export async function createCashfreeTopup(params: {
  amountInr: number;
  customerPhone: string;
  idempotencyKey: string;
  environment: PaymentEnvironment;
  sourceCheckoutDraftId?: string | null;
}): Promise<{
  topupOrderId: string;
  providerOrderId: string;
  paymentSessionId: string;
  environment: PaymentEnvironment;
  amountPaise: number;
  expectedCoins: number;
  status: TopupIntentStatus;
}> {
  const callable = httpsCallable<
    typeof params,
    {
      topupOrderId: string;
      providerOrderId: string;
      paymentSessionId: string;
      environment: PaymentEnvironment;
      amountPaise: number;
      expectedCoins: number;
      status: TopupIntentStatus;
    }
  >(functions, 'createTopupIntent');
  const res = await callable(params);
  return res.data;
}

export async function recheckCashfreeTopup(topupOrderId: string): Promise<{
  status: TopupIntentStatus;
  creditedCoins: number;
  balanceAfter: number | null;
  ledgerTxId: string | null;
  reason?: string | null;
}> {
  const callable = httpsCallable<
    { topupOrderId: string },
    {
      status: TopupIntentStatus;
      creditedCoins: number;
      balanceAfter: number | null;
      ledgerTxId: string | null;
      reason?: string | null;
    }
  >(functions, 'recheckTopupStatus');
  const res = await callable({ topupOrderId });
  return res.data;
}

/**
 * Emulator-only coin fixture trigger. Cloud Function strictly rejects outside FUNCTIONS_EMULATOR=true.
 */
export async function grantEmulatorCoinFixtureRemote(
  amountCoins: number,
): Promise<{ txId: string; balanceAfter: number }> {
  const callable = httpsCallable<
    { amountCoins: number },
    { ok: boolean; txId: string; balanceAfter: number }
  >(functions, 'grantEmulatorCoinFixture');
  const res = await callable({ amountCoins });
  return { txId: res.data.txId, balanceAfter: res.data.balanceAfter };
}

// ==================== WALLET & TOP-UP READERS ====================

export async function fetchWallet(uid: string): Promise<WalletRecord> {
  const path = `wallets/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'wallets', uid));
    if (!snap.exists()) {
      return {
        uid,
        balanceCoins: 0,
        sandboxBalanceCoins: 0,
        lifetimeTopupCoins: 0,
        lifetimeSpentCoins: 0,
        lifetimeRefundedCoins: 0,
        updatedAtMs: Date.now(),
      };
    }
    const d = snap.data();
    return {
      uid,
      balanceCoins: Number(d.balanceCoins ?? 0),
      sandboxBalanceCoins: Number(d.sandboxBalanceCoins ?? 0),
      lifetimeTopupCoins: Number(d.lifetimeTopupCoins ?? 0),
      lifetimeSpentCoins: Number(d.lifetimeSpentCoins ?? 0),
      lifetimeRefundedCoins: Number(d.lifetimeRefundedCoins ?? 0),
      updatedAtMs: toMillis(d.updatedAt),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export function subscribeWallet(
  uid: string,
  onChange: (wallet: WalletRecord) => void,
): Unsubscribe {
  return onSnapshot(
    doc(db, 'wallets', uid),
    (snap) => {
      if (!snap.exists()) {
        onChange({
          uid,
          balanceCoins: 0,
          sandboxBalanceCoins: 0,
          lifetimeTopupCoins: 0,
          lifetimeSpentCoins: 0,
          lifetimeRefundedCoins: 0,
          updatedAtMs: Date.now(),
        });
        return;
      }
      const d = snap.data();
      onChange({
        uid,
        balanceCoins: Number(d.balanceCoins ?? 0),
        sandboxBalanceCoins: Number(d.sandboxBalanceCoins ?? 0),
        lifetimeTopupCoins: Number(d.lifetimeTopupCoins ?? 0),
        lifetimeSpentCoins: Number(d.lifetimeSpentCoins ?? 0),
        lifetimeRefundedCoins: Number(d.lifetimeRefundedCoins ?? 0),
        updatedAtMs: toMillis(d.updatedAt),
      });
    },
    (err) => {
      console.warn('Wallet listener warning:', err);
    },
  );
}

export async function fetchUserTopupIntents(
  uid: string,
): Promise<TopupIntentRecord[]> {
  const path = 'topupIntents';
  try {
    const q = query(collection(db, path), where('uid', '==', uid), limit(25));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => mapTopupIntentDoc(d.data()))
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchTopupIntentById(
  topupOrderId: string,
): Promise<TopupIntentRecord | null> {
  if (!FIELD_LIMITS.idPattern.test(topupOrderId)) return null;
  const path = `topupIntents/${topupOrderId}`;
  try {
    const snap = await getDoc(doc(db, 'topupIntents', topupOrderId));
    if (!snap.exists()) return null;
    return mapTopupIntentDoc(snap.data());
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function fetchAllTopupIntentsAdmin(): Promise<
  TopupIntentRecord[]
> {
  const path = 'topupIntents';
  try {
    const q = query(collection(db, path), limit(60));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => mapTopupIntentDoc(d.data()))
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

// ==================== ORDERS & LEDGER READERS ====================

export async function fetchUserOrders(uid: string): Promise<OrderRecord[]> {
  const path = 'orders';
  try {
    const q = query(
      collection(db, path),
      where('userId', '==', uid),
      limit(40),
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => mapOrderDoc(d.data()))
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchOrderById(
  orderId: string,
): Promise<OrderRecord | null> {
  if (!FIELD_LIMITS.idPattern.test(orderId)) return null;
  const path = `orders/${orderId}`;
  try {
    const snap = await getDoc(doc(db, 'orders', orderId));
    if (!snap.exists()) return null;
    return mapOrderDoc(snap.data());
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function fetchAllOrdersAdmin(): Promise<OrderRecord[]> {
  const path = 'orders';
  try {
    const q = query(collection(db, path), limit(60));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => mapOrderDoc(d.data()))
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchUserCoinTransactions(
  uid: string,
): Promise<CoinTransactionRecord[]> {
  const path = 'coinTransactions';
  try {
    const q = query(
      collection(db, path),
      where('userId', '==', uid),
      limit(50),
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data();
        return {
          txId: String(data.txId ?? d.id),
          userId: String(data.userId ?? ''),
          orderId: String(data.orderId ?? ''),
          type: (data.type as CoinTxType) || 'topup_credit',
          amount: Number(data.amount ?? 0),
          balanceAfter: Number(data.balanceAfter ?? 0),
          description: String(data.description ?? ''),
          environment:
            data.environment === 'production'
              ? ('production' as PaymentEnvironment)
              : data.environment === 'sandbox'
                ? ('sandbox' as PaymentEnvironment)
                : undefined,
          providerOrderId: data.providerOrderId
            ? String(data.providerOrderId)
            : undefined,
          providerPaymentId: data.providerPaymentId
            ? String(data.providerPaymentId)
            : undefined,
          createdAtMs: toMillis(data.createdAt),
        };
      })
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

// ==================== PHASE 2 AUTH, APPROVALS & PRIVATE PROFILE ====================

export async function checkIsAdminUser(user: User): Promise<boolean> {
  if (isBootstrappedAdminEmail(user.email, user.emailVerified)) {
    return true;
  }
  try {
    const snap = await getDoc(doc(db, 'admins', user.uid));
    return snap.exists();
  } catch {
    return false;
  }
}

export async function checkExactEmailAllowlist(
  email: string,
): Promise<boolean> {
  const normalized = normalizeEmail(email);
  if (!normalized) return false;
  try {
    const snap = await getDoc(doc(db, 'enrollmentAllowlist', normalized));
    return snap.exists() && snap.data()?.active === true;
  } catch {
    return false;
  }
}

export async function syncStudentApproval(
  user: User,
): Promise<StudentApprovalRecord | null> {
  const email = normalizeEmail(user.email);
  const adminFlag = await checkIsAdminUser(user);
  const eligibleGmail = isEligiblePersonalGmail(email, user.emailVerified);

  if (!adminFlag && !eligibleGmail) {
    return null;
  }

  if (SITE_CONFIG.firebase.useCloudFunctions) {
    try {
      const callable = httpsCallable<
        unknown,
        { approval: StudentApprovalRecord | null }
      >(functions, 'syncStudentAccess');
      const res = await callable({});
      return res.data.approval;
    } catch (err) {
      console.warn('Cloud Function syncStudentAccess fallback to Firestore:', err);
    }
  }

  const approvalPath = `studentApprovals/${user.uid}`;
  const approvalRef = doc(db, 'studentApprovals', user.uid);

  try {
    const existingSnap = await getDoc(approvalRef);
    if (existingSnap.exists()) {
      return mapApprovalDoc(existingSnap.data(), user.uid);
    }

    if (adminFlag) {
      const adminPayload = {
        uid: user.uid,
        email,
        role: 'admin' as StudentRole,
        status: 'approved' as StudentApprovalStatus,
        approvalSource: 'bootstrap_admin' as ApprovalSource,
        branch: '',
        semester: '',
        division: '',
        reviewNote: '',
        reviewedBy: 'system',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(approvalRef, adminPayload);
      return mapApprovalDoc(adminPayload, user.uid);
    }

    const onAllowlist = await checkExactEmailAllowlist(email);
    if (onAllowlist) {
      const allowlistPayload = {
        uid: user.uid,
        email,
        role: 'student' as StudentRole,
        status: 'approved' as StudentApprovalStatus,
        approvalSource: 'allowlist' as ApprovalSource,
        branch: '',
        semester: '',
        division: '',
        reviewNote: 'Approved via TCET enrollment allowlist.',
        reviewedBy: 'allowlist',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(approvalRef, allowlistPayload);
      return mapApprovalDoc(allowlistPayload, user.uid);
    }

    return null;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, approvalPath);
  }
}

export function subscribeStudentApproval(
  uid: string,
  onChange: (record: StudentApprovalRecord | null) => void,
  onError?: (err: unknown) => void,
): Unsubscribe {
  const path = `studentApprovals/${uid}`;
  return onSnapshot(
    doc(db, 'studentApprovals', uid),
    (snap) => {
      if (!snap.exists()) {
        onChange(null);
        return;
      }
      onChange(mapApprovalDoc(snap.data(), uid));
    },
    (error) => {
      if (onError) {
        onError(error);
      } else {
        handleFirestoreError(error, OperationType.GET, path);
      }
    },
  );
}

export async function ensureUserProfile(
  user: User,
  approvalStatus: StudentApprovalStatus,
): Promise<UserProfile> {
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);

  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return snap.data() as UserProfile;
    }

    const email = clampString(normalizeEmail(user.email), FIELD_LIMITS.emailMax);
    const initialProfile: UserProfile = {
      uid: user.uid,
      email,
      displayName: clampString(
        user.displayName || email.split('@')[0] || 'TCET Student',
        FIELD_LIMITS.displayNameMax,
      ),
      photoURL: clampString(user.photoURL || '', FIELD_LIMITS.photoUrlMax),
      branch: '',
      division: '',
      rollNumber: '',
      phone: '',
      smashCoins: 0,
      accessStatus: approvalStatus,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    await setDoc(ref, initialProfile);
    return initialProfile;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function ensurePrivateProfile(
  user: User,
  fallbackTheme: ThemePreference,
): Promise<PrivateProfileRecord> {
  const path = `users/${user.uid}/private/profile`;
  const ref = doc(db, 'users', user.uid, 'private', 'profile');

  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return mapPrivateProfileDoc(snap.data(), user.uid);
    }

    const googleEmail = clampString(
      normalizeEmail(user.email),
      FIELD_LIMITS.emailMax,
    );
    const rawGoogleName = clampString(
      user.displayName || googleEmail.split('@')[0] || 'TCET Student',
      FIELD_LIMITS.displayNameMax,
    );
    const googleName =
      rawGoogleName.length >= 2 ? rawGoogleName : 'TCET Student';

    const payload = {
      uid: user.uid,
      googleEmail,
      googleName,
      displayName: googleName,
      branch: '',
      semester: '',
      division: '',
      rollNumber: '',
      phone: '',
      socialLinks: {
        linkedin: '',
        instagram: '',
        facebook: '',
        reddit: '',
      },
      theme: isValidThemePreference(fallbackTheme) ? fallbackTheme : 'system',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    await setDoc(ref, payload);
    return mapPrivateProfileDoc(payload, user.uid);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function savePrivateProfileAndTheme(
  uid: string,
  input: {
    displayName: string;
    branch: string;
    semester: string;
    division: string;
    rollNumber: string;
    phone: string;
    socialLinks: SocialLinks;
    theme: ThemePreference;
  },
): Promise<void> {
  const nameCheck = validateDisplayName(input.displayName);
  if (!nameCheck.valid) {
    throw new Error(nameCheck.error || 'Invalid display name.');
  }

  const socialCheck = validateAllSocialLinks(input.socialLinks);
  if (!socialCheck.valid) {
    const firstErr = Object.values(socialCheck.errors)[0];
    throw new Error(firstErr || 'One or more social links are invalid.');
  }

  if (!isValidThemePreference(input.theme)) {
    throw new Error('Invalid theme selection.');
  }

  if (SITE_CONFIG.firebase.useCloudFunctions) {
    try {
      const callable = httpsCallable(functions, 'updateStudentPrivateProfile');
      await callable({
        displayName: nameCheck.normalized,
        branch: clampString(input.branch, FIELD_LIMITS.branchMax),
        semester: clampString(input.semester, FIELD_LIMITS.semesterMax),
        division: clampString(input.division, FIELD_LIMITS.divisionMax),
        rollNumber: clampString(input.rollNumber, FIELD_LIMITS.rollNumberMax),
        phone: clampString(input.phone, FIELD_LIMITS.phoneMax),
        socialLinks: socialCheck.normalized,
        theme: input.theme,
      });
      return;
    } catch (err) {
      console.warn('Cloud Function updateStudentPrivateProfile fallback:', err);
    }
  }

  const privatePath = `users/${uid}/private/profile`;
  const batch = writeBatch(db);
  batch.update(doc(db, 'users', uid, 'private', 'profile'), {
    displayName: nameCheck.normalized,
    branch: clampString(input.branch, FIELD_LIMITS.branchMax),
    semester: clampString(input.semester, FIELD_LIMITS.semesterMax),
    division: clampString(input.division, FIELD_LIMITS.divisionMax),
    rollNumber: clampString(input.rollNumber, FIELD_LIMITS.rollNumberMax),
    phone: clampString(input.phone, FIELD_LIMITS.phoneMax),
    socialLinks: socialCheck.normalized,
    theme: input.theme,
    updatedAt: serverTimestamp(),
  });

  batch.update(doc(db, 'users', uid), {
    displayName: nameCheck.normalized,
    branch: clampString(input.branch, FIELD_LIMITS.branchMax),
    division: clampString(input.division, FIELD_LIMITS.divisionMax),
    rollNumber: clampString(input.rollNumber, FIELD_LIMITS.rollNumberMax),
    phone: clampString(input.phone, FIELD_LIMITS.phoneMax),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, privatePath);
  }
}

export async function submitAccessRequest(params: {
  user: User;
  fullName: string;
  branch: string;
  semester: string;
  division: string;
  admissionRef: string;
  reason: string;
}): Promise<AccessRequestRecord> {
  if (!isEligiblePersonalGmail(params.user.email, params.user.emailVerified)) {
    throw new Error(
      'Only verified personal @gmail.com accounts can request student access.',
    );
  }

  if (SITE_CONFIG.firebase.useCloudFunctions) {
    try {
      const callable = httpsCallable<
        unknown,
        { request: AccessRequestRecord }
      >(functions, 'submitEnrollmentRequest');
      const res = await callable({
        fullName: clampString(params.fullName, FIELD_LIMITS.displayNameMax),
        branch: clampString(params.branch, FIELD_LIMITS.branchMax),
        semester: clampString(params.semester, FIELD_LIMITS.semesterMax),
        division: clampString(params.division, FIELD_LIMITS.divisionMax),
        admissionRef: clampString(
          params.admissionRef,
          FIELD_LIMITS.admissionRefMax,
        ),
        reason: clampString(params.reason, FIELD_LIMITS.reasonMax),
      });
      return res.data.request;
    } catch (err) {
      console.warn('Cloud Function submitEnrollmentRequest fallback:', err);
    }
  }

  const requestId = generateSafeId('REQ');
  const email = clampString(
    normalizeEmail(params.user.email),
    FIELD_LIMITS.emailMax,
  );
  const branch = clampString(params.branch, FIELD_LIMITS.branchMax);
  const semester = clampString(params.semester, FIELD_LIMITS.semesterMax);
  const division = clampString(params.division, FIELD_LIMITS.divisionMax);

  const requestPayload = {
    requestId,
    userId: params.user.uid,
    fullName: clampString(params.fullName, FIELD_LIMITS.displayNameMax),
    email,
    branch,
    semester,
    division,
    admissionRef: clampString(params.admissionRef, FIELD_LIMITS.admissionRefMax),
    reason: clampString(params.reason, FIELD_LIMITS.reasonMax),
    status: 'pending' as AccessRequestStatus,
    reviewNote: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const approvalRef = doc(db, 'studentApprovals', params.user.uid);
  const existingApproval = await getDoc(approvalRef);

  const batch = writeBatch(db);
  batch.set(doc(db, 'accessRequests', requestId), requestPayload);

  if (!existingApproval.exists()) {
    batch.set(approvalRef, {
      uid: params.user.uid,
      email,
      role: 'student' as StudentRole,
      status: 'pending' as StudentApprovalStatus,
      approvalSource: 'request' as ApprovalSource,
      branch,
      semester,
      division,
      reviewNote: '',
      reviewedBy: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } else if (existingApproval.data()?.status === 'rejected') {
    batch.update(approvalRef, {
      status: 'pending' as StudentApprovalStatus,
      branch,
      semester,
      division,
      reviewNote: '',
      updatedAt: serverTimestamp(),
    });
  }

  const path = `accessRequests/${requestId}`;
  try {
    await batch.commit();
    const now = Date.now();
    return {
      ...requestPayload,
      createdAtMs: now,
      updatedAtMs: now,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

function mapAccessRequestDoc(data: Record<string, unknown>): AccessRequestRecord {
  return {
    requestId: String(data.requestId ?? ''),
    userId: String(data.userId ?? ''),
    fullName: String(data.fullName ?? ''),
    email: String(data.email ?? ''),
    branch: String(data.branch ?? ''),
    semester: String(data.semester ?? 'Sem 1'),
    division: String(data.division ?? ''),
    admissionRef: String(data.admissionRef ?? ''),
    reason: String(data.reason ?? ''),
    status: (data.status as AccessRequestStatus) || 'pending',
    reviewNote: String(data.reviewNote ?? ''),
    createdAtMs: toMillis(data.createdAt),
    updatedAtMs: toMillis(data.updatedAt),
  };
}

export async function fetchUserAccessRequests(
  uid: string,
): Promise<AccessRequestRecord[]> {
  const path = 'accessRequests';
  try {
    const q = query(
      collection(db, path),
      where('userId', '==', uid),
      limit(10),
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => mapAccessRequestDoc(d.data()))
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchAllAccessRequestsAdmin(): Promise<
  AccessRequestRecord[]
> {
  const path = 'accessRequests';
  try {
    const q = query(collection(db, path), limit(50));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => mapAccessRequestDoc(d.data()))
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchAllStudentApprovalsAdmin(): Promise<
  StudentApprovalRecord[]
> {
  const path = 'studentApprovals';
  try {
    const q = query(collection(db, path), limit(100));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => mapApprovalDoc(d.data(), d.id))
      .sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function reviewAccessRequestAdmin(params: {
  requestId?: string;
  targetUserId: string;
  decision: 'approved' | 'rejected' | 'suspended';
  reviewNote: string;
  reviewerEmail: string;
}): Promise<void> {
  const safeNote = clampString(params.reviewNote, FIELD_LIMITS.reviewNoteMax);

  if (SITE_CONFIG.firebase.useCloudFunctions) {
    try {
      const callable = httpsCallable(functions, 'adminReviewStudentAccess');
      await callable({
        requestId: params.requestId || null,
        targetUid: params.targetUserId,
        status: params.decision,
        reviewNote: safeNote,
      });
      return;
    } catch (err) {
      console.warn('Cloud Function adminReviewStudentAccess fallback:', err);
    }
  }

  const batch = writeBatch(db);
  if (params.requestId && params.decision !== 'suspended') {
    batch.update(doc(db, 'accessRequests', params.requestId), {
      status: params.decision,
      reviewNote: safeNote,
      updatedAt: serverTimestamp(),
    });
  }

  const approvalRef = doc(db, 'studentApprovals', params.targetUserId);
  const approvalSnap = await getDoc(approvalRef);
  if (approvalSnap.exists()) {
    batch.update(approvalRef, {
      status: params.decision,
      approvalSource: 'admin_review' as ApprovalSource,
      reviewNote: safeNote,
      reviewedBy: clampString(params.reviewerEmail, FIELD_LIMITS.emailMax),
      updatedAt: serverTimestamp(),
    });
  } else {
    const reqSnap = params.requestId
      ? await getDoc(doc(db, 'accessRequests', params.requestId))
      : null;
    const reqData = reqSnap?.exists() ? reqSnap.data() : {};
    batch.set(approvalRef, {
      uid: params.targetUserId,
      email:
        clampString(String(reqData.email ?? ''), FIELD_LIMITS.emailMax) ||
        'unknown@gmail.com',
      role: 'student' as StudentRole,
      status: params.decision,
      approvalSource: 'admin_review' as ApprovalSource,
      branch: clampString(String(reqData.branch ?? ''), FIELD_LIMITS.branchMax),
      semester: clampString(
        String(reqData.semester ?? ''),
        FIELD_LIMITS.semesterMax,
      ),
      division: clampString(
        String(reqData.division ?? ''),
        FIELD_LIMITS.divisionMax,
      ),
      reviewNote: safeNote,
      reviewedBy: clampString(params.reviewerEmail, FIELD_LIMITS.emailMax),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  const userSnap = await getDoc(doc(db, 'users', params.targetUserId));
  if (userSnap.exists()) {
    batch.update(doc(db, 'users', params.targetUserId), {
      accessStatus: params.decision,
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `studentApprovals/${params.targetUserId}`,
    );
  }
}

export async function fetchAllowlistAdmin(): Promise<
  EnrollmentAllowlistRecord[]
> {
  const path = 'enrollmentAllowlist';
  try {
    const q = query(collection(db, path), limit(100));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data();
        return {
          email: String(data.email ?? d.id),
          note: String(data.note ?? ''),
          addedBy: String(data.addedBy ?? ''),
          active: Boolean(data.active),
          createdAtMs: toMillis(data.createdAt),
        };
      })
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function addAllowlistEmailAdmin(
  rawEmail: string,
  note: string,
  adminEmail: string,
): Promise<void> {
  const email = normalizeEmail(rawEmail);
  if (!isEligiblePersonalGmail(email, true)) {
    throw new Error('Allowlist entries must be valid @gmail.com addresses.');
  }

  if (SITE_CONFIG.firebase.useCloudFunctions) {
    try {
      const callable = httpsCallable(functions, 'adminManageAllowlist');
      await callable({ action: 'add', email, note });
      return;
    } catch (err) {
      console.warn('Cloud Function adminManageAllowlist fallback:', err);
    }
  }

  const path = `enrollmentAllowlist/${email}`;
  try {
    await setDoc(doc(db, 'enrollmentAllowlist', email), {
      email,
      note: clampString(note, 160),
      addedBy: clampString(adminEmail, FIELD_LIMITS.emailMax),
      active: true,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function removeAllowlistEmailAdmin(email: string): Promise<void> {
  const normalized = normalizeEmail(email);

  if (SITE_CONFIG.firebase.useCloudFunctions) {
    try {
      const callable = httpsCallable(functions, 'adminManageAllowlist');
      await callable({ action: 'remove', email: normalized });
      return;
    } catch (err) {
      console.warn('Cloud Function adminManageAllowlist fallback:', err);
    }
  }

  const path = `enrollmentAllowlist/${normalized}`;
  try {
    await deleteDoc(doc(db, 'enrollmentAllowlist', normalized));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
