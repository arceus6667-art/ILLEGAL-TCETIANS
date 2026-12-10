import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clock,
  Coins,
  FileText,
  RefreshCw,
  ShieldCheck,
  Wallet,
  Zap,
} from 'lucide-react';
import {
  SEED_CATALOG_CONFIG,
  SEED_CATALOG_SERVICES,
  SEED_CATALOG_SUBJECTS,
} from '../data/catalogSeed';
import { useAuth } from '../context/AuthContext';
import {
  fetchCatalogData,
  placeSmashCoinsOrder,
  requestOfficialQuote,
  subscribeWallet,
} from '../lib/firestoreService';
import {
  calculateQuoteMath,
  clearCheckoutDraft,
  generateIdempotencyKey,
  loadCheckoutDraft,
  saveCheckoutDraft,
} from '../lib/pricingEngine';
import {
  FIELD_LIMITS,
  type AcademicSlot,
  type CatalogBatchConfig,
  type CatalogService,
  type CatalogSubject,
  type DeliveryTier,
  type OfficialQuoteRecord,
  type PaperOption,
  type WalletRecord,
} from '../types/models';
import { AppShell } from '../components/AppShell';
import { formatCoins, formatInr } from '../components/StatusLabels';

export function CheckoutPage() {
  const { serviceId: routeServiceId } = useParams<{ serviceId?: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user, profile, privateProfile } = useAuth();

  const [config, setConfig] = useState<CatalogBatchConfig>(SEED_CATALOG_CONFIG);
  const [subjects, setSubjects] = useState<CatalogSubject[]>(
    SEED_CATALOG_SUBJECTS,
  );
  const [services, setServices] = useState<CatalogService[]>(
    SEED_CATALOG_SERVICES,
  );
  const [wallet, setWallet] = useState<WalletRecord | null>(null);
  const [loadingCatalog, setLoadingCatalog] = useState(true);

  const restoredDraft = useMemo(() => {
    const resume = searchParams.get('resume') === '1';
    const existing = loadCheckoutDraft();
    if (resume && existing) return existing;
    if (!routeServiceId && existing) return existing;
    return null;
  }, [routeServiceId, searchParams]);

  const initialSlot: AcademicSlot =
    restoredDraft?.slot ||
    (searchParams.get('slot') === 'chemistry' ? 'chemistry' : 'physics');

  const [draftId] = useState(
    () => restoredDraft?.draftId || generateIdempotencyKey('DRF'),
  );
  const [idempotencyKey, setIdempotencyKey] = useState(
    () => restoredDraft?.idempotencyKey || generateIdempotencyKey('CHK'),
  );
  const [slot, setSlot] = useState<AcademicSlot>(initialSlot);
  const [serviceId, setServiceId] = useState<string>(
    restoredDraft?.serviceId ||
      routeServiceId ||
      searchParams.get('service') ||
      SEED_CATALOG_SERVICES[0].serviceId,
  );
  const [subjectId, setSubjectId] = useState<string>(
    restoredDraft?.subjectId || searchParams.get('subject') || 'phy',
  );
  const [variantId, setVariantId] = useState<string>(
    restoredDraft?.variantId || '',
  );
  const [pageCount, setPageCount] = useState<number>(
    restoredDraft?.pageCount || 30,
  );
  const [paperOption, setPaperOption] = useState<PaperOption>(
    restoredDraft?.paperOption || 'student_supplied',
  );
  const [deliveryTier, setDeliveryTier] = useState<DeliveryTier>(
    restoredDraft?.deliveryTier || 'standard',
  );
  const [division, setDivision] = useState<string>(
    restoredDraft?.division || '',
  );
  const [rollNumber, setRollNumber] = useState<string>(
    restoredDraft?.rollNumber || '',
  );
  const [notes, setNotes] = useState<string>(restoredDraft?.notes || '');

  const [officialQuote, setOfficialQuote] = useState<OfficialQuoteRecord | null>(
    restoredDraft?.quote || null,
  );
  const [quoting, setQuoting] = useState(false);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [orderError, setOrderError] = useState<string | null>(null);
  const [resumedBanner, setResumedBanner] = useState(
    Boolean(restoredDraft && searchParams.get('resume') === '1'),
  );

  // Load editable Firestore catalog
  useEffect(() => {
    let active = true;
    fetchCatalogData(false)
      .then((bundle) => {
        if (!active) return;
        setConfig(bundle.config);
        setSubjects(bundle.subjects);
        setServices(bundle.services);
      })
      .finally(() => {
        if (active) setLoadingCatalog(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // Subscribe to live server-only wallet balance
  useEffect(() => {
    if (!user) return;
    return subscribeWallet(user.uid, (next) => {
      setWallet(next);
    });
  }, [user]);

  // Pre-fill FE division & roll from profile if empty
  useEffect(() => {
    const srcDiv = privateProfile?.division || profile?.division || '';
    const srcRoll = privateProfile?.rollNumber || profile?.rollNumber || '';
    if (srcDiv && !division) setDivision(srcDiv);
    if (srcRoll && !rollNumber) setRollNumber(srcRoll);
  }, [privateProfile, profile, division, rollNumber]);

  const service = useMemo(
    () =>
      services.find((s) => s.serviceId === serviceId) ?? services[0],
    [services, serviceId],
  );

  const validSubjectsForService = useMemo(() => {
    return subjects.filter(
      (s) =>
        s.active &&
        s.slots.includes(slot) &&
        service.applicableSubjectIds.includes(s.subjectId),
    );
  }, [subjects, slot, service]);

  // Keep subject & variant aligned when service or slot changes
  useEffect(() => {
    if (
      validSubjectsForService.length > 0 &&
      !validSubjectsForService.some((s) => s.subjectId === subjectId)
    ) {
      setSubjectId(validSubjectsForService[0].subjectId);
    } else if (validSubjectsForService.length === 0) {
      // Auto-switch slot if selected service only lives in the other slot (e.g. EGD in physics, EM in chemistry)
      const matchingSub = subjects.find(
        (s) => s.active && service.applicableSubjectIds.includes(s.subjectId),
      );
      if (matchingSub && matchingSub.slots[0] && matchingSub.slots[0] !== slot) {
        setSlot(matchingSub.slots[0]);
        setSubjectId(matchingSub.subjectId);
      }
    }
  }, [validSubjectsForService, subjectId, subjects, service, slot]);

  useEffect(() => {
    if (
      service.variants.length > 0 &&
      !service.variants.some((v) => v.variantId === variantId)
    ) {
      setVariantId(service.variants[0].variantId);
    }
    if (!service.paperSpec.supported) {
      setPaperOption('not_applicable');
    } else if (paperOption === 'not_applicable') {
      setPaperOption('student_supplied');
    }
  }, [service, variantId, paperOption]);

  const selectedSubject = useMemo(
    () =>
      validSubjectsForService.find((s) => s.subjectId === subjectId) ??
      subjects.find((s) => s.subjectId === subjectId) ??
      subjects[0],
    [validSubjectsForService, subjects, subjectId],
  );

  // Deterministic preview calculation (official quote from Cloud Function is authoritative)
  const previewMath = useMemo(() => {
    try {
      return calculateQuoteMath({
        service,
        subject: selectedSubject,
        config,
        slot,
        variantId: variantId || service.variants[0]?.variantId || '',
        pageCount: service.pagePricing?.enabled ? pageCount : null,
        deliveryTier,
        paperOption,
      });
    } catch {
      return null;
    }
  }, [
    service,
    selectedSubject,
    config,
    slot,
    variantId,
    pageCount,
    deliveryTier,
    paperOption,
  ]);

  // Check whether the currently stored official quote still matches the student's selections
  const quoteMatchesSelections = useMemo(() => {
    if (!officialQuote) return false;
    if (officialQuote.expiresAtMs <= Date.now()) return false;
    return (
      officialQuote.slot === slot &&
      officialQuote.subjectId === selectedSubject.subjectId &&
      officialQuote.serviceId === service.serviceId &&
      officialQuote.variantId === (variantId || service.variants[0]?.variantId) &&
      officialQuote.deliveryTier === deliveryTier &&
      officialQuote.paperOption ===
        (service.paperSpec.supported ? paperOption : 'not_applicable') &&
      (service.pagePricing?.enabled
        ? officialQuote.pageCount === pageCount
        : true)
    );
  }, [
    officialQuote,
    slot,
    selectedSubject,
    service,
    variantId,
    deliveryTier,
    paperOption,
    pageCount,
  ]);

  // Persist draft so Wallet top-up preserves exact quote & fields
  const persistDraft = useCallback(
    (quoteOverride?: OfficialQuoteRecord | null) => {
      saveCheckoutDraft({
        draftId,
        slot,
        subjectId: selectedSubject.subjectId,
        serviceId: service.serviceId,
        variantId: variantId || service.variants[0]?.variantId || '',
        pageCount,
        paperOption: service.paperSpec.supported
          ? paperOption
          : 'not_applicable',
        deliveryTier,
        division,
        rollNumber,
        notes,
        quote:
          quoteOverride !== undefined
            ? quoteOverride
            : quoteMatchesSelections
              ? officialQuote
              : null,
        idempotencyKey,
        updatedAtMs: Date.now(),
      });
    },
    [
      draftId,
      slot,
      selectedSubject.subjectId,
      service,
      variantId,
      pageCount,
      paperOption,
      deliveryTier,
      division,
      rollNumber,
      notes,
      quoteMatchesSelections,
      officialQuote,
      idempotencyKey,
    ],
  );

  const handleGenerateOfficialQuote = async () => {
    setQuoting(true);
    setQuoteError(null);
    setOrderError(null);
    try {
      const freshKey = generateIdempotencyKey('CHK');
      const issued = await requestOfficialQuote({
        slot,
        subjectId: selectedSubject.subjectId,
        serviceId: service.serviceId,
        variantId: variantId || service.variants[0]?.variantId || '',
        pageCount: service.pagePricing?.enabled ? pageCount : null,
        deliveryTier,
        paperOption: service.paperSpec.supported
          ? paperOption
          : 'not_applicable',
      });
      setOfficialQuote(issued);
      setIdempotencyKey(freshKey);
      saveCheckoutDraft({
        draftId,
        slot,
        subjectId: selectedSubject.subjectId,
        serviceId: service.serviceId,
        variantId: issued.variantId,
        pageCount,
        paperOption: issued.paperOption,
        deliveryTier,
        division,
        rollNumber,
        notes,
        quote: issued,
        idempotencyKey: freshKey,
        updatedAtMs: Date.now(),
      });
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Could not reach the official quote Cloud Function.';
      setQuoteError(
        msg.includes('not-found') || msg.includes('internal') || msg.includes('Failed to fetch')
          ? 'Official quotes require the deployed Cloud Function (generateOfficialQuote) or local Firebase Emulator Suite.'
          : msg,
      );
    } finally {
      setQuoting(false);
    }
  };

  const currentBalance = wallet?.balanceCoins ?? profile?.smashCoins ?? 0;
  const displayTotalCoins =
    (quoteMatchesSelections && officialQuote
      ? officialQuote.totalCoins
      : previewMath?.totalCoins) ?? 0;
  const balanceAfterCheckout = currentBalance - displayTotalCoins;
  const shortfallCoins = Math.max(0, displayTotalCoins - currentBalance);
  const rushAvailable =
    config.capacity.rushEnabled && config.capacity.rushSlotsRemaining > 0;
  const standardAvailable =
    config.capacity.standardEnabled !== false &&
    (typeof config.capacity.standardSlotsRemaining !== 'number' ||
      config.capacity.standardSlotsRemaining > 0);

  // Immediately disable and fall back from Rush if capacity becomes unavailable
  useEffect(() => {
    if (!rushAvailable && deliveryTier === 'rush') {
      setDeliveryTier('standard');
    }
  }, [rushAvailable, deliveryTier]);

  const handleGoToWalletTopup = () => {
    persistDraft();
    const suggestedTopup = Math.max(
      config.walletPolicy.minTopupInr,
      shortfallCoins,
    );
    navigate(`/wallet?from=checkout&need=${suggestedTopup}&draft=${draftId}`);
  };

  const handlePlaceOrder = async (e: FormEvent) => {
    e.preventDefault();
    setOrderError(null);

    if (!quoteMatchesSelections || !officialQuote) {
      setOrderError(
        'Generate and review an official server quote before placing your Smash Coins order.',
      );
      return;
    }

    if (!division.trim() || !rollNumber.trim()) {
      setOrderError('Enter your FE division and roll number.');
      return;
    }

    if (shortfallCoins > 0) {
      setOrderError(
        `You need ${formatCoins(shortfallCoins)} more in your wallet before confirming.`,
      );
      return;
    }

    setSubmitting(true);
    try {
      const result = await placeSmashCoinsOrder({
        quoteId: officialQuote.quoteId,
        idempotencyKey,
        division: division.trim(),
        rollNumber: rollNumber.trim(),
        notes: notes.trim(),
      });
      clearCheckoutDraft();
      navigate(`/orders/${result.order.orderId}`, { replace: true });
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Order placement failed. Your coins were not debited.';
      setOrderError(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AppShell
      title="Smash Coins Checkout"
      subtitle="One-column mobile checkout · Paid in Smash Coins only (₹1 = 1 Coin)."
      hideBottomNav
      action={
        <Link
          to="/services"
          className="min-h-[44px] inline-flex items-center gap-1.5 text-sm font-medium text-[var(--app-ink-muted)] hover:text-[var(--app-ink-strong)]"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          <span>Catalog</span>
        </Link>
      }
    >
      {/* Strict one-column phone-first checkout layout */}
      <form
        onSubmit={handlePlaceOrder}
        className="max-w-xl mx-auto space-y-5 pb-8"
      >
        {resumedBanner && (
          <div
            role="status"
            className="rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 p-4 text-sm text-emerald-900 dark:text-emerald-200 flex items-start justify-between gap-3"
          >
            <div>
              <div className="font-semibold">Checkout draft restored</div>
              <p className="text-xs mt-0.5 opacity-90">
                Your saved quote and options are ready. Review your updated
                Smash Coins balance below and confirm.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setResumedBanner(false)}
              className="text-xs font-semibold underline shrink-0 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {loadingCatalog ? (
          <div className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl p-5 text-sm text-[var(--app-ink-soft)]">
            Loading live catalog…
          </div>
        ) : (
          <>
            {/* 1. Service, Slot, Subject & Variant */}
            <section className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl p-4 sm:p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-bold text-[var(--app-ink-strong)]">
                  1. Service & variant
                </h2>
                <span className="text-xs text-[var(--app-ink-soft)]">
                  {config.slotSemesterMapping[slot]} ·{' '}
                  {slot === 'physics' ? 'Physics' : 'Chemistry'} Slot
                </span>
              </div>

              <label className="block space-y-1.5">
                <span className="text-sm font-medium text-[var(--app-ink-strong)]">
                  Service
                </span>
                <select
                  value={service.serviceId}
                  onChange={(e) => setServiceId(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-[var(--app-border-strong)] bg-[var(--app-input-bg)] text-sm text-[var(--app-ink-strong)]"
                >
                  {services
                    .filter((s) => s.available)
                    .map((item) => (
                      <option key={item.serviceId} value={item.serviceId}>
                        {item.title} —{' '}
                        {item.pricingMode === 'from' ? 'From ' : ''}
                        {item.baseCoins} coins
                      </option>
                    ))}
                </select>
              </label>

              <div className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-2.5">
                <label className="block space-y-1.5 min-w-0">
                  <span className="text-sm font-medium text-[var(--app-ink-strong)]">
                    Batch slot
                  </span>
                  <select
                    value={slot}
                    onChange={(e) => setSlot(e.target.value as AcademicSlot)}
                    className="w-full min-w-0 min-h-[44px] px-3 py-2.5 rounded-xl border border-[var(--app-border-strong)] bg-[var(--app-input-bg)] text-sm text-[var(--app-ink-strong)]"
                  >
                    <option value="physics">
                      Physics ({config.slotSemesterMapping.physics})
                    </option>
                    <option value="chemistry">
                      Chemistry ({config.slotSemesterMapping.chemistry})
                    </option>
                  </select>
                </label>

                <label className="block space-y-1.5 min-w-0">
                  <span className="text-sm font-medium text-[var(--app-ink-strong)]">
                    Subject
                  </span>
                  <select
                    value={selectedSubject.subjectId}
                    onChange={(e) => setSubjectId(e.target.value)}
                    className="w-full min-w-0 min-h-[44px] px-3 py-2.5 rounded-xl border border-[var(--app-border-strong)] bg-[var(--app-input-bg)] text-sm text-[var(--app-ink-strong)]"
                  >
                    {validSubjectsForService.map((sub) => (
                      <option key={sub.subjectId} value={sub.subjectId}>
                        {sub.fullName}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              {/* Variants radio list */}
              <div className="space-y-2">
                <div className="text-sm font-medium text-[var(--app-ink-strong)]">
                  Option / scope
                </div>
                {service.variants.map((variant) => {
                  const checked =
                    (variantId || service.variants[0]?.variantId) ===
                    variant.variantId;
                  return (
                    <label
                      key={variant.variantId}
                      className={`block p-3.5 rounded-xl border transition-colors cursor-pointer ${
                        checked
                          ? 'border-indigo-600 bg-indigo-600/8'
                          : 'border-[var(--app-border-strong)] bg-[var(--app-surface)]'
                      }`}
                    >
                      <div className="flex items-start gap-3">
                        <input
                          type="radio"
                          name="variant"
                          checked={checked}
                          onChange={() => setVariantId(variant.variantId)}
                          className="mt-1 accent-indigo-600"
                        />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-semibold text-[var(--app-ink-strong)]">
                              {variant.label}
                            </span>
                            <span className="font-mono text-sm font-semibold tabular-nums text-[var(--app-ink-strong)] shrink-0">
                              {variant.priceCoins} coins
                            </span>
                          </div>
                          <p className="text-xs text-[var(--app-ink-muted)] mt-0.5 leading-relaxed">
                            {variant.summary}
                          </p>
                        </div>
                      </div>
                    </label>
                  );
                })}
              </div>

              {/* Page count for "from" Workshop print pack */}
              {service.pagePricing?.enabled && (
                <label className="block space-y-1.5 pt-1">
                  <span className="text-sm font-medium text-[var(--app-ink-strong)]">
                    Page count ({service.pagePricing.minPages}–
                    {service.pagePricing.maxPages} pages)
                  </span>
                  <div className="flex items-center gap-3">
                    <input
                      type="number"
                      min={service.pagePricing.minPages}
                      max={service.pagePricing.maxPages}
                      value={pageCount}
                      onChange={(e) =>
                        setPageCount(
                          Math.max(
                            service.pagePricing!.minPages,
                            Math.min(
                              service.pagePricing!.maxPages,
                              Number(e.target.value) ||
                                service.pagePricing!.minPages,
                            ),
                          ),
                        )
                      }
                      className="w-28 min-h-[44px] px-3.5 py-2 rounded-xl border border-[var(--app-border-strong)] bg-[var(--app-input-bg)] font-mono text-sm text-[var(--app-ink-strong)]"
                    />
                    <span className="text-xs text-[var(--app-ink-muted)]">
                      Base {service.baseCoins} coins includes up to{' '}
                      {service.pagePricing.includedPages} pages (+
                      {service.pagePricing.extraCoinsPerPage} coins/extra page).
                    </span>
                  </div>
                </label>
              )}
            </section>

            {/* 2. Paper & Delivery Promise */}
            <section className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl p-4 sm:p-5 space-y-4">
              <h2 className="text-base font-bold text-[var(--app-ink-strong)]">
                2. Paper & delivery speed
              </h2>

              {service.paperSpec.supported ? (
                <div className="space-y-2">
                  <div className="text-sm font-medium text-[var(--app-ink-strong)]">
                    Paper supply
                  </div>
                  <label
                    className={`flex items-start gap-3 p-3.5 rounded-xl border cursor-pointer ${
                      paperOption === 'student_supplied'
                        ? 'border-indigo-600 bg-indigo-600/8'
                        : 'border-[var(--app-border-strong)]'
                    }`}
                  >
                    <input
                      type="radio"
                      name="paperOption"
                      checked={paperOption === 'student_supplied'}
                      onChange={() => setPaperOption('student_supplied')}
                      className="mt-1 accent-indigo-600"
                    />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-[var(--app-ink-strong)]">
                          Student supplies paper
                        </span>
                        <span className="font-mono text-xs font-semibold text-[var(--app-ink-strong)]">
                          0 coins
                        </span>
                      </div>
                      <p className="text-xs text-[var(--app-ink-muted)] mt-0.5">
                        Clock starts only after order confirmation AND recorded
                        paper handover at Gate 2 desk.
                      </p>
                    </div>
                  </label>

                  <label
                    className={`flex items-start gap-3 p-3.5 rounded-xl border cursor-pointer ${
                      paperOption === 'platform_supplied'
                        ? 'border-indigo-600 bg-indigo-600/8'
                        : 'border-[var(--app-border-strong)]'
                    }`}
                  >
                    <input
                      type="radio"
                      name="paperOption"
                      checked={paperOption === 'platform_supplied'}
                      onChange={() => setPaperOption('platform_supplied')}
                      className="mt-1 accent-indigo-600"
                    />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-[var(--app-ink-strong)]">
                          Platform-supplied paper
                        </span>
                        <span className="font-mono text-xs font-semibold text-[var(--app-ink-strong)]">
                          +{service.paperSpec.platformPaperCoins} coins
                        </span>
                      </div>
                      <p className="text-xs text-[var(--app-ink-muted)] mt-0.5">
                        Includes {service.paperSpec.includedQuantityLabel} (
                        {service.paperSpec.paperSizeLabel}). Clock starts
                        immediately at confirmation.
                      </p>
                    </div>
                  </label>
                </div>
              ) : (
                <div className="rounded-xl bg-[var(--app-surface-subtle)] border border-[var(--app-border)] p-3.5 text-xs text-[var(--app-ink-muted)]">
                  <strong className="text-[var(--app-ink-strong)]">
                    Digital pack:
                  </strong>{' '}
                  {service.paperSpec.includedQuantityLabel} (
                  {service.paperSpec.paperSizeLabel}). Clock starts immediately
                  at confirmation.
                </div>
              )}

              {/* Delivery tier */}
              <div className="space-y-2 pt-1">
                <div className="text-sm font-medium text-[var(--app-ink-strong)]">
                  Delivery promise
                </div>
                <label
                  className={`flex items-start gap-3 p-3.5 rounded-xl border ${
                    !standardAvailable
                      ? 'opacity-60 cursor-not-allowed border-[var(--app-border)]'
                      : deliveryTier === 'standard'
                        ? 'border-indigo-600 bg-indigo-600/8 cursor-pointer'
                        : 'border-[var(--app-border-strong)] cursor-pointer'
                  }`}
                >
                  <input
                    type="radio"
                    name="deliveryTier"
                    disabled={!standardAvailable}
                    checked={deliveryTier === 'standard'}
                    onChange={() => setDeliveryTier('standard')}
                    className="mt-1 accent-indigo-600"
                  />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-[var(--app-ink-strong)] inline-flex items-center gap-1.5">
                        <Clock className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
                        <span>{config.capacity.standardHours}-hour Standard</span>
                      </span>
                      <span className="font-mono text-xs font-semibold text-[var(--app-ink-strong)]">
                        1×
                      </span>
                    </div>
                    <p className="text-xs text-[var(--app-ink-muted)] mt-0.5">
                      {standardAvailable
                        ? `Exact Asia/Kolkata due time locked once clock starts${
                            typeof config.capacity.standardSlotsRemaining ===
                            'number'
                              ? ` (${config.capacity.standardSlotsRemaining} slots left).`
                              : '.'
                          }`
                        : 'Standard delivery slots are currently full for today.'}
                    </p>
                  </div>
                </label>

                <label
                  className={`flex items-start gap-3 p-3.5 rounded-xl border ${
                    !rushAvailable
                      ? 'opacity-60 cursor-not-allowed border-[var(--app-border)]'
                      : deliveryTier === 'rush'
                        ? 'border-indigo-600 bg-indigo-600/8 cursor-pointer'
                        : 'border-[var(--app-border-strong)] cursor-pointer'
                  }`}
                >
                  <input
                    type="radio"
                    name="deliveryTier"
                    disabled={!rushAvailable}
                    checked={deliveryTier === 'rush'}
                    onChange={() => setDeliveryTier('rush')}
                    className="mt-1 accent-indigo-600"
                  />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-[var(--app-ink-strong)] inline-flex items-center gap-1.5">
                        <Zap className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                        <span>
                          {config.capacity.rushMinHours}–
                          {config.capacity.rushMaxHours}-hour Rush
                        </span>
                      </span>
                      <span className="font-mono text-xs font-semibold text-[var(--app-ink-strong)]">
                        1.75× service
                      </span>
                    </div>
                    <p className="text-xs text-[var(--app-ink-muted)] mt-0.5">
                      {rushAvailable
                        ? `1.75× rounded to whole coins BEFORE adding paper (${config.capacity.rushSlotsRemaining} slots left).`
                        : 'Rush capacity is currently full — standard delivery available.'}
                    </p>
                  </div>
                </label>
              </div>
            </section>

            {/* 3. Official Server Quote Gate */}
            <section className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl p-4 sm:p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-bold text-[var(--app-ink-strong)] inline-flex items-center gap-2">
                  <FileText className="w-4 h-4 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
                  <span>3. Official quote</span>
                </h2>
                {quoteMatchesSelections && officialQuote ? (
                  <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-1">
                    <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Locked · {officialQuote.quoteId}</span>
                  </span>
                ) : (
                  <span className="text-xs text-amber-700 dark:text-amber-300 font-medium">
                    Quote approval required
                  </span>
                )}
              </div>

              {previewMath && (
                <div className="rounded-xl bg-[var(--app-surface-subtle)] border border-[var(--app-border)] p-3.5 space-y-2 text-xs sm:text-sm">
                  <div className="flex justify-between gap-2">
                    <span className="text-[var(--app-ink-muted)]">
                      {service.title} · {previewMath.variantLabel}
                      {previewMath.pageCount
                        ? ` (${previewMath.pageCount} pages)`
                        : ''}
                    </span>
                    <span className="font-mono tabular-nums text-[var(--app-ink-strong)] shrink-0">
                      {previewMath.baseServiceCoins} coins
                    </span>
                  </div>
                  {previewMath.rushMultiplierApplied > 1 && (
                    <div className="flex justify-between gap-2">
                      <span className="text-[var(--app-ink-muted)]">
                        Rush 1.75× (whole-coin rounded before paper)
                      </span>
                      <span className="font-mono tabular-nums text-[var(--app-ink-strong)] shrink-0">
                        {previewMath.serviceCoinsAfterTier} coins
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between gap-2">
                    <span className="text-[var(--app-ink-muted)]">
                      {previewMath.paperSpecSummary}
                    </span>
                    <span className="font-mono tabular-nums text-[var(--app-ink-strong)] shrink-0">
                      +{previewMath.paperCoins} coins
                    </span>
                  </div>
                  <div className="flex justify-between gap-2 pt-2 border-t border-[var(--app-border)] font-semibold text-[var(--app-ink-strong)]">
                    <span>Quoted total</span>
                    <span className="font-mono text-base tabular-nums">
                      {formatCoins(displayTotalCoins)}
                    </span>
                  </div>
                  <div className="text-xs text-[var(--app-ink-soft)] pt-1">
                    {previewMath.deliveryPromiseLabel} ·{' '}
                    {previewMath.clockRuleSummary}
                  </div>
                </div>
              )}

              {quoteError && (
                <p
                  role="alert"
                  className="text-xs sm:text-sm text-rose-700 dark:text-rose-200 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 rounded-xl px-3.5 py-2.5"
                >
                  {quoteError}
                </p>
              )}

              <button
                type="button"
                disabled={quoting}
                onClick={() => void handleGenerateOfficialQuote()}
                className="w-full min-h-[44px] px-4 py-2.5 rounded-xl border border-indigo-600 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-600/8 text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
              >
                <RefreshCw
                  className={`w-4 h-4 ${quoting ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span>
                  {quoting
                    ? 'Generating official quote…'
                    : quoteMatchesSelections
                      ? 'Refresh official server quote'
                      : 'Generate official quote (required)'}
                </span>
              </button>
            </section>

            {/* 4. FE Student Details */}
            <section className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl p-4 sm:p-5 space-y-4">
              <h2 className="text-base font-bold text-[var(--app-ink-strong)]">
                4. Student label details
              </h2>

              <div className="grid grid-cols-2 gap-2.5">
                <label className="block space-y-1.5 min-w-0">
                  <span className="text-sm font-medium text-[var(--app-ink-strong)]">
                    FE Division
                  </span>
                  <input
                    type="text"
                    required
                    maxLength={FIELD_LIMITS.divisionMax}
                    value={division}
                    onChange={(e) => setDivision(e.target.value)}
                    placeholder="FE-A"
                    className="w-full min-w-0 min-h-[44px] px-3 py-2 rounded-xl border border-[var(--app-border-strong)] bg-[var(--app-input-bg)] text-sm text-[var(--app-ink-strong)]"
                  />
                </label>

                <label className="block space-y-1.5 min-w-0">
                  <span className="text-sm font-medium text-[var(--app-ink-strong)]">
                    Roll number
                  </span>
                  <input
                    type="text"
                    required
                    maxLength={FIELD_LIMITS.rollNumberMax}
                    value={rollNumber}
                    onChange={(e) => setRollNumber(e.target.value)}
                    placeholder="24"
                    className="w-full min-w-0 min-h-[44px] px-3 py-2 rounded-xl border border-[var(--app-border-strong)] bg-[var(--app-input-bg)] text-sm font-mono text-[var(--app-ink-strong)]"
                  />
                </label>
              </div>

              <label className="block space-y-1.5">
                <span className="text-sm font-medium text-[var(--app-ink-strong)]">
                  Instructions or draft notes (optional)
                </span>
                <textarea
                  rows={2}
                  maxLength={FIELD_LIMITS.notesMax}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Experiment numbers, sheet checklist, or submission date…"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--app-border-strong)] bg-[var(--app-input-bg)] text-sm text-[var(--app-ink-strong)]"
                />
              </label>
            </section>

            {/* 5. Smash Coins Balance & Confirmation */}
            <section className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl p-4 sm:p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-bold text-[var(--app-ink-strong)] inline-flex items-center gap-2">
                  <Coins className="w-4 h-4 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
                  <span>5. Pay with Smash Coins</span>
                </h2>
                <span className="text-xs text-[var(--app-ink-soft)]">
                  Coins only · ₹1 = 1 Coin
                </span>
              </div>

              <div className="space-y-2 text-sm border-y border-[var(--app-border)] py-3.5">
                <div className="flex justify-between gap-2">
                  <span className="text-[var(--app-ink-muted)]">
                    Current wallet balance
                  </span>
                  <span className="font-mono font-semibold tabular-nums text-[var(--app-ink-strong)]">
                    {formatCoins(currentBalance)}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[var(--app-ink-muted)]">
                    Order total
                  </span>
                  <span className="font-mono font-semibold tabular-nums text-[var(--app-ink-strong)]">
                    −{formatCoins(displayTotalCoins)}
                  </span>
                </div>
                <div className="flex justify-between gap-2 pt-2 border-t border-[var(--app-border)]">
                  <span className="font-semibold text-[var(--app-ink-strong)]">
                    Balance after checkout
                  </span>
                  <span
                    className={`font-mono font-bold tabular-nums ${
                      shortfallCoins > 0
                        ? 'text-rose-700 dark:text-rose-400'
                        : 'text-emerald-700 dark:text-emerald-400'
                    }`}
                  >
                    {shortfallCoins > 0
                      ? `Short by ${formatCoins(shortfallCoins)}`
                      : formatCoins(balanceAfterCheckout)}
                  </span>
                </div>
              </div>

              {orderError && (
                <p
                  role="alert"
                  className="text-xs sm:text-sm text-rose-700 dark:text-rose-200 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 rounded-xl px-3.5 py-2.5"
                >
                  {orderError}
                </p>
              )}

              {shortfallCoins > 0 ? (
                <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 p-4 space-y-3">
                  <div className="flex items-start gap-2.5 text-amber-900 dark:text-amber-200">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                    <div className="text-xs sm:text-sm space-y-0.5">
                      <div className="font-semibold">
                        Insufficient Smash Coins (short by{' '}
                        {formatCoins(shortfallCoins)} ·{' '}
                        {formatInr(shortfallCoins)})
                      </div>
                      <p className="opacity-90">
                        Top up your wallet and we’ll bring you right back to
                        this exact quote to confirm.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleGoToWalletTopup}
                    className="w-full min-h-[48px] px-4 py-3 rounded-xl bg-[var(--app-accent)] hover:bg-[var(--app-accent-hover)] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <Wallet className="w-4 h-4" aria-hidden="true" />
                    <span>
                      Top up in Wallet (preserve draft)
                    </span>
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              ) : (
                <button
                  type="submit"
                  disabled={submitting || !quoteMatchesSelections}
                  className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-[var(--app-accent)] hover:bg-[var(--app-accent-hover)] text-white text-sm sm:text-base font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
                >
                  <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                  <span>
                    {submitting
                      ? 'Confirming & debiting coins…'
                      : `Confirm & pay ${formatCoins(displayTotalCoins)}`}
                  </span>
                </button>
              )}

              <p className="text-xs text-[var(--app-ink-soft)] leading-relaxed break-words">
                Idempotency key{' '}
                <span className="font-mono break-all">{idempotencyKey}</span>{' '}
                prevents duplicate debits. Rejected or eligible cancelled orders
                refund your exact Smash Coins automatically.
              </p>
            </section>
          </>
        )}
      </form>
    </AppShell>
  );
}
