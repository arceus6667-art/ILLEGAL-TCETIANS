import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  BookOpen,
  Check,
  Clock,
  Coins,
  Layers,
  Zap,
} from 'lucide-react';
import {
  SEED_CATALOG_CONFIG,
  SEED_CATALOG_SERVICES,
  SEED_CATALOG_SUBJECTS,
} from '../data/catalogSeed';
import { fetchCatalogData } from '../lib/firestoreService';
import type {
  AcademicSlot,
  CatalogBatchConfig,
  CatalogService,
  CatalogSubject,
} from '../types/models';
import { AppShell } from '../components/AppShell';
import { formatCoins } from '../components/StatusLabels';

export function ServicesPage() {
  const [config, setConfig] = useState<CatalogBatchConfig>(SEED_CATALOG_CONFIG);
  const [subjects, setSubjects] = useState<CatalogSubject[]>(
    SEED_CATALOG_SUBJECTS,
  );
  const [services, setServices] = useState<CatalogService[]>(
    SEED_CATALOG_SERVICES,
  );
  const [isSeeded, setIsSeeded] = useState(true);
  const [loading, setLoading] = useState(true);

  const [selectedSlot, setSelectedSlot] = useState<AcademicSlot>('physics');
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>('all');

  useEffect(() => {
    let active = true;
    fetchCatalogData(false)
      .then((bundle) => {
        if (!active) return;
        setConfig(bundle.config);
        setSubjects(bundle.subjects);
        setServices(bundle.services);
        setIsSeeded(bundle.isSeededInFirestore);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const slotSubjects = useMemo(
    () =>
      subjects.filter(
        (s) => s.active && s.slots.includes(selectedSlot),
      ),
    [subjects, selectedSlot],
  );

  // Reset subject filter if switched slot doesn't include current subject
  useEffect(() => {
    if (
      selectedSubjectId !== 'all' &&
      !slotSubjects.some((s) => s.subjectId === selectedSubjectId)
    ) {
      setSelectedSubjectId('all');
    }
  }, [slotSubjects, selectedSubjectId]);

  const visibleServices = useMemo(() => {
    const slotSubjectIds = new Set(slotSubjects.map((s) => s.subjectId));
    return services.filter((svc) => {
      if (!svc.available) return false;
      if (selectedSubjectId !== 'all') {
        return svc.applicableSubjectIds.includes(selectedSubjectId);
      }
      return svc.applicableSubjectIds.some((id) => slotSubjectIds.has(id));
    });
  }, [services, slotSubjects, selectedSubjectId]);

  const mappedSemester = config.slotSemesterMapping[selectedSlot];

  return (
    <AppShell
      title="First-Year Catalog"
      subtitle={`${config.departmentName} · ${config.programLevel} · AY ${config.academicYear}`}
      action={
        <Link
          to="/wallet"
          className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[var(--app-surface)] border border-[var(--app-border)] text-sm font-medium text-[var(--app-ink-strong)] inline-flex items-center gap-1.5 hover:border-indigo-400 transition-colors whitespace-nowrap"
        >
          <Coins className="w-4 h-4 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
          <span>Wallet</span>
        </Link>
      }
    >
      <div className="space-y-5">
        {/* Academic Hierarchy & Future Branch Scope */}
        <section className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--app-ink-soft)]">
            <span className="inline-flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
              <strong className="text-[var(--app-ink-strong)] font-semibold">
                {config.departmentName}
              </strong>
              <span aria-hidden="true">·</span>
              <span>{config.programLevel}</span>
              <span aria-hidden="true">·</span>
              <span>AY {config.academicYear}</span>
            </span>
            <span>
              {config.capacity.rushEnabled && config.capacity.rushSlotsRemaining > 0
                ? `Rush open (${config.capacity.rushSlotsRemaining} slots left · 1.75×)`
                : 'Standard 24h delivery active'}
            </span>
          </div>

          {/* Branch roadmap row */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--app-ink-muted)] border-t border-[var(--app-border)] pt-3">
            {config.branches.map((br) => (
              <span
                key={br.id}
                className={
                  br.enabled
                    ? 'font-semibold text-[var(--app-ink-strong)]'
                    : 'text-[var(--app-ink-soft)]'
                }
              >
                {br.name}
                {br.comingSoon ? ' (upcoming)' : ''}
              </span>
            ))}
          </div>

          {/* Slot selector (Physics vs Chemistry with configurable semester mapping) */}
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                {
                  id: 'physics' as AcademicSlot,
                  label: 'Physics Slot',
                  sem: config.slotSemesterMapping.physics,
                },
                {
                  id: 'chemistry' as AcademicSlot,
                  label: 'Chemistry Slot',
                  sem: config.slotSemesterMapping.chemistry,
                },
              ] as const
            ).map((slotOption) => {
              const active = selectedSlot === slotOption.id;
              return (
                <button
                  key={slotOption.id}
                  type="button"
                  onClick={() => setSelectedSlot(slotOption.id)}
                  className={`min-h-[48px] px-3.5 py-2.5 rounded-xl text-left border transition-colors cursor-pointer ${
                    active
                      ? 'bg-indigo-600 border-indigo-600 text-white'
                      : 'bg-[var(--app-surface-subtle)] border-[var(--app-border)] text-[var(--app-ink-strong)] hover:border-indigo-400'
                  }`}
                >
                  <div className="text-sm font-semibold">{slotOption.label}</div>
                  <div
                    className={`text-xs ${
                      active ? 'text-indigo-100' : 'text-[var(--app-ink-soft)]'
                    }`}
                  >
                    Mapped to {slotOption.sem}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Subject selector (explicit Maths I vs Maths II + full names) */}
          <div className="space-y-2">
            <div className="text-xs font-medium text-[var(--app-ink-muted)]">
              Filter by subject ({mappedSemester} · {slotSubjects.length} subjects)
            </div>
            <div
              role="tablist"
              aria-label="Filter by subject"
              className="flex flex-wrap gap-1.5"
            >
              <button
                type="button"
                role="tab"
                aria-selected={selectedSubjectId === 'all'}
                onClick={() => setSelectedSubjectId('all')}
                className={`min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-medium transition-colors cursor-pointer ${
                  selectedSubjectId === 'all'
                    ? 'bg-[var(--app-ink-strong)] text-[var(--app-surface)]'
                    : 'bg-[var(--app-surface-subtle)] border border-[var(--app-border)] text-[var(--app-ink-muted)] hover:text-[var(--app-ink-strong)]'
                }`}
              >
                All {selectedSlot === 'physics' ? 'Physics' : 'Chemistry'} subjects
              </button>
              {slotSubjects.map((sub) => {
                const active = selectedSubjectId === sub.subjectId;
                return (
                  <button
                    key={sub.subjectId}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setSelectedSubjectId(sub.subjectId)}
                    title={sub.fullName}
                    className={`min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-medium transition-colors cursor-pointer ${
                      active
                        ? 'bg-indigo-600 text-white'
                        : 'bg-[var(--app-surface-subtle)] border border-[var(--app-border)] text-[var(--app-ink-muted)] hover:text-[var(--app-ink-strong)]'
                    }`}
                  >
                    {sub.shortLabel}
                  </button>
                );
              })}
            </div>

            {selectedSubjectId !== 'all' && (
              <div className="text-xs text-[var(--app-ink-muted)] pt-0.5 flex items-center gap-1.5">
                <BookOpen className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" aria-hidden="true" />
                <span>
                  Selected:{' '}
                  <strong className="text-[var(--app-ink-strong)]">
                    {
                      slotSubjects.find(
                        (s) => s.subjectId === selectedSubjectId,
                      )?.fullName
                    }
                  </strong>
                </span>
              </div>
            )}
          </div>
        </section>

        {!isSeeded && !loading && (
          <div className="rounded-xl bg-[var(--app-surface-subtle)] border border-[var(--app-border)] px-4 py-3 text-xs text-[var(--app-ink-muted)]">
            Showing default First-Year catalog definitions. Coordinators can publish and edit live prices in{' '}
            <Link to="/admin" className="font-semibold text-indigo-600 dark:text-indigo-400 underline">
              Admin Desk → Catalog
            </Link>
            .
          </div>
        )}

        {/* Services List */}
        {loading ? (
          <div className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl p-6 text-sm text-[var(--app-ink-soft)]">
            Loading catalog…
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {visibleServices.map((service) => {
              const matchedSubject =
                selectedSubjectId !== 'all'
                  ? selectedSubjectId
                  : service.applicableSubjectIds.find((id) =>
                      slotSubjects.some((s) => s.subjectId === id),
                    ) || service.applicableSubjectIds[0];

              const checkoutUrl = `/checkout/${service.serviceId}?slot=${selectedSlot}&subject=${matchedSubject}`;

              return (
                <article
                  key={service.serviceId}
                  className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl p-5 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-3">
                    <div className="text-xs text-[var(--app-ink-soft)] flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span>{mappedSemester}</span>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3 h-3" aria-hidden="true" />
                        24h standard
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1">
                        <Zap className="w-3 h-3" aria-hidden="true" />
                        10–12h rush (1.75×)
                      </span>
                    </div>

                    <div>
                      <h2 className="text-lg font-bold text-[var(--app-ink-strong)]">
                        {service.title}
                      </h2>
                      <p className="mt-1 text-sm text-[var(--app-ink-muted)] leading-relaxed">
                        {service.summary}
                      </p>
                    </div>

                    <ul className="space-y-1.5">
                      {service.includes.map((line) => (
                        <li
                          key={line}
                          className="text-xs sm:text-sm text-[var(--app-ink)] flex items-start gap-2"
                        >
                          <Check
                            className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5"
                            aria-hidden="true"
                          />
                          <span>{line}</span>
                        </li>
                      ))}
                    </ul>

                    {/* EGD Included Topics & Review Scope */}
                    {service.includedTopics && service.includedTopics.length > 0 && (
                      <div className="rounded-xl bg-[var(--app-surface-subtle)] border border-[var(--app-border)] p-3 space-y-1.5 text-xs">
                        <div className="font-semibold text-[var(--app-ink-strong)]">
                          Included topics
                        </div>
                        <div className="text-[var(--app-ink-muted)] leading-relaxed">
                          {service.includedTopics.join(' · ')}
                        </div>
                        {service.reviewScope && (
                          <div className="text-[var(--app-ink-soft)] pt-1 border-t border-[var(--app-border)]">
                            <strong className="text-[var(--app-ink)]">
                              Review scope:
                            </strong>{' '}
                            {service.reviewScope}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Engineering Mechanics Standard vs Detailed comparison or Variants */}
                    {service.variants.length > 1 && (
                      <div className="rounded-xl bg-[var(--app-surface-subtle)] border border-[var(--app-border)] divide-y divide-[var(--app-border)] text-xs">
                        {service.variants.map((variant) => (
                          <div key={variant.variantId} className="p-2.5 space-y-0.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-[var(--app-ink-strong)]">
                                {variant.label}
                              </span>
                              <span className="font-mono font-semibold tabular-nums text-[var(--app-ink-strong)]">
                                {variant.priceCoins} coins
                              </span>
                            </div>
                            <p className="text-[var(--app-ink-muted)]">
                              {variant.summary}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Paper option summary */}
                    <div className="text-xs text-[var(--app-ink-soft)]">
                      {service.paperSpec.supported ? (
                        <span>
                          Paper: Student supplies paper (0 coins) or Platform-supplied{' '}
                          <strong className="text-[var(--app-ink)]">
                            +{service.paperSpec.platformPaperCoins} coins
                          </strong>{' '}
                          ({service.paperSpec.includedQuantityLabel} ·{' '}
                          {service.paperSpec.paperSizeLabel}).
                        </span>
                      ) : (
                        <span>
                          Format: {service.paperSpec.includedQuantityLabel} (
                          {service.paperSpec.paperSizeLabel}).
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="pt-4 border-t border-[var(--app-border)] flex items-center justify-between gap-3">
                    <div>
                      <div className="font-mono text-lg sm:text-xl font-semibold tabular-nums text-[var(--app-ink-strong)]">
                        {service.pricingMode === 'from' ? 'From ' : ''}
                        {formatCoins(service.baseCoins)}
                      </div>
                      <div className="text-xs text-[var(--app-ink-soft)]">
                        {service.pricingMode === 'from'
                          ? 'Official final quote shown before checkout'
                          : 'Paid in Smash Coins only (₹1 = 1 coin)'}
                      </div>
                    </div>

                    <Link
                      to={checkoutUrl}
                      className="min-h-[44px] px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                    >
                      <span>Configure</span>
                      <ArrowRight className="w-4 h-4" aria-hidden="true" />
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </AppShell>
  );
}
