import type {
  AcademicSlot,
  CatalogBatchConfig,
  CatalogService,
  CatalogSubject,
  CheckoutDraft,
  DeliveryTier,
  OrderStatus,
  PaperOption,
} from '../types/models';

export const KOLKATA_TIMEZONE = 'Asia/Kolkata';
export const RUSH_MULTIPLIER = 1.75;
export const STANDARD_DELIVERY_HOURS = 24;
export const RUSH_MIN_HOURS = 10;
export const RUSH_MAX_HOURS = 12;
export const QUOTE_TTL_MS = 30 * 60 * 1000; // 30 minutes
export const CHECKOUT_DRAFT_STORAGE_KEY = 'tcet_desk_checkout_draft_v1';

/**
 * Valid transitions across the 8-state order lifecycle.
 * Terminal states: collected, rejected, cancelled.
 */
export const VALID_ORDER_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  requested: ['confirmed', 'awaiting_paper', 'rejected', 'cancelled'],
  confirmed: ['in_progress', 'awaiting_paper', 'rejected', 'cancelled'],
  awaiting_paper: ['in_progress', 'rejected', 'cancelled'],
  in_progress: ['ready', 'cancelled'],
  ready: ['collected'],
  collected: [],
  rejected: [],
  cancelled: [],
};

export const TERMINAL_ORDER_STATES: readonly OrderStatus[] = [
  'collected',
  'rejected',
  'cancelled',
];

export const REFUNDABLE_TARGET_STATES: readonly OrderStatus[] = [
  'rejected',
  'cancelled',
];

export function isValidOrderTransition(
  from: OrderStatus,
  to: OrderStatus,
): boolean {
  return VALID_ORDER_TRANSITIONS[from].includes(to);
}

/**
 * Formats an epoch timestamp strictly in Asia/Kolkata (IST) with date and 12-hour time.
 */
export function formatKolkataDateTime(epochMs: number): string {
  const formatted = new Intl.DateTimeFormat('en-IN', {
    timeZone: KOLKATA_TIMEZONE,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(new Date(epochMs));
  return `${formatted} IST`;
}

export interface QuoteMathInput {
  service: CatalogService;
  subject: CatalogSubject;
  config: CatalogBatchConfig;
  slot: AcademicSlot;
  variantId: string;
  pageCount?: number | null;
  deliveryTier: DeliveryTier;
  paperOption: PaperOption;
}

export interface QuoteMathResult {
  semester: 'Sem 1' | 'Sem 2';
  variantId: string;
  variantLabel: string;
  pageCount: number | null;
  baseServiceCoins: number;
  rushMultiplierApplied: number;
  serviceCoinsAfterTier: number;
  paperOption: PaperOption;
  paperCoins: number;
  paperSpecSummary: string;
  totalCoins: number;
  deliveryHours: number;
  deliveryPromiseLabel: string;
  clockRuleSummary: string;
}

/**
 * Deterministic quote pricing engine.
 * - Rush applies 1.75x to the service price with whole-coin rounding BEFORE adding paper.
 *   Example: 400 x 1.75 + 50 = 750 Smash Coins.
 * - Digital or platform-paper clock starts at confirmation.
 * - Student-supplied paper clock starts only after BOTH confirmation AND recorded desk handover.
 */
export function calculateQuoteMath(input: QuoteMathInput): QuoteMathResult {
  const { service, subject, config, slot, deliveryTier } = input;

  if (!service.available) {
    throw new Error(`Service "${service.title}" is currently unavailable.`);
  }
  if (!subject.active || !subject.slots.includes(slot)) {
    throw new Error(
      `Subject "${subject.fullName}" is not offered in the ${slot} slot.`,
    );
  }
  if (!service.applicableSubjectIds.includes(subject.subjectId)) {
    throw new Error(
      `"${service.title}" does not apply to ${subject.fullName}.`,
    );
  }

  const variant =
    service.variants.find((v) => v.variantId === input.variantId) ??
    service.variants[0];
  if (!variant) {
    throw new Error('Selected service variant is unavailable.');
  }

  let baseServiceCoins = Math.round(variant.priceCoins);
  let resolvedPageCount: number | null = null;

  if (service.pagePricing?.enabled) {
    const requestedPages = Math.floor(
      input.pageCount ?? service.pagePricing.defaultPages,
    );
    const effectiveMaxPages = Math.min(
      service.pagePricing.maxPages,
      config.scopeLimits?.maxPagesPerOrder ?? service.pagePricing.maxPages,
    );
    if (
      !Number.isFinite(requestedPages) ||
      requestedPages < service.pagePricing.minPages ||
      requestedPages > effectiveMaxPages
    ) {
      throw new Error(
        `Page count must be between ${service.pagePricing.minPages} and ${effectiveMaxPages} pages.`,
      );
    }
    resolvedPageCount = requestedPages;
    const extraPages = Math.max(
      0,
      requestedPages - service.pagePricing.includedPages,
    );
    baseServiceCoins = Math.round(
      variant.priceCoins + extraPages * service.pagePricing.extraCoinsPerPage,
    );
  }

  // Delivery tier & capacity check (standard + rush)
  const rushMultiplier =
    config.capacity.rushMultiplier > 0
      ? config.capacity.rushMultiplier
      : RUSH_MULTIPLIER;

  let rushMultiplierApplied = 1;
  let serviceCoinsAfterTier = baseServiceCoins;
  let deliveryHours = config.capacity.standardHours || STANDARD_DELIVERY_HOURS;
  let deliveryPromiseLabel = `${deliveryHours}-hour standard delivery`;

  if (deliveryTier === 'rush') {
    if (
      !config.capacity.rushEnabled ||
      config.capacity.rushSlotsRemaining <= 0
    ) {
      throw new Error(
        'Rush delivery capacity is currently full. Please select 24-hour standard delivery.',
      );
    }
    rushMultiplierApplied = rushMultiplier;
    // CRITICAL: Whole-coin rounding applied BEFORE adding paper
    serviceCoinsAfterTier = Math.round(baseServiceCoins * rushMultiplier);
    deliveryHours = config.capacity.rushMaxHours || RUSH_MAX_HOURS;
    deliveryPromiseLabel = `${config.capacity.rushMinHours || RUSH_MIN_HOURS}–${deliveryHours}-hour rush delivery`;
  } else if (
    config.capacity.standardEnabled === false ||
    (typeof config.capacity.standardSlotsRemaining === 'number' &&
      config.capacity.standardSlotsRemaining <= 0)
  ) {
    throw new Error(
      'Standard delivery slots are currently full for today. Check back shortly.',
    );
  }

  // Paper option & pricing
  let resolvedPaperOption: PaperOption = input.paperOption;
  let paperCoins = 0;
  let paperSpecSummary = 'Digital delivery (no paper required)';

  if (!service.paperSpec.supported) {
    resolvedPaperOption = 'not_applicable';
    paperCoins = 0;
    paperSpecSummary = `${service.paperSpec.includedQuantityLabel} · ${service.paperSpec.paperSizeLabel}`;
  } else if (input.paperOption === 'platform_supplied') {
    resolvedPaperOption = 'platform_supplied';
    paperCoins = Math.round(service.paperSpec.platformPaperCoins);
    paperSpecSummary = `Platform-supplied · ${service.paperSpec.includedQuantityLabel} (${service.paperSpec.paperSizeLabel})`;
  } else {
    resolvedPaperOption = 'student_supplied';
    paperCoins = 0;
    paperSpecSummary = `Student-supplied paper (${service.paperSpec.paperSizeLabel})`;
  }

  const totalCoins = serviceCoinsAfterTier + paperCoins;
  const semester = config.slotSemesterMapping[slot];

  const clockRuleSummary =
    resolvedPaperOption === 'student_supplied'
      ? 'Delivery clock starts only after BOTH order confirmation and recorded paper handover at Gate 2 desk (Asia/Kolkata).'
      : 'Delivery clock starts immediately upon order confirmation (Asia/Kolkata).';

  return {
    semester,
    variantId: variant.variantId,
    variantLabel: variant.label,
    pageCount: resolvedPageCount,
    baseServiceCoins,
    rushMultiplierApplied,
    serviceCoinsAfterTier,
    paperOption: resolvedPaperOption,
    paperCoins,
    paperSpecSummary,
    totalCoins,
    deliveryHours,
    deliveryPromiseLabel,
    clockRuleSummary,
  };
}

/**
 * Computes delivery clock start and due timestamp (Asia/Kolkata) when an order transitions.
 */
export function computeDeliveryClock(params: {
  paperOption: PaperOption;
  deliveryHours: number;
  confirmedAtMs: number | null;
  paperHandoverAtMs: number | null;
}): {
  clockStartedAtMs: number | null;
  dueAtMs: number | null;
  dueAtKolkataLabel: string | null;
} {
  const { paperOption, deliveryHours, confirmedAtMs, paperHandoverAtMs } =
    params;

  if (!confirmedAtMs) {
    return { clockStartedAtMs: null, dueAtMs: null, dueAtKolkataLabel: null };
  }

  if (paperOption === 'student_supplied') {
    if (!paperHandoverAtMs) {
      return { clockStartedAtMs: null, dueAtMs: null, dueAtKolkataLabel: null };
    }
    const startMs = Math.max(confirmedAtMs, paperHandoverAtMs);
    const dueMs = startMs + deliveryHours * 3_600_000;
    return {
      clockStartedAtMs: startMs,
      dueAtMs: dueMs,
      dueAtKolkataLabel: formatKolkataDateTime(dueMs),
    };
  }

  // Digital or platform-supplied paper starts at confirmation
  const dueMs = confirmedAtMs + deliveryHours * 3_600_000;
  return {
    clockStartedAtMs: confirmedAtMs,
    dueAtMs: dueMs,
    dueAtKolkataLabel: formatKolkataDateTime(dueMs),
  };
}

export function generateIdempotencyKey(prefix = 'IDEM'): string {
  const rand = Math.random().toString(36).slice(2, 10).toUpperCase();
  const ts = Date.now().toString(36).toUpperCase();
  return `${prefix}-${ts}-${rand}`;
}

export function saveCheckoutDraft(draft: CheckoutDraft): void {
  try {
    window.sessionStorage.setItem(
      CHECKOUT_DRAFT_STORAGE_KEY,
      JSON.stringify(draft),
    );
  } catch {
    // Ignore storage quota issues
  }
}

export function loadCheckoutDraft(): CheckoutDraft | null {
  try {
    const raw = window.sessionStorage.getItem(CHECKOUT_DRAFT_STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as CheckoutDraft;
  } catch {
    return null;
  }
}

export function clearCheckoutDraft(): void {
  try {
    window.sessionStorage.removeItem(CHECKOUT_DRAFT_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}
