import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  BookOpen,
  Clock,
  Coins,
  HelpCircle,
  LifeBuoy,
  MapPin,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react';
import { SITE_CONFIG } from '../config/siteConfig';
import {
  SEED_CATALOG_CONFIG,
  SEED_CATALOG_SERVICES,
  SEED_CATALOG_SUBJECTS,
} from '../data/catalogSeed';
import { useAuth } from '../context/AuthContext';
import { fetchCatalogData } from '../lib/firestoreService';
import { calculateQuoteMath } from '../lib/pricingEngine';
import type { CatalogBatchConfig, CatalogService, CatalogSubject } from '../types/models';
import { AppShell } from '../components/AppShell';
import { formatCoins, formatInr } from '../components/StatusLabels';

type HelpTopicId =
  | 'gmail'
  | 'coins'
  | 'scope'
  | 'timers'
  | 'pickup'
  | 'cancel'
  | 'support';

const TOPICS: { id: HelpTopicId; label: string; icon: typeof HelpCircle }[] = [
  { id: 'gmail', label: 'Gmail Approval', icon: ShieldCheck },
  { id: 'coins', label: 'Smash Coins', icon: Coins },
  { id: 'scope', label: 'Service Scope', icon: BookOpen },
  { id: 'timers', label: 'Delivery Timers', icon: Clock },
  { id: 'pickup', label: 'Campus Pickup', icon: MapPin },
  { id: 'cancel', label: 'Cancellations', icon: RotateCcw },
  { id: 'support', label: 'Support', icon: LifeBuoy },
];

export function HelpPage() {
  const { accessState } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();

  const initialTopic = (searchParams.get('topic') as HelpTopicId) || 'gmail';
  const [activeTopic, setActiveTopic] = useState<HelpTopicId>(
    TOPICS.some((t) => t.id === initialTopic) ? initialTopic : 'gmail',
  );

  const [config, setConfig] = useState<CatalogBatchConfig>(SEED_CATALOG_CONFIG);
  const [subjects, setSubjects] = useState<CatalogSubject[]>(SEED_CATALOG_SUBJECTS);
  const [services, setServices] = useState<CatalogService[]>(SEED_CATALOG_SERVICES);

  useEffect(() => {
    const paramTopic = searchParams.get('topic') as HelpTopicId | null;
    if (paramTopic && TOPICS.some((t) => t.id === paramTopic)) {
      setActiveTopic(paramTopic);
    }
  }, [searchParams]);

  // Share the exact same Firestore catalog definitions as Services & Checkout
  useEffect(() => {
    if (accessState !== 'approved') return;
    let mounted = true;
    fetchCatalogData(false)
      .then((bundle) => {
        if (!mounted) return;
        setConfig(bundle.config);
        setSubjects(bundle.subjects);
        setServices(bundle.services);
      })
      .catch(() => {
        // Seed defaults remain active
      });
    return () => {
      mounted = false;
    };
  }, [accessState]);

  // Compute live rush pricing example using the exact shared calculateQuoteMath engine
  const rushExample = useMemo(() => {
    const emService = services.find((s) => s.serviceId === 'engineering-mechanics');
    const emSubject = subjects.find((s) => s.subjectId === 'em');
    if (!emService || !emSubject) return null;
    try {
      return calculateQuoteMath({
        service: emService,
        subject: emSubject,
        config: {
          ...config,
          capacity: { ...config.capacity, rushEnabled: true, rushSlotsRemaining: 1 },
        },
        slot: 'chemistry',
        variantId: 'em-standard',
        deliveryTier: 'rush',
        paperOption: 'platform_supplied',
      });
    } catch {
      return null;
    }
  }, [services, subjects, config]);

  const handleSelectTopic = (topicId: HelpTopicId) => {
    setActiveTopic(topicId);
    setSearchParams({ topic: topicId }, { replace: true });
  };

  const content = (
    <div className="max-w-2xl mx-auto space-y-5">
      {/* Compact Horizontal Topic Switcher (320px+ friendly, 44px touch targets) */}
      <div
        role="tablist"
        aria-label="Help topics"
        className="flex items-center gap-1.5 overflow-x-auto pb-1.5"
      >
        {TOPICS.map(({ id, label, icon: Icon }) => {
          const active = activeTopic === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => handleSelectTopic(id)}
              className={`min-h-[44px] px-3 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                active
                  ? 'bg-indigo-600 text-white'
                  : 'bg-[var(--app-surface)] border border-[var(--app-border)] text-[var(--app-ink-muted)] hover:text-[var(--app-ink-strong)]'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{label}</span>
            </button>
          );
        })}
      </div>

      {/* Topic Card */}
      <section className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl p-5 space-y-4">
        {activeTopic === 'gmail' && (
          <>
            <h2 className="text-base font-bold text-[var(--app-ink-strong)]">
              Gmail Sign-In &amp; Invite-Only Pilot Approval
            </h2>
            <div className="space-y-3 text-sm text-[var(--app-ink-muted)] leading-relaxed">
              <p>
                ILLEGAL TCETIANS is an independent student-run pilot for First-Year
                Engineering students. Sign in with your verified TCET{' '}
                <span className="font-mono text-xs text-[var(--app-ink-strong)]">
                  @tcetmumbai.in
                </span>{' '}
                account to prove account ownership.
              </p>
              <ul className="list-disc pl-5 space-y-1.5 text-xs sm:text-sm">
                <li>
                  <strong className="text-[var(--app-ink-strong)]">
                    Pre-approved allowlist:
                  </strong>{' '}
                  Invited pilot Gmail addresses enter the dashboard immediately.
                </li>
                <li>
                  <strong className="text-[var(--app-ink-strong)]">
                    Access request:
                  </strong>{' '}
                  Submit your branch, semester (Sem 1 or Sem 2), and FE division
                  for quick coordinator approval.
                </li>
                <li>
                  <strong className="text-[var(--app-ink-strong)]">
                    Suspension enforcement:
                  </strong>{' '}
                  If an account is suspended by a coordinator, active sessions
                  are blocked immediately across both Firestore rules and backend
                  actions.
                </li>
              </ul>
            </div>
          </>
        )}

        {activeTopic === 'coins' && (
          <>
            <h2 className="text-base font-bold text-[var(--app-ink-strong)]">
              Smash Coins Wallet (₹1 = 1 Whole Coin)
            </h2>
            <div className="space-y-3 text-sm text-[var(--app-ink-muted)] leading-relaxed">
              <p>
                Every ₹1 topped up via Cashfree UPI hosted checkout credits
                exactly <strong className="text-[var(--app-ink-strong)]">1 whole Smash Coin</strong>.
                Current top-up limits are{' '}
                <span className="font-mono text-[var(--app-ink-strong)]">
                  {formatInr(config.walletPolicy.minTopupInr)}
                </span>{' '}
                to{' '}
                <span className="font-mono text-[var(--app-ink-strong)]">
                  {formatInr(config.walletPolicy.maxTopupInr)}
                </span>{' '}
                (presets: ₹100, ₹200, ₹500, or custom whole rupees).
              </p>
              <ul className="list-disc pl-5 space-y-1.5 text-xs sm:text-sm">
                <li>
                  <strong className="text-[var(--app-ink-strong)]">
                    Closed-loop credits:
                  </strong>{' '}
                  Account-bound for ILLEGAL TCETIANS services only. Transfers,
                  cash-out, and third-party spending are not supported.
                </li>
                <li>
                  <strong className="text-[var(--app-ink-strong)]">
                    Server-verified crediting:
                  </strong>{' '}
                  Returning from Cashfree is UI feedback only; coins are
                  credited once our backend verifies the Cashfree webhook or
                  payment status.
                </li>
                <li>
                  <strong className="text-[var(--app-ink-strong)]">
                    Draft preservation:
                  </strong>{' '}
                  Entering Wallet from Checkout due to low balance preserves
                  your exact quote and brings you back to confirm.
                </li>
              </ul>
            </div>
          </>
        )}

        {activeTopic === 'scope' && (
          <>
            <h2 className="text-base font-bold text-[var(--app-ink-strong)]">
              First-Year Service Scope &amp; Live Catalog Rates
            </h2>
            <p className="text-xs sm:text-sm text-[var(--app-ink-muted)]">
              {config.departmentName} · AY {config.academicYear} · Physics slot (
              {config.slotSemesterMapping.physics}) &amp; Chemistry slot (
              {config.slotSemesterMapping.chemistry}). Limits: up to{' '}
              <span className="font-mono text-[var(--app-ink-strong)]">
                {config.scopeLimits?.maxPagesPerOrder ?? 200}
              </span>{' '}
              pages per print order.
            </p>
            <div className="divide-y divide-[var(--app-border)] border border-[var(--app-border)] rounded-xl">
              {services.map((svc) => (
                <div key={svc.serviceId} className="p-3.5 space-y-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-sm font-bold text-[var(--app-ink-strong)]">
                      {svc.title}
                    </span>
                    <span className="font-mono text-xs font-semibold text-indigo-700 dark:text-indigo-300 shrink-0">
                      {svc.pricingMode === 'from' ? 'From ' : ''}
                      {formatCoins(svc.baseCoins)}
                    </span>
                  </div>
                  <p className="text-xs text-[var(--app-ink-muted)] leading-relaxed">
                    {svc.summary}
                  </p>
                  <p className="text-[11px] text-[var(--app-ink-soft)]">
                    Paper:{' '}
                    {svc.paperSpec.supported
                      ? `Student supplies (0) or Platform supplies (+${svc.paperSpec.platformPaperCoins} coins · ${svc.paperSpec.includedQuantityLabel}, ${svc.paperSpec.paperSizeLabel})`
                      : `${svc.paperSpec.includedQuantityLabel} (${svc.paperSpec.paperSizeLabel})`}
                  </p>
                </div>
              ))}
            </div>
          </>
        )}

        {activeTopic === 'timers' && (
          <>
            <h2 className="text-base font-bold text-[var(--app-ink-strong)]">
              Delivery Timers &amp; Rush Formula (Asia/Kolkata)
            </h2>
            <div className="space-y-3 text-xs sm:text-sm text-[var(--app-ink-muted)] leading-relaxed">
              <p>
                All due dates and times are calculated and displayed strictly in{' '}
                <strong className="text-[var(--app-ink-strong)]">
                  Asia/Kolkata (IST)
                </strong>
                .
              </p>
              <ul className="list-disc pl-5 space-y-1.5">
                <li>
                  <strong className="text-[var(--app-ink-strong)]">
                    Standard ({config.capacity.standardHours}h):
                  </strong>{' '}
                  1× service coins.
                </li>
                <li>
                  <strong className="text-[var(--app-ink-strong)]">
                    Rush ({config.capacity.rushMinHours}–
                    {config.capacity.rushMaxHours}h):
                  </strong>{' '}
                  {config.capacity.rushMultiplier}× service coins rounded to a
                  whole coin <em>before</em> adding platform paper.
                  {rushExample && (
                    <>
                      {' '}
                      Example: Engineering Mechanics Standard (
                      <span className="font-mono">
                        {rushExample.baseServiceCoins} ×{' '}
                        {rushExample.rushMultiplierApplied} +{' '}
                        {rushExample.paperCoins} = {rushExample.totalCoins}
                      </span>{' '}
                      Smash Coins). Rush turns off automatically when capacity
                      reaches 0.
                    </>
                  )}
                </li>
                <li>
                  <strong className="text-[var(--app-ink-strong)]">
                    Digital or platform-supplied paper:
                  </strong>{' '}
                  Clock starts immediately when the coordinator confirms your
                  order.
                </li>
                <li>
                  <strong className="text-[var(--app-ink-strong)]">
                    Student-supplied paper:
                  </strong>{' '}
                  Order moves to <em>Awaiting Paper</em> on confirmation; the
                  clock starts only after both confirmation and recorded paper
                  handover at Gate 2 desk.
                </li>
              </ul>
            </div>
          </>
        )}

        {activeTopic === 'pickup' && (
          <>
            <h2 className="text-base font-bold text-[var(--app-ink-strong)]">
              Campus Pickup &amp; Paper Handover
            </h2>
            <div className="space-y-2.5 text-xs sm:text-sm text-[var(--app-ink-muted)] leading-relaxed">
              <p>
                <strong className="text-[var(--app-ink-strong)]">
                  Location:
                </strong>{' '}
                {SITE_CONFIG.support.pickupLocation}
              </p>
              <p>
                <strong className="text-[var(--app-ink-strong)]">Hours:</strong>{' '}
                {SITE_CONFIG.support.deskHours}
              </p>
              <p>
                Show your <strong className="text-[var(--app-ink-strong)]">Order ID</strong>{' '}
                in <em>My Orders</em> along with your FE division and roll
                number. For student-supplied paper orders, hand over your blank
                sheets at the same desk so the coordinator can record handover
                and start your delivery clock.
              </p>
            </div>
          </>
        )}

        {activeTopic === 'cancel' && (
          <>
            <h2 className="text-base font-bold text-[var(--app-ink-strong)]">
              Cancellations &amp; One-Time Coin Reversals
            </h2>
            <div className="space-y-2.5 text-xs sm:text-sm text-[var(--app-ink-muted)] leading-relaxed">
              <p>
                Students can cancel directly from <em>My Orders</em> while an
                order is in <strong className="text-[var(--app-ink-strong)]">Requested</strong> or{' '}
                <strong className="text-[var(--app-ink-strong)]">Awaiting Paper</strong>.
              </p>
              <p>
                Whenever an order is cancelled or rejected in an eligible state,
                our server reverses the exact debited Smash Coins{' '}
                <strong className="text-[var(--app-ink-strong)]">
                  automatically and exactly once
                </strong>{' '}
                back into your wallet ledger. Once work is Ready or Collected,
                orders can no longer be cancelled.
              </p>
            </div>
          </>
        )}

        {activeTopic === 'support' && (
          <>
            <h2 className="text-base font-bold text-[var(--app-ink-strong)]">
              Student Support &amp; Pilot Helpdesk
            </h2>
            <div className="space-y-2.5 text-xs sm:text-sm text-[var(--app-ink-muted)] leading-relaxed">
              <p>
                <strong className="text-[var(--app-ink-strong)]">Email:</strong>{' '}
                <a
                  href={`mailto:${SITE_CONFIG.support.email}`}
                  className="text-indigo-600 dark:text-indigo-400 underline"
                >
                  {SITE_CONFIG.support.email}
                </a>
              </p>
              <p>
                <strong className="text-[var(--app-ink-strong)]">
                  Helpdesk:
                </strong>{' '}
                {SITE_CONFIG.support.whatsappLabel}
              </p>
              <p>
                <strong className="text-[var(--app-ink-strong)]">
                  Desk &amp; Hours:
                </strong>{' '}
                {SITE_CONFIG.support.pickupLocation} ·{' '}
                {SITE_CONFIG.support.deskHours}
              </p>
              <p className="text-xs text-[var(--app-ink-soft)] pt-2 border-t border-[var(--app-border)]">
                {SITE_CONFIG.brand.disclaimer}
              </p>
            </div>
          </>
        )}
      </section>
    </div>
  );

  if (accessState === 'approved') {
    return (
      <AppShell
        title="Help & Pilot Guide"
        subtitle="Compact guide to Gmail approval, Smash Coins, service scope, timers, pickup, and support."
      >
        {content}
      </AppShell>
    );
  }

  return (
    <div className="min-h-dvh bg-[var(--app-bg)] text-[var(--app-ink)] flex flex-col">
      <header className="bg-[var(--app-chrome-bg)] text-white border-b border-[var(--app-chrome-border)] pt-safe">
        <div className="max-w-2xl mx-auto px-4 h-14 flex items-center justify-between gap-3">
          <Link
            to="/"
            className="min-h-[44px] inline-flex items-center gap-1.5 text-sm font-semibold text-white"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span>{SITE_CONFIG.brand.name}</span>
          </Link>
          <span className="text-xs text-indigo-200 font-medium">
            Pilot Help
          </span>
        </div>
      </header>
      <main className="flex-1 w-full px-4 py-6 pb-safe">{content}</main>
    </div>
  );
}
