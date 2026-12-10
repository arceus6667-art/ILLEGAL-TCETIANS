import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowLeft,
  ArrowUpRight,
  CheckCircle2,
  Coins,
  ExternalLink,
  FlaskConical,
  Loader2,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Smartphone,
  Wallet,
} from 'lucide-react';
import { SITE_CONFIG } from '../config/siteConfig';
import { SEED_CATALOG_CONFIG } from '../data/catalogSeed';
import { useAuth } from '../context/AuthContext';
import { launchCashfreeHostedCheckout } from '../lib/cashfreeClient';
import {
  createCashfreeTopup,
  fetchCatalogData,
  fetchUserCoinTransactions,
  fetchUserTopupIntents,
  grantEmulatorCoinFixtureRemote,
  recheckCashfreeTopup,
  subscribeWallet,
} from '../lib/firestoreService';
import {
  generateIdempotencyKey,
  loadCheckoutDraft,
} from '../lib/pricingEngine';
import type {
  CatalogBatchConfig,
  CheckoutDraft,
  CoinTransactionRecord,
  PaymentEnvironment,
  TopupIntentRecord,
  TopupIntentStatus,
  WalletRecord,
} from '../types/models';
import { AppShell } from '../components/AppShell';
import {
  formatCoins,
  formatInr,
  formatShortDate,
  TopupStatusLabel,
} from '../components/StatusLabels';

const PRESET_TOPUP_INR = [100, 200, 500] as const;

type MobileTopupUiState =
  | 'idle'
  | 'creating'
  | 'payment_opened'
  | 'pending_verification'
  | 'credited'
  | 'failed'
  | 'cancelled';

export function SmashCoinsPage() {
  const { user, privateProfile, refreshProfile } = useAuth();
  const [searchParams] = useSearchParams();

  const [config, setConfig] = useState<CatalogBatchConfig>(SEED_CATALOG_CONFIG);
  const [wallet, setWallet] = useState<WalletRecord | null>(null);
  const [topups, setTopups] = useState<TopupIntentRecord[]>([]);
  const [transactions, setTransactions] = useState<CoinTransactionRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const [savedDraft] = useState<CheckoutDraft | null>(() => loadCheckoutDraft());
  const neededCoinsParam = Number(searchParams.get('need') || 0);
  const cameFromCheckout = searchParams.get('from') === 'checkout';

  const [selectedPreset, setSelectedPreset] = useState<number | 'custom'>(() => {
    if (neededCoinsParam >= 100 && neededCoinsParam <= 200) return 200;
    if (neededCoinsParam > 200 && neededCoinsParam <= 500) return 500;
    if (neededCoinsParam > 500) return 'custom';
    return 200;
  });
  const [customAmountStr, setCustomAmountStr] = useState<string>(() =>
    neededCoinsParam > 0
      ? String(Math.max(50, Math.ceil(neededCoinsParam)))
      : '200',
  );
  const [customerPhone, setCustomerPhone] = useState<string>('');
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() =>
    generateIdempotencyKey('TOPUP'),
  );

  const [uiState, setUiState] = useState<MobileTopupUiState>('idle');
  const [activeTopupOrderId, setActiveTopupOrderId] = useState<string | null>(
    null,
  );
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [recheckingId, setRecheckingId] = useState<string | null>(null);
  const [emulatorGranting, setEmulatorGranting] = useState(false);

  const minTopup = config.walletPolicy.minTopupInr;
  const maxTopup = config.walletPolicy.maxTopupInr;
  const activeEnv: PaymentEnvironment = config.walletPolicy.livePaymentsEnabled
    ? 'production'
    : 'sandbox';

  useEffect(() => {
    if (privateProfile?.phone && !customerPhone) {
      const digits = privateProfile.phone.replace(/\D/g, '').slice(-10);
      if (digits.length === 10) {
        setCustomerPhone(digits);
      }
    }
  }, [privateProfile, customerPhone]);

  const loadWalletHistory = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const [catalogBundle, userTopups, userTxs] = await Promise.all([
        fetchCatalogData(false),
        fetchUserTopupIntents(user.uid),
        fetchUserCoinTransactions(user.uid),
      ]);
      setConfig(catalogBundle.config);
      setTopups(userTopups);
      setTransactions(userTxs);
    } catch (err) {
      console.error('Wallet load failed:', err);
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    if (!user) return;
    const unsub = subscribeWallet(user.uid, (nextWallet) => {
      setWallet(nextWallet);
    });
    void loadWalletHistory();
    return unsub;
  }, [user, loadWalletHistory]);

  const parsedAmountInr = useMemo(() => {
    if (selectedPreset !== 'custom') return selectedPreset;
    const n = Number(customAmountStr.trim());
    if (!Number.isFinite(n) || !Number.isInteger(n)) return NaN;
    return n;
  }, [selectedPreset, customAmountStr]);

  const amountValidationError = useMemo(() => {
    if (!Number.isInteger(parsedAmountInr)) {
      return 'Enter a whole-rupee amount (no paise).';
    }
    if (parsedAmountInr < minTopup || parsedAmountInr > maxTopup) {
      return `Top-up must be between ${formatInr(minTopup)} and ${formatInr(maxTopup)}.`;
    }
    return null;
  }, [parsedAmountInr, minTopup, maxTopup]);

  const cleanedPhone = customerPhone.replace(/\D/g, '');
  const isPhoneValid = /^[6-9]\d{9}$/.test(cleanedPhone);

  const handleStartTopup = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setErrorMsg(null);
    setStatusMessage(null);

    if (amountValidationError) {
      setErrorMsg(amountValidationError);
      return;
    }
    if (!isPhoneValid) {
      setErrorMsg(
        'Enter a valid 10-digit Indian mobile number (required by Cashfree checkout API).',
      );
      return;
    }

    setUiState('creating');
    try {
      const intent = await createCashfreeTopup({
        amountInr: parsedAmountInr,
        customerPhone: cleanedPhone,
        idempotencyKey,
        environment: activeEnv,
        sourceCheckoutDraftId: savedDraft?.draftId ?? null,
      });

      setActiveTopupOrderId(intent.topupOrderId);
      setUiState('payment_opened');
      setStatusMessage(
        `Cashfree ${intent.environment} checkout opened for ${formatInr(parsedAmountInr)} (${formatCoins(intent.expectedCoins)}).`,
      );
      setIdempotencyKey(generateIdempotencyKey('TOPUP'));

      const result = await launchCashfreeHostedCheckout({
        paymentSessionId: intent.paymentSessionId,
        environment: intent.environment,
      });

      if (result.outcome === 'error') {
        setUiState('failed');
        setErrorMsg(
          result.message ||
            'Could not open Cashfree checkout. You can safely recheck status below.',
        );
      } else if (result.outcome === 'closed') {
        setUiState('pending_verification');
        setStatusMessage(
          'Checkout closed. Checking payment status with our server…',
        );
        await handleRecheckStatus(intent.topupOrderId);
      }
      // If redirected, Cashfree navigates to /wallet/return?order_id=...
    } catch (err) {
      setUiState('failed');
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Could not start top-up. Ensure Cloud Functions and Cashfree sandbox secrets are configured.',
      );
    }
  };

  const handleRecheckStatus = async (topupOrderId: string) => {
    setRecheckingId(topupOrderId);
    setErrorMsg(null);
    try {
      const res = await recheckCashfreeTopup(topupOrderId);
      const nextStatus: TopupIntentStatus = res.status;
      if (nextStatus === 'credited') {
        setUiState('credited');
        setStatusMessage(
          `Verified and credited ${formatCoins(res.creditedCoins)}. New balance: ${formatCoins(res.balanceAfter ?? wallet?.balanceCoins ?? 0)}.`,
        );
        await Promise.all([loadWalletHistory(), refreshProfile()]);
      } else if (nextStatus === 'failed') {
        setUiState('failed');
        setStatusMessage(
          res.reason || 'Payment failed at gateway. Zero Smash Coins were credited.',
        );
        await loadWalletHistory();
      } else if (nextStatus === 'cancelled') {
        setUiState('cancelled');
        setStatusMessage(
          res.reason || 'Payment was cancelled. Zero Smash Coins were credited.',
        );
        await loadWalletHistory();
      } else {
        setUiState('pending_verification');
        setStatusMessage(
          res.reason ||
            'Payment is still pending confirmation from Cashfree. Tap Recheck again in a few seconds.',
        );
        await loadWalletHistory();
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Could not verify top-up status right now.',
      );
    } finally {
      setRecheckingId(null);
    }
  };

  const handleEmulatorFixture = async (coins: number) => {
    setEmulatorGranting(true);
    setErrorMsg(null);
    try {
      const res = await grantEmulatorCoinFixtureRemote(coins);
      setUiState('credited');
      setStatusMessage(
        `Emulator fixture credited +${coins} Smash Coins (${res.txId}). Balance: ${res.balanceAfter} coins.`,
      );
      await Promise.all([loadWalletHistory(), refreshProfile()]);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Emulator fixture is only available when running against the local Firebase Emulator Suite.',
      );
    } finally {
      setEmulatorGranting(false);
    }
  };

  const balanceCoins = wallet?.balanceCoins ?? 0;

  return (
    <AppShell
      title="Smash Coins Wallet"
      subtitle="₹1 = 1 whole Smash Coin · Account-bound credits for ILLEGAL TCETIANS services only."
      action={
        <button
          type="button"
          onClick={() => void loadWalletHistory()}
          className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[var(--app-surface)] border border-[var(--app-border)] text-xs sm:text-sm font-medium text-[var(--app-ink-strong)] inline-flex items-center gap-1.5 hover:border-indigo-400 cursor-pointer"
        >
          <RefreshCw className="w-4 h-4" aria-hidden="true" />
          <span>Refresh</span>
        </button>
      }
    >
      <div className="max-w-xl mx-auto space-y-5">
        {/* Preserved Checkout Draft Banner */}
        {savedDraft && (
          <section className="rounded-2xl bg-indigo-50/70 dark:bg-indigo-950/35 border border-indigo-200 dark:border-indigo-800/70 p-4 space-y-2.5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-xs font-semibold text-indigo-800 dark:text-indigo-200">
                  {cameFromCheckout
                    ? 'Checkout draft preserved'
                    : 'Saved checkout draft ready'}
                </p>
                <p className="text-xs text-indigo-900/80 dark:text-indigo-200/85 mt-0.5 leading-relaxed">
                  {savedDraft.quote?.serviceTitle || savedDraft.serviceId} ·{' '}
                  {savedDraft.quote?.subjectName || savedDraft.subjectId} (
                  {savedDraft.deliveryTier === 'rush' ? 'Rush' : 'Standard'})
                  {neededCoinsParam > 0 && balanceCoins < neededCoinsParam && (
                    <>
                      {' · '}Need{' '}
                      <span className="font-mono font-semibold">
                        {neededCoinsParam}
                      </span>{' '}
                      more coins.
                    </>
                  )}
                </p>
              </div>
            </div>
            <Link
              to="/checkout?resume=1"
              className="min-h-[44px] px-4 py-2 rounded-xl bg-[var(--app-accent)] hover:bg-[var(--app-accent-hover)] text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5"
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              <span>Return to saved quote</span>
            </Link>
          </section>
        )}

        {/* Balance Card */}
        <section className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl p-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <span className="text-xs font-medium text-[var(--app-ink-soft)] inline-flex items-center gap-1.5">
                <Wallet className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                Available balance
              </span>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="font-mono text-3xl sm:text-4xl font-bold tabular-nums text-[var(--app-ink-strong)]">
                  {balanceCoins.toLocaleString('en-IN')}
                </span>
                <span className="text-sm font-medium text-[var(--app-ink-muted)]">
                  Smash Coins
                </span>
              </div>
              <p className="text-xs text-[var(--app-ink-muted)] mt-1">
                ₹1 = 1 whole Smash Coin · Equivalent to {formatInr(balanceCoins)}{' '}
                in portal service credit
              </p>
            </div>
            <span className="text-[11px] font-mono font-semibold uppercase tracking-wide px-2.5 py-1 rounded-lg bg-[var(--app-surface-subtle)] border border-[var(--app-border)] text-[var(--app-ink-muted)]">
              {activeEnv}
            </span>
          </div>

          <div className="grid grid-cols-3 gap-2.5 pt-3 border-t border-[var(--app-border)] text-xs">
            <div>
              <div className="text-[var(--app-ink-soft)]">Top-ups</div>
              <div className="font-mono font-semibold tabular-nums text-[var(--app-ink-strong)] mt-0.5">
                +{(wallet?.lifetimeTopupCoins ?? 0).toLocaleString('en-IN')}
              </div>
            </div>
            <div>
              <div className="text-[var(--app-ink-soft)]">Spent</div>
              <div className="font-mono font-semibold tabular-nums text-[var(--app-ink-strong)] mt-0.5">
                -{(wallet?.lifetimeSpentCoins ?? 0).toLocaleString('en-IN')}
              </div>
            </div>
            <div>
              <div className="text-[var(--app-ink-soft)]">Refunded</div>
              <div className="font-mono font-semibold tabular-nums text-[var(--app-ink-strong)] mt-0.5">
                +{(wallet?.lifetimeRefundedCoins ?? 0).toLocaleString('en-IN')}
              </div>
            </div>
          </div>

          <div className="rounded-xl bg-[var(--app-surface-subtle)] border border-[var(--app-border)] p-3 text-xs text-[var(--app-ink-muted)] leading-relaxed flex items-start gap-2">
            <ShieldCheck className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
            <span>
              Closed-loop student credits: Smash Coins are account-bound and can
              only be spent on ILLEGAL TCETIANS services. Transfers, cash-out, and
              third-party spending are not supported.
            </span>
          </div>
        </section>

        {/* Active Mobile Payment State Banner */}
        {uiState !== 'idle' && (
          <section
            role="status"
            className={`rounded-2xl border p-4 space-y-2.5 ${
              uiState === 'credited'
                ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/70 text-emerald-900 dark:text-emerald-200'
                : uiState === 'failed' || uiState === 'cancelled'
                  ? 'bg-rose-50/70 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800/70 text-rose-900 dark:text-rose-200'
                  : 'bg-indigo-50/70 dark:bg-indigo-950/30 border-indigo-200 dark:border-indigo-800/70 text-indigo-900 dark:text-indigo-200'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wide inline-flex items-center gap-1.5">
                {uiState === 'creating' ||
                uiState === 'payment_opened' ||
                uiState === 'pending_verification' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : uiState === 'credited' ? (
                  <CheckCircle2 className="w-3.5 h-3.5" />
                ) : (
                  <AlertCircle className="w-3.5 h-3.5" />
                )}
                {uiState === 'creating' && 'Creating Cashfree session'}
                {uiState === 'payment_opened' && 'Payment opened'}
                {uiState === 'pending_verification' && 'Pending server verification'}
                {uiState === 'credited' && 'Smash Coins credited'}
                {uiState === 'failed' && 'Payment failed'}
                {uiState === 'cancelled' && 'Payment cancelled'}
              </span>
              {activeTopupOrderId && (
                <span className="font-mono text-[11px] opacity-80">
                  {activeTopupOrderId}
                </span>
              )}
            </div>
            {statusMessage && (
              <p className="text-xs leading-relaxed">{statusMessage}</p>
            )}
            {activeTopupOrderId &&
              (uiState === 'payment_opened' ||
                uiState === 'pending_verification' ||
                uiState === 'failed') && (
                <button
                  type="button"
                  disabled={recheckingId === activeTopupOrderId}
                  onClick={() => void handleRecheckStatus(activeTopupOrderId)}
                  className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[var(--app-surface)] border border-[var(--app-border)] text-xs font-semibold text-[var(--app-ink-strong)] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${
                      recheckingId === activeTopupOrderId ? 'animate-spin' : ''
                    }`}
                  />
                  <span>Recheck status with server</span>
                </button>
              )}
          </section>
        )}

        {/* Top-Up Form (Cashfree Hosted Checkout + UPI) */}
        <form
          onSubmit={handleStartTopup}
          className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl p-5 space-y-4"
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-[var(--app-ink-strong)]">
                Add Smash Coins via UPI / Cashfree
              </h2>
              <p className="text-xs text-[var(--app-ink-muted)] mt-0.5">
                Hosted checkout with UPI enabled · Whole rupees only ({formatInr(minTopup)}–
                {formatInr(maxTopup)})
              </p>
            </div>
            <Coins className="w-5 h-5 text-indigo-600 dark:text-indigo-400 shrink-0" />
          </div>

          {/* Preset Amount Choices */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {PRESET_TOPUP_INR.map((amount) => {
              const active = selectedPreset === amount;
              return (
                <button
                  key={amount}
                  type="button"
                  onClick={() => {
                    setSelectedPreset(amount);
                    setCustomAmountStr(String(amount));
                    setErrorMsg(null);
                  }}
                  className={`min-h-[48px] px-3 py-2 rounded-xl border text-sm font-mono font-semibold transition-colors cursor-pointer ${
                    active
                      ? 'bg-indigo-600 border-indigo-600 text-white'
                      : 'bg-[var(--app-surface-subtle)] border-[var(--app-border)] text-[var(--app-ink-strong)] hover:border-indigo-400'
                  }`}
                >
                  ₹{amount}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => {
                setSelectedPreset('custom');
                setErrorMsg(null);
              }}
              className={`min-h-[48px] px-3 py-2 rounded-xl border text-sm font-semibold transition-colors cursor-pointer ${
                selectedPreset === 'custom'
                  ? 'bg-indigo-600 border-indigo-600 text-white'
                  : 'bg-[var(--app-surface-subtle)] border-[var(--app-border)] text-[var(--app-ink-strong)] hover:border-indigo-400'
              }`}
            >
              Custom
            </button>
          </div>

          {selectedPreset === 'custom' && (
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-[var(--app-ink-muted)]">
                Custom whole-rupee amount ({formatInr(minTopup)} to{' '}
                {formatInr(maxTopup)})
              </span>
              <input
                type="number"
                inputMode="numeric"
                step={1}
                min={minTopup}
                max={maxTopup}
                value={customAmountStr}
                onChange={(e) => setCustomAmountStr(e.target.value)}
                placeholder="e.g. 350"
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-[var(--app-border-strong)] bg-[var(--app-input-bg)] font-mono text-sm text-[var(--app-ink-strong)]"
              />
            </label>
          )}

          {/* Customer phone (required by Cashfree Orders API v2025-01-01) */}
          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-[var(--app-ink-muted)] inline-flex items-center gap-1.5">
              <Smartphone className="w-3.5 h-3.5" aria-hidden="true" />
              10-digit Indian mobile number (required by Cashfree checkout)
            </span>
            <input
              type="tel"
              inputMode="numeric"
              maxLength={10}
              required
              value={customerPhone}
              onChange={(e) =>
                setCustomerPhone(e.target.value.replace(/\D/g, '').slice(0, 10))
              }
              placeholder="98XXXXXXXX"
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-[var(--app-border-strong)] bg-[var(--app-input-bg)] font-mono text-sm text-[var(--app-ink-strong)]"
            />
          </label>

          {/* Expected Coins Summary before Payment */}
          <div className="rounded-xl bg-[var(--app-surface-subtle)] border border-[var(--app-border)] p-3.5 space-y-1.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-[var(--app-ink-muted)]">Amount to pay</span>
              <span className="font-mono font-semibold text-[var(--app-ink-strong)]">
                {Number.isInteger(parsedAmountInr) && parsedAmountInr > 0
                  ? formatInr(parsedAmountInr)
                  : '—'}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[var(--app-ink-muted)]">
                Expected Smash Coins
              </span>
              <span className="font-mono font-bold text-indigo-600 dark:text-indigo-400">
                {Number.isInteger(parsedAmountInr) && parsedAmountInr > 0
                  ? `+${formatCoins(parsedAmountInr)}`
                  : '—'}
              </span>
            </div>
            <div className="flex items-center justify-between pt-1.5 border-t border-[var(--app-border)]">
              <span className="text-[var(--app-ink-muted)]">
                Balance after verified top-up
              </span>
              <span className="font-mono font-semibold text-[var(--app-ink-strong)]">
                {Number.isInteger(parsedAmountInr) && parsedAmountInr > 0
                  ? formatCoins(balanceCoins + parsedAmountInr)
                  : formatCoins(balanceCoins)}
              </span>
            </div>
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 px-3.5 py-2.5 text-xs text-rose-800 dark:text-rose-200"
            >
              {errorMsg}
            </div>
          )}

          <button
            type="submit"
            disabled={
              uiState === 'creating' ||
              Boolean(amountValidationError) ||
              !isPhoneValid
            }
            className="w-full min-h-[48px] px-4 py-3 rounded-xl bg-[var(--app-accent)] hover:bg-[var(--app-accent-hover)] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
          >
            {uiState === 'creating' ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Preparing Cashfree checkout…</span>
              </>
            ) : (
              <>
                <span>
                  Pay{' '}
                  {Number.isInteger(parsedAmountInr) && parsedAmountInr > 0
                    ? formatInr(parsedAmountInr)
                    : ''}{' '}
                  via Cashfree ({activeEnv})
                </span>
                <ExternalLink className="w-4 h-4" aria-hidden="true" />
              </>
            )}
          </button>

          <p className="text-[11px] text-[var(--app-ink-soft)] leading-relaxed">
            Redirecting back from Cashfree is UI feedback only. Coins are
            credited only after server-side webhook or payment verification.
          </p>
        </form>

        {/* Emulator-Only Coin Fixture (Strictly Hidden outside Local Emulator Suite) */}
        {SITE_CONFIG.firebase.useEmulators && (
          <section className="rounded-2xl border border-dashed border-amber-400 dark:border-amber-700 bg-amber-50/50 dark:bg-amber-950/25 p-4 space-y-2.5">
            <div className="flex items-center gap-2 text-xs font-bold text-amber-900 dark:text-amber-200">
              <FlaskConical className="w-4 h-4 shrink-0" />
              <span>Local Firebase Emulator Fixture</span>
            </div>
            <p className="text-xs text-amber-900/80 dark:text-amber-200/80">
              Isolated local emulator only — server function refuses execution
              in production.
            </p>
            <div className="flex flex-wrap gap-2">
              {[200, 500, 1000].map((amt) => (
                <button
                  key={amt}
                  type="button"
                  disabled={emulatorGranting}
                  onClick={() => void handleEmulatorFixture(amt)}
                  className="min-h-[44px] px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-mono font-semibold cursor-pointer disabled:opacity-50"
                >
                  +{amt} Coins (Emulator)
                </button>
              ))}
            </div>
          </section>
        )}

        {/* Recent Top-Up Intents */}
        <section className="space-y-3">
          <h2 className="text-sm font-bold text-[var(--app-ink-strong)]">
            Recent Top-Up Attempts
          </h2>
          {loading ? (
            <div className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl p-5 text-xs text-[var(--app-ink-soft)]">
              Loading top-up attempts…
            </div>
          ) : topups.length === 0 ? (
            <div className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl p-5 text-xs text-[var(--app-ink-muted)]">
              No top-up attempts yet. Choose ₹100, ₹200, ₹500, or a custom
              whole-rupee amount above.
            </div>
          ) : (
            <div className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl divide-y divide-[var(--app-border)]">
              {topups.map((item) => (
                <div key={item.topupOrderId} className="p-4 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs text-[var(--app-ink-soft)]">
                      {item.topupOrderId} · {item.environment}
                    </span>
                    <TopupStatusLabel status={item.status} />
                  </div>
                  <div className="flex items-baseline justify-between gap-2">
                    <div>
                      <div className="text-sm font-semibold text-[var(--app-ink-strong)]">
                        {formatInr(item.amountInr)} →{' '}
                        {formatCoins(item.expectedCoins)}
                      </div>
                      <div className="text-[11px] text-[var(--app-ink-soft)] mt-0.5">
                        {formatShortDate(item.createdAtMs)}
                        {item.providerPaymentId &&
                          ` · Ref ${item.providerPaymentId}`}
                      </div>
                    </div>
                    {item.status !== 'credited' && (
                      <button
                        type="button"
                        disabled={recheckingId === item.topupOrderId}
                        onClick={() =>
                          void handleRecheckStatus(item.topupOrderId)
                        }
                        className="min-h-[40px] px-3 py-1.5 rounded-xl border border-[var(--app-border)] text-xs font-medium text-[var(--app-ink-strong)] hover:border-indigo-400 cursor-pointer disabled:opacity-50"
                      >
                        {recheckingId === item.topupOrderId
                          ? 'Checking…'
                          : 'Recheck'}
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Append-Only Coin Transaction History */}
        <section className="space-y-3">
          <h2 className="text-sm font-bold text-[var(--app-ink-strong)]">
            Smash Coins Ledger
          </h2>
          {loading ? (
            <div className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl p-5 text-xs text-[var(--app-ink-soft)]">
              Loading ledger…
            </div>
          ) : transactions.length === 0 ? (
            <div className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl p-5 text-xs text-[var(--app-ink-muted)]">
              No verified wallet credits, debits, or refunds yet.
            </div>
          ) : (
            <div className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl divide-y divide-[var(--app-border)]">
              {transactions.map((tx) => {
                const isCredit = tx.amount >= 0;
                const Icon =
                  tx.type === 'order_refund'
                    ? RotateCcw
                    : isCredit
                      ? ArrowDownLeft
                      : ArrowUpRight;
                return (
                  <div
                    key={tx.txId}
                    className="p-4 flex items-center justify-between gap-3"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <div
                        className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                          isCredit
                            ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400'
                            : 'bg-[var(--app-surface-subtle)] text-[var(--app-ink-muted)]'
                        }`}
                      >
                        <Icon className="w-4 h-4" aria-hidden="true" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs sm:text-sm font-semibold text-[var(--app-ink-strong)] truncate">
                          {tx.description}
                        </div>
                        <div className="text-[11px] font-mono text-[var(--app-ink-soft)] mt-0.5 truncate">
                          {tx.orderId} · {formatShortDate(tx.createdAtMs)}
                        </div>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div
                        className={`font-mono text-sm font-bold tabular-nums ${
                          isCredit
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-[var(--app-ink-strong)]'
                        }`}
                      >
                        {isCredit ? '+' : ''}
                        {tx.amount}
                      </div>
                      <div className="font-mono text-[11px] text-[var(--app-ink-soft)] tabular-nums">
                        Bal {tx.balanceAfter}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </AppShell>
  );
}
