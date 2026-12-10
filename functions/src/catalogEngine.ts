export type AcademicSlot = 'physics' | 'chemistry';
export type DeliveryTier = 'standard' | 'rush';
export type PaperOption = 'student_supplied' | 'platform_supplied' | 'not_applicable';
export type PricingMode = 'fixed' | 'from';
export type OrderStatus =
  | 'requested'
  | 'confirmed'
  | 'awaiting_paper'
  | 'in_progress'
  | 'ready'
  | 'collected'
  | 'rejected'
  | 'cancelled';

export const KOLKATA_TIMEZONE = 'Asia/Kolkata';
export const QUOTE_TTL_MS = 30 * 60 * 1000;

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

export function isValidOrderTransition(from: OrderStatus, to: OrderStatus): boolean {
  return VALID_ORDER_TRANSITIONS[from]?.includes(to) ?? false;
}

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

export interface ServerCatalogConfig {
  academicYear: string;
  departmentId: string;
  departmentName: string;
  programLevel: string;
  slotSemesterMapping: Record<AcademicSlot, 'Sem 1' | 'Sem 2'>;
  capacity: {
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
  };
  scopeLimits?: {
    maxActiveOrdersPerStudent: number;
    maxPagesPerOrder: number;
    pilotInviteOnly: boolean;
  };
  walletPolicy: {
    inrPerCoin: number;
    minTopupInr: number;
    maxTopupInr: number;
    presetsInr: number[];
    livePaymentsEnabled: boolean;
    defaultEnvironment: 'sandbox' | 'production';
  };
  catalogVersion: number;
}

export interface ServerCatalogSubject {
  subjectId: string;
  code: string;
  fullName: string;
  slots: AcademicSlot[];
  active: boolean;
}

export interface ServerCatalogVariant {
  variantId: string;
  label: string;
  priceCoins: number;
}

export interface ServerCatalogService {
  serviceId: string;
  title: string;
  applicableSubjectIds: string[];
  pricingMode: PricingMode;
  baseCoins: number;
  variants: ServerCatalogVariant[];
  pagePricing?: {
    enabled: boolean;
    includedPages: number;
    extraCoinsPerPage: number;
    minPages: number;
    maxPages: number;
    defaultPages: number;
  };
  paperSpec: {
    supported: boolean;
    platformPaperCoins: number;
    includedQuantityLabel: string;
    paperSizeLabel: string;
  };
  available: boolean;
  catalogVersion: number;
}

export interface ComputedServerQuote {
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
 * Trusted server-side quote calculation.
 * Enforces:
 * - Whole-coin rounding on 1.75x rush BEFORE adding paper coins.
 * - Rush availability check against live capacity.
 * - Page count bounds for "from" print packs.
 */
export function computeServerQuote(params: {
  config: ServerCatalogConfig;
  subject: ServerCatalogSubject;
  service: ServerCatalogService;
  slot: AcademicSlot;
  variantId: string;
  pageCount?: number | null;
  deliveryTier: DeliveryTier;
  paperOption: PaperOption;
}): ComputedServerQuote {
  const { config, subject, service, slot, deliveryTier } = params;

  if (!service.available) {
    throw new Error(`Service "${service.title}" is currently unavailable.`);
  }
  if (!subject.active || !subject.slots.includes(slot)) {
    throw new Error(`Subject "${subject.fullName}" is not active in the ${slot} slot.`);
  }
  if (!service.applicableSubjectIds.includes(subject.subjectId)) {
    throw new Error(`"${service.title}" is not valid for ${subject.fullName}.`);
  }

  const variant =
    service.variants.find((v) => v.variantId === params.variantId) ??
    service.variants[0];
  if (!variant) {
    throw new Error('Selected variant does not exist.');
  }

  let baseServiceCoins = Math.round(Number(variant.priceCoins));
  let resolvedPageCount: number | null = null;

  if (service.pagePricing?.enabled) {
    const pages = Math.floor(Number(params.pageCount ?? service.pagePricing.defaultPages));
    const effectiveMaxPages = Math.min(
      service.pagePricing.maxPages,
      config.scopeLimits?.maxPagesPerOrder ?? service.pagePricing.maxPages,
    );
    if (
      !Number.isFinite(pages) ||
      pages < service.pagePricing.minPages ||
      pages > effectiveMaxPages
    ) {
      throw new Error(
        `Page count must be between ${service.pagePricing.minPages} and ${effectiveMaxPages}.`,
      );
    }
    resolvedPageCount = pages;
    const extraPages = Math.max(0, pages - service.pagePricing.includedPages);
    baseServiceCoins = Math.round(
      Number(variant.priceCoins) + extraPages * Number(service.pagePricing.extraCoinsPerPage),
    );
  }

  const rushMult =
    Number(config.capacity.rushMultiplier) > 0
      ? Number(config.capacity.rushMultiplier)
      : 1.75;

  let rushMultiplierApplied = 1;
  let serviceCoinsAfterTier = baseServiceCoins;
  let deliveryHours = Number(config.capacity.standardHours) || 24;
  let deliveryPromiseLabel = `${deliveryHours}-hour standard delivery`;

  if (deliveryTier === 'rush') {
    if (!config.capacity.rushEnabled || Number(config.capacity.rushSlotsRemaining) <= 0) {
      throw new Error('Rush delivery capacity is unavailable. Select standard 24-hour delivery.');
    }
    rushMultiplierApplied = rushMult;
    serviceCoinsAfterTier = Math.round(baseServiceCoins * rushMult);
    const minH = Number(config.capacity.rushMinHours) || 10;
    const maxH = Number(config.capacity.rushMaxHours) || 12;
    deliveryHours = maxH;
    deliveryPromiseLabel = `${minH}–${maxH}-hour rush delivery`;
  } else if (
    config.capacity.standardEnabled === false ||
    (typeof config.capacity.standardSlotsRemaining === 'number' &&
      Number(config.capacity.standardSlotsRemaining) <= 0)
  ) {
    throw new Error('Standard delivery capacity is currently full.');
  }

  let resolvedPaperOption: PaperOption = params.paperOption;
  let paperCoins = 0;
  let paperSpecSummary = 'Digital delivery (no paper required)';

  if (!service.paperSpec?.supported) {
    resolvedPaperOption = 'not_applicable';
    paperCoins = 0;
    paperSpecSummary = `${service.paperSpec?.includedQuantityLabel || 'Digital pack'} · ${service.paperSpec?.paperSizeLabel || 'PDF'}`;
  } else if (params.paperOption === 'platform_supplied') {
    resolvedPaperOption = 'platform_supplied';
    paperCoins = Math.round(Number(service.paperSpec.platformPaperCoins) || 50);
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
      ? 'Delivery clock starts after both order confirmation and recorded desk paper handover (Asia/Kolkata).'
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

export function computeServerDeliveryClock(params: {
  paperOption: PaperOption;
  deliveryHours: number;
  confirmedAtMs: number | null;
  paperHandoverAtMs: number | null;
}): {
  clockStartedAtMs: number | null;
  dueAtMs: number | null;
  dueAtKolkataLabel: string | null;
} {
  const { paperOption, deliveryHours, confirmedAtMs, paperHandoverAtMs } = params;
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
  const dueMs = confirmedAtMs + deliveryHours * 3_600_000;
  return {
    clockStartedAtMs: confirmedAtMs,
    dueAtMs: dueMs,
    dueAtKolkataLabel: formatKolkataDateTime(dueMs),
  };
}
