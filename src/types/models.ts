export type ServiceCategory = 'journal' | 'tutorial' | 'drawing' | 'printing' | 'support';

export type AcademicSlot = 'physics' | 'chemistry';

export type DeliveryTier = 'standard' | 'rush';

export type PaperOption =
  | 'student_supplied'
  | 'platform_supplied'
  | 'not_applicable';

export type PricingMode = 'fixed' | 'from';

/**
 * 8-state server-enforced order lifecycle.
 */
export type OrderStatus =
  | 'requested'
  | 'confirmed'
  | 'awaiting_paper'
  | 'in_progress'
  | 'ready'
  | 'collected'
  | 'rejected'
  | 'cancelled';

export type CoinTxType =
  | 'topup_credit'
  | 'purchase_debit'
  | 'order_refund'
  | 'emulator_fixture';

export type PaymentEnvironment = 'sandbox' | 'production';

export type TopupIntentStatus =
  | 'created'
  | 'payment_opened'
  | 'pending_verification'
  | 'credited'
  | 'failed'
  | 'cancelled';

export type StudentRole = 'student' | 'admin';

export type StudentApprovalStatus =
  | 'pending'
  | 'approved'
  | 'rejected'
  | 'suspended';

export type ApprovalSource =
  | 'allowlist'
  | 'admin_review'
  | 'bootstrap_admin'
  | 'request';

export type AccessRequestStatus = 'pending' | 'approved' | 'rejected';

export type ThemePreference = 'light' | 'dark' | 'midnight' | 'system';
export type ResolvedTheme = 'light' | 'dark' | 'midnight';

export type SocialPlatform = 'linkedin' | 'instagram' | 'facebook' | 'reddit';

export interface SocialLinks {
  linkedin: string;
  instagram: string;
  facebook: string;
  reddit: string;
}

export interface BranchOption {
  id: string;
  name: string;
  departmentId: string;
  enabled: boolean;
  comingSoon: boolean;
}

export interface DeliveryCapacityConfig {
  standardHours: number;
  standardEnabled?: boolean;
  standardSlotsRemaining?: number;
  maxStandardPerDay?: number;
  rushMinHours: number;
  rushMaxHours: number;
  rushMultiplier: number;
  rushEnabled: boolean;
  rushSlotsRemaining: number;
  maxRushPerDay: number;
}

export interface ScopeLimitsConfig {
  maxActiveOrdersPerStudent: number;
  maxPagesPerOrder: number;
  pilotInviteOnly: boolean;
}

export interface WalletPolicyConfig {
  inrPerCoin: number;
  minTopupInr: number;
  maxTopupInr: number;
  presetsInr: number[];
  livePaymentsEnabled: boolean;
  defaultEnvironment: PaymentEnvironment;
}

export interface CatalogBatchConfig {
  configId: string;
  academicYear: string;
  departmentId: string;
  departmentName: string;
  programLevel: string;
  slotSemesterMapping: Record<AcademicSlot, 'Sem 1' | 'Sem 2'>;
  branches: BranchOption[];
  capacity: DeliveryCapacityConfig;
  scopeLimits?: ScopeLimitsConfig;
  walletPolicy: WalletPolicyConfig;
  catalogVersion: number;
  updatedAtMs: number;
}

export interface CatalogSubject {
  subjectId: string;
  code: string;
  fullName: string;
  shortLabel: string;
  academicYear: string;
  departmentId: string;
  branchIds: string[];
  slots: AcademicSlot[];
  active: boolean;
  sortOrder: number;
  updatedAtMs?: number;
}

export interface CatalogServiceVariant {
  variantId: string;
  label: string;
  priceCoins: number;
  summary: string;
  reviewRounds: number;
  deliverables: string[];
  printingPricedSeparately?: boolean;
  includedUnitsLabel?: string;
}

export interface PaperAddonSpec {
  supported: boolean;
  platformPaperCoins: number;
  includedQuantityLabel: string;
  paperSizeLabel: string;
}

export interface CatalogService {
  serviceId: string;
  title: string;
  category: ServiceCategory;
  academicYear: string;
  departmentId: string;
  branchIds: string[];
  applicableSubjectIds: string[];
  pricingMode: PricingMode;
  baseCoins: number;
  summary: string;
  includes: string[];
  includedTopics?: string[];
  reviewScope?: string;
  variants: CatalogServiceVariant[];
  pagePricing?: {
    enabled: boolean;
    includedPages: number;
    extraCoinsPerPage: number;
    minPages: number;
    maxPages: number;
    defaultPages: number;
  };
  paperSpec: PaperAddonSpec;
  available: boolean;
  sortOrder: number;
  catalogVersion: number;
  updatedAtMs?: number;
}

export interface OfficialQuoteRecord {
  quoteId: string;
  uid: string;
  academicYear: string;
  departmentId: string;
  branchId: string;
  semester: 'Sem 1' | 'Sem 2';
  slot: AcademicSlot;
  subjectId: string;
  subjectCode: string;
  subjectName: string;
  serviceId: string;
  serviceTitle: string;
  variantId: string;
  variantLabel: string;
  pricingMode: PricingMode;
  pageCount: number | null;
  baseServiceCoins: number;
  deliveryTier: DeliveryTier;
  rushMultiplierApplied: number;
  serviceCoinsAfterTier: number;
  paperOption: PaperOption;
  paperCoins: number;
  paperSpecSummary: string;
  totalCoins: number;
  deliveryPromiseLabel: string;
  deliveryHours: number;
  clockRuleSummary: string;
  catalogVersion: number;
  status: 'issued' | 'consumed' | 'expired';
  orderId: string | null;
  createdAtMs: number;
  expiresAtMs: number;
}

export interface OrderSnapshot {
  academicYear: string;
  departmentName: string;
  branchId: string;
  semester: string;
  slot: AcademicSlot;
  subjectId: string;
  subjectCode: string;
  subjectName: string;
  serviceId: string;
  serviceTitle: string;
  variantId: string;
  variantLabel: string;
  pricingMode: PricingMode;
  pageCount: number | null;
  baseServiceCoins: number;
  deliveryTier: DeliveryTier;
  rushMultiplierApplied: number;
  serviceCoinsAfterTier: number;
  paperOption: PaperOption;
  paperCoins: number;
  paperSpecSummary: string;
  totalCoins: number;
  deliveryPromiseLabel: string;
  deliveryHours: number;
  catalogVersion: number;
}

export interface OrderRecord {
  orderId: string;
  quoteId: string;
  idempotencyKey: string;
  userId: string;
  studentName: string;
  studentEmail: string;
  division: string;
  rollNumber: string;
  notes: string;
  snapshot: OrderSnapshot;
  totalCoins: number;
  debitTxId: string;
  refunded: boolean;
  refundTxId: string | null;
  status: OrderStatus;
  statusNote: string;
  confirmedAtMs: number | null;
  paperHandoverAtMs: number | null;
  clockStartedAtMs: number | null;
  dueAtMs: number | null;
  dueAtKolkataLabel: string | null;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface WalletRecord {
  uid: string;
  balanceCoins: number;
  sandboxBalanceCoins: number;
  lifetimeTopupCoins: number;
  lifetimeSpentCoins: number;
  lifetimeRefundedCoins: number;
  updatedAtMs: number;
}

export interface TopupIntentRecord {
  topupOrderId: string;
  providerOrderId: string;
  uid: string;
  amountPaise: number;
  amountInr: number;
  currency: 'INR';
  expectedCoins: number;
  environment: PaymentEnvironment;
  status: TopupIntentStatus;
  paymentSessionId: string;
  cfOrderId: string | null;
  providerPaymentId: string | null;
  bankReference: string | null;
  paymentMethodGroup: string | null;
  failureReason: string | null;
  ledgerTxId: string | null;
  sourceCheckoutDraftId: string | null;
  createdAtMs: number;
  updatedAtMs: number;
  creditedAtMs: number | null;
}

export interface CoinTransactionRecord {
  txId: string;
  userId: string;
  orderId: string;
  type: CoinTxType;
  amount: number;
  balanceAfter: number;
  description: string;
  environment?: PaymentEnvironment;
  providerOrderId?: string;
  providerPaymentId?: string;
  createdAtMs: number;
}

export interface CheckoutDraft {
  draftId: string;
  slot: AcademicSlot;
  subjectId: string;
  serviceId: string;
  variantId: string;
  pageCount: number;
  paperOption: PaperOption;
  deliveryTier: DeliveryTier;
  division: string;
  rollNumber: string;
  notes: string;
  quote: OfficialQuoteRecord | null;
  idempotencyKey: string;
  updatedAtMs: number;
}

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  photoURL: string;
  branch: string;
  division: string;
  rollNumber: string;
  phone: string;
  smashCoins: number;
  accessStatus: StudentApprovalStatus;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PrivateProfileRecord {
  uid: string;
  googleEmail: string;
  googleName: string;
  displayName: string;
  branch: string;
  semester: string;
  division: string;
  rollNumber: string;
  phone: string;
  socialLinks: SocialLinks;
  theme: ThemePreference;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface StudentApprovalRecord {
  uid: string;
  email: string;
  role: StudentRole;
  status: StudentApprovalStatus;
  approvalSource: ApprovalSource;
  branch: string;
  semester: string;
  division: string;
  reviewNote: string;
  reviewedBy: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface EnrollmentAllowlistRecord {
  email: string;
  note: string;
  addedBy: string;
  active: boolean;
  createdAtMs: number;
}

export interface AccessRequestRecord {
  requestId: string;
  userId: string;
  fullName: string;
  email: string;
  branch: string;
  semester: string;
  division: string;
  admissionRef: string;
  reason: string;
  status: AccessRequestStatus;
  reviewNote: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface AdminAuditLogRecord {
  auditId: string;
  actorUid: string;
  actorEmail: string;
  action: string;
  targetCollection: string;
  targetId: string;
  reason: string;
  summary: string;
  createdAtMs: number;
}

export const FIELD_LIMITS = {
  idPattern: /^[a-zA-Z0-9_-]+$/,
  uidMax: 128,
  idMax: 64,
  emailMax: 254,
  displayNameMax: 100,
  photoUrlMax: 500,
  branchMax: 40,
  semesterMax: 16,
  divisionMax: 16,
  rollNumberMax: 24,
  phoneMax: 20,
  socialUrlMax: 200,
  serviceTitleMax: 120,
  pickupSlotMax: 64,
  notesMax: 400,
  descriptionMax: 200,
  admissionRefMax: 40,
  reasonMax: 400,
  reviewNoteMax: 300,
  minQty: 1,
  maxQty: 50,
} as const;

export const FE_BRANCHES = [
  'Computer Engineering',
  'Information Technology',
  'AI & Data Science',
  'AI & Machine Learning',
  'ECS / EXTC',
  'Mechanical & Mechatronics',
  'Civil Engineering',
  'Other FE Branch',
] as const;

export const FE_SEMESTERS = ['Sem 1', 'Sem 2'] as const;
