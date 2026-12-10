import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Clock,
  Coins,
  MapPin,
  Play,
  ShieldCheck,
} from 'lucide-react';
import { SITE_CONFIG } from '../config/siteConfig';
import { SEED_CATALOG_SERVICES } from '../data/catalogSeed';
import { useAuth } from '../context/AuthContext';
import { GoogleSignInButton } from '../components/GoogleSignInButton';
import {
  clearIntroSeenInSession,
  IntroPreloader,
  shouldBypassIntro,
  type IntroExitReason,
} from '../components/IntroPreloader';
import { formatCoins } from '../components/StatusLabels';

const FEATURED_SERVICES = SEED_CATALOG_SERVICES.slice(0, 3);

export function LandingPage() {
  const {
    user,
    accessState,
    signingIn,
    redirectFallbackSuggested,
    authError,
    signInWithGoogle,
    signInWithGoogleRedirect,
  } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [showIntro, setShowIntro] = useState<boolean>(
    () => !shouldBypassIntro(location.pathname, location.search),
  );
  const [forceReplay, setForceReplay] = useState(false);
  const [lastExitReason, setLastExitReason] = useState<IntroExitReason | null>(
    null,
  );

  // Returning signed-in students go straight to dashboard (or enrollment status if not yet approved)
  useEffect(() => {
    if (accessState === 'approved') {
      navigate('/dashboard', { replace: true });
    } else if (
      accessState === 'needs_request' ||
      accessState === 'pending' ||
      accessState === 'rejected' ||
      accessState === 'suspended' ||
      accessState === 'ineligible'
    ) {
      navigate('/request-access', { replace: true });
    }
  }, [accessState, navigate]);

  const handleIntroComplete = useCallback((reason: IntroExitReason) => {
    setLastExitReason(reason);
    setShowIntro(false);
    setForceReplay(false);
  }, []);

  const handleReplayIntro = () => {
    clearIntroSeenInSession();
    setForceReplay(true);
    setShowIntro(true);
  };

  const handleGoogleSignIn = async () => {
    await signInWithGoogle();
  };

  return (
    <div
      className="min-h-dvh bg-[var(--app-bg)] text-[var(--app-ink)] flex flex-col"
      data-intro-exit={lastExitReason ?? 'initial'}
    >
      {/* Opening 3D MP4 preloader (runs only on "/" once per session when not signed in) */}
      {showIntro && !user && (
        <IntroPreloader
          onComplete={handleIntroComplete}
          forceReplay={forceReplay}
        />
      )}

      {/* Clean 3-zone Top Navigation Bar */}
      <header className="bg-[#081024] text-white border-b border-white/10 pt-safe">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4 sm:gap-8">
          <Link
            to="/"
            className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0 min-h-[44px] inline-flex items-center"
          >
            {SITE_CONFIG.brand.name}
          </Link>

          <nav
            aria-label="Landing navigation"
            className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-300"
          >
            <a
              href="#pricing"
              className="hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Pricing
            </a>
            <a
              href="#how-it-works"
              className="hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              How it works
            </a>
            <Link
              to="/request-access"
              className="hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Request access
            </Link>
            <Link
              to="/services"
              className="hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Services
            </Link>
            <Link
              to="/help"
              className="hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Help
            </Link>
          </nav>

          <div className="shrink-0">
            <button
              type="button"
              onClick={() => void handleGoogleSignIn()}
              disabled={signingIn}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
            >
              {signingIn ? 'Signing in…' : 'Sign in'}
            </button>
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <section className="bg-[#081024] text-white border-b border-[#132245]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-10 sm:py-16 lg:py-20 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
          <div className="lg:col-span-7 space-y-6">
            <p className="text-xs sm:text-sm font-medium text-indigo-300 tracking-wide">
              {SITE_CONFIG.brand.tagline}
            </p>

            <h1 className="text-[1.85rem] sm:text-4xl lg:text-[2.85rem] font-extrabold tracking-tight leading-[1.12] text-white">
              Journals, prints, and lab kits ready between lectures.
            </h1>

            <p className="text-sm sm:text-base text-slate-300 leading-relaxed max-w-xl">
              Built by seniors for TCET first-year students. Sign in with your
              verified personal <span className="font-mono text-indigo-200">@gmail.com</span>{' '}
              account, get approved via our FE enrollment list or request form,
              and earn {SITE_CONFIG.smashCoins.name} on every pickup.
            </p>

            {authError && (
              <div
                role="alert"
                className="text-sm text-rose-200 bg-rose-950/60 border border-rose-500/40 rounded-xl px-4 py-3 max-w-md space-y-2.5"
              >
                <p>{authError}</p>
                {redirectFallbackSuggested && (
                  <button
                    type="button"
                    onClick={() => void signInWithGoogleRedirect()}
                    className="min-h-[44px] px-3.5 py-2 rounded-lg bg-white text-[#081024] text-xs font-semibold cursor-pointer"
                  >
                    Continue with mobile redirect
                  </button>
                )}
              </div>
            )}

            <div className="flex flex-col sm:flex-row sm:items-center gap-3.5 pt-1">
              <GoogleSignInButton
                variant="light"
                loading={signingIn}
                onClick={() => void handleGoogleSignIn()}
              />
              <Link
                to="/request-access"
                className="min-h-[44px] px-4 py-2.5 text-sm font-medium text-indigo-200 hover:text-white inline-flex items-center justify-center sm:justify-start gap-1.5 transition-colors whitespace-nowrap"
              >
                <span>Request TCET enrollment access</span>
                <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
              </Link>
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-400 pt-2">
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-indigo-300" aria-hidden="true" />
                {SITE_CONFIG.support.pickupLocation}
              </span>
              <span aria-hidden="true" className="hidden sm:inline">
                ·
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-indigo-300" aria-hidden="true" />
                {SITE_CONFIG.support.deskHours}
              </span>
            </div>
          </div>

          {/* Right visual summary card with matching poster frame */}
          <div className="lg:col-span-5">
            <div className="rounded-2xl bg-[#0D1833] border border-[#1E3363] overflow-hidden">
              <div className="aspect-video w-full bg-[#060B1A] relative overflow-hidden">
                <img
                  src={SITE_CONFIG.media.introPosterSrc}
                  alt="TCET Desk 3D arcade intro preview"
                  referrerPolicy="no-referrer"
                  onError={(e) => {
                    e.currentTarget.style.display = 'none';
                  }}
                  className="w-full h-full object-contain"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#081024]/85 via-transparent to-transparent flex items-end justify-between p-4">
                  <div className="text-xs text-slate-200">
                    Student Desk · {SITE_CONFIG.domain.eventualDomain}
                  </div>
                  <button
                    type="button"
                    onClick={handleReplayIntro}
                    className="min-h-[44px] px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 backdrop-blur-sm text-white text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Play className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Watch intro</span>
                  </button>
                </div>
              </div>

              <div className="p-5 grid grid-cols-3 gap-3 border-t border-white/10 text-center">
                <div>
                  <div className="font-mono text-lg font-semibold tabular-nums text-white">
                    100
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    Coins from
                  </div>
                </div>
                <div className="border-x border-white/10 px-2">
                  <div className="font-mono text-lg font-semibold tabular-nums text-white">
                    24h / 12h
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    Std / Rush
                  </div>
                </div>
                <div>
                  <div className="font-mono text-lg font-semibold tabular-nums text-indigo-300">
                    ₹1 = 1
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    Smash Coin
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Transparent Pricing Preview */}
      <section
        id="pricing"
        className="max-w-6xl w-full mx-auto px-4 sm:px-6 py-12 sm:py-16"
      >
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 mb-7">
          <div>
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--app-ink-strong)]">
              Clear first-year pricing
            </h2>
            <p className="mt-1.5 text-sm sm:text-base text-[var(--app-ink-muted)]">
              Engineering Sciences &amp; Humanities offers priced in whole Smash
              Coins (₹1 = 1 Coin).
            </p>
          </div>
          <Link
            to="/services"
            className="min-h-[44px] inline-flex items-center gap-1.5 text-sm font-semibold text-indigo-600 dark:text-indigo-400 hover:opacity-80 whitespace-nowrap"
          >
            <span>See all first-year offers</span>
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </Link>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {FEATURED_SERVICES.map((service) => (
            <article
              key={service.serviceId}
              className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl p-5 flex flex-col justify-between gap-5"
            >
              <div className="space-y-2.5">
                <div className="text-xs text-[var(--app-ink-soft)] capitalize">
                  <span>{service.category.replace('_', ' ')}</span>
                  <span aria-hidden="true"> · </span>
                  <span>24h standard / 10–12h rush</span>
                </div>
                <h3 className="text-lg font-bold text-[var(--app-ink-strong)]">
                  {service.title}
                </h3>
                <p className="text-sm text-[var(--app-ink-muted)] leading-relaxed">
                  {service.summary}
                </p>
              </div>

              <div className="pt-4 border-t border-[var(--app-border)] flex items-end justify-between gap-3">
                <div>
                  <div className="font-mono text-2xl font-semibold tabular-nums text-[var(--app-ink-strong)]">
                    {service.pricingMode === 'from' ? 'From ' : ''}
                    {service.baseCoins}
                  </div>
                  <div className="text-xs text-[var(--app-ink-soft)] mt-0.5">
                    {formatCoins(service.baseCoins)}
                  </div>
                </div>
                <Link
                  to={`/checkout/${service.serviceId}`}
                  className="min-h-[44px] px-4 py-2.5 rounded-xl bg-[var(--app-surface-subtle)] hover:bg-indigo-600 text-[var(--app-ink-strong)] hover:text-white text-sm font-medium inline-flex items-center transition-colors whitespace-nowrap"
                >
                  Quote
                </Link>
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* How it works */}
      <section
        id="how-it-works"
        className="bg-[var(--app-surface)] border-y border-[var(--app-border)]"
      >
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-12 sm:py-16">
          <div className="max-w-xl mb-8">
            <h2 className="text-2xl font-bold tracking-tight text-[var(--app-ink-strong)]">
              Built for 15-minute lecture breaks
            </h2>
            <p className="mt-1.5 text-sm sm:text-base text-[var(--app-ink-muted)]">
              Reserve before entering campus, check live status on your phone,
              and collect without queuing.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 sm:gap-8">
            <div className="space-y-2">
              <div className="font-mono text-xs font-semibold text-indigo-600 dark:text-indigo-400">
                01
              </div>
              <h3 className="text-base font-bold text-[var(--app-ink-strong)]">
                Verify Gmail & FE enrollment
              </h3>
              <p className="text-sm text-[var(--app-ink-muted)] leading-relaxed">
                Sign in with your verified personal @gmail.com account.
                Allowlisted students enter immediately; others submit branch,
                semester, and division for quick coordinator approval.
              </p>
            </div>
            <div className="space-y-2">
              <div className="font-mono text-xs font-semibold text-indigo-600 dark:text-indigo-400">
                02
              </div>
              <h3 className="text-base font-bold text-[var(--app-ink-strong)]">
                Track readiness in My Orders
              </h3>
              <p className="text-sm text-[var(--app-ink-muted)] leading-relaxed">
                Our student volunteers verify sheets and binding. You see when
                your bundle moves from Preparing to Ready for pickup.
              </p>
            </div>
            <div className="space-y-2">
              <div className="font-mono text-xs font-semibold text-indigo-600 dark:text-indigo-400">
                03
              </div>
              <h3 className="text-base font-bold text-[var(--app-ink-strong)]">
                Collect & earn {SITE_CONFIG.smashCoins.name}
              </h3>
              <p className="text-sm text-[var(--app-ink-muted)] leading-relaxed">
                Pick up at {SITE_CONFIG.support.pickupLocation}. Every completed
                order adds {SITE_CONFIG.smashCoins.name} to your student wallet.
              </p>
            </div>
          </div>

          <div className="mt-8 pt-6 border-t border-[var(--app-border)] flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-[var(--app-ink-muted)]">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck
                className="w-4 h-4 text-indigo-600 dark:text-indigo-400"
                aria-hidden="true"
              />
              Independent student-run service — never asks for college ERP
              passwords
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Coins
                className="w-4 h-4 text-indigo-600 dark:text-indigo-400"
                aria-hidden="true"
              />
              1 Smash Coin = ₹{SITE_CONFIG.smashCoins.inrPerCoin} credit on
              eligible packs
            </span>
          </div>
        </div>
      </section>

      {/* Quiet Footer */}
      <footer className="mt-auto bg-[var(--app-bg)] text-[var(--app-ink-muted)] pb-safe">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs">
          <div className="space-y-1 max-w-lg">
            <div className="font-semibold text-[var(--app-ink-strong)]">
              {SITE_CONFIG.brand.name} · {SITE_CONFIG.domain.eventualDomain}
            </div>
            <p className="leading-relaxed">{SITE_CONFIG.brand.disclaimer}</p>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 shrink-0">
            <a
              href={`mailto:${SITE_CONFIG.support.email}`}
              className="hover:text-[var(--app-ink-strong)] underline"
            >
              {SITE_CONFIG.support.email}
            </a>
            <Link
              to="/request-access"
              className="hover:text-[var(--app-ink-strong)]"
            >
              Request access
            </Link>
            <Link
              to="/help"
              className="hover:text-[var(--app-ink-strong)]"
            >
              Help &amp; policies
            </Link>
            <button
              type="button"
              onClick={handleReplayIntro}
              className="hover:text-[var(--app-ink-strong)] underline cursor-pointer"
            >
              Replay intro
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
