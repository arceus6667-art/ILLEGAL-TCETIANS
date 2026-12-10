import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  fetchTopupIntentById,
  recheckCashfreeTopup,
} from '../lib/firestoreService';
import { loadCheckoutDraft } from '../lib/pricingEngine';
import type { CheckoutDraft, TopupIntentRecord } from '../types/models';
import { AppShell } from '../components/AppShell';
import {
  formatCoins,
  formatInr,
  TopupStatusLabel,
} from '../components/StatusLabels';

export function WalletReturnPage() {
  const { refreshProfile } = useAuth();
  const [searchParams] = useSearchParams();
  const orderId =
    searchParams.get('order_id') ||
    searchParams.get('topup_order_id') ||
    '';

  const [intent, setIntent] = useState<TopupIntentRecord | null>(null);
  const [savedDraft] = useState<CheckoutDraft | null>(() => loadCheckoutDraft());
  const [loading, setLoading] = useState(true);
  const [rechecking, setRechecking] = useState(false);
  const [serverNote, setServerNote] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadIntent = useCallback(async () => {
    if (!orderId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    try {
      const rec = await fetchTopupIntentById(orderId);
      setIntent(rec);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Could not read top-up status from server.',
      );
    } finally {
      setLoading(false);
    }
  }, [orderId]);

  const handleRecheck = useCallback(async () => {
    if (!orderId) return;
    setRechecking(true);
    setErrorMsg(null);
    try {
      const res = await recheckCashfreeTopup(orderId);
      if (res.status === 'credited') {
        setServerNote(
          `Server verified payment and credited ${formatCoins(res.creditedCoins)}.`,
        );
      } else if (res.status === 'failed' || res.status === 'cancelled') {
        setServerNote(
          res.reason ||
            'Payment was not completed at Cashfree. Zero Smash Coins were credited.',
        );
      } else {
        setServerNote(
          res.reason ||
            'Payment is still awaiting final gateway confirmation. Try rechecking again shortly.',
        );
      }
      await Promise.all([loadIntent(), refreshProfile()]);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Could not reach server verification right now.',
      );
    } finally {
      setRechecking(false);
    }
  }, [orderId, loadIntent, refreshProfile]);

  useEffect(() => {
    void loadIntent();
  }, [loadIntent]);

  // Trigger one automatic server recheck when landing back on an unsettled order
  useEffect(() => {
    if (!loading && intent && intent.status !== 'credited' && !serverNote && !errorMsg) {
      void handleRecheck();
    }
  }, [loading, intent, serverNote, errorMsg, handleRecheck]);

  return (
    <AppShell
      title="Top-Up Status"
      subtitle="Cashfree return screen · Credits are issued only after server-side verification."
    >
      <div className="max-w-xl mx-auto space-y-5">
        <section className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl p-5 space-y-4">
          {loading ? (
            <div className="py-8 flex flex-col items-center gap-3 text-sm text-[var(--app-ink-muted)]">
              <Loader2 className="w-6 h-6 animate-spin text-indigo-600 dark:text-indigo-400" />
              <span>Loading top-up record…</span>
            </div>
          ) : !orderId || !intent ? (
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-rose-700 dark:text-rose-400 font-semibold text-sm">
                <AlertCircle className="w-5 h-5" />
                <span>Top-up reference not found</span>
              </div>
              <p className="text-xs text-[var(--app-ink-muted)] leading-relaxed">
                We could not find a matching Cashfree top-up order for this
                account. Check your Smash Coins Wallet history to verify any
                completed payments.
              </p>
            </div>
          ) : (
            <>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <span className="font-mono text-xs text-[var(--app-ink-soft)]">
                    {intent.topupOrderId} · {intent.environment}
                  </span>
                  <h2 className="text-lg font-bold text-[var(--app-ink-strong)] mt-0.5">
                    {formatInr(intent.amountInr)} →{' '}
                    {formatCoins(intent.expectedCoins)}
                  </h2>
                </div>
                <TopupStatusLabel status={intent.status} />
              </div>

              <div className="rounded-xl bg-[var(--app-surface-subtle)] border border-[var(--app-border)] p-3.5 text-xs space-y-1.5">
                <div className="flex justify-between">
                  <span className="text-[var(--app-ink-muted)]">
                    Provider order ID
                  </span>
                  <span className="font-mono text-[var(--app-ink-strong)]">
                    {intent.providerOrderId}
                  </span>
                </div>
                {intent.providerPaymentId && (
                  <div className="flex justify-between">
                    <span className="text-[var(--app-ink-muted)]">
                      Payment ID
                    </span>
                    <span className="font-mono text-[var(--app-ink-strong)]">
                      {intent.providerPaymentId}
                    </span>
                  </div>
                )}
                {intent.ledgerTxId && (
                  <div className="flex justify-between">
                    <span className="text-[var(--app-ink-muted)]">
                      Wallet ledger ref
                    </span>
                    <span className="font-mono text-emerald-700 dark:text-emerald-400">
                      {intent.ledgerTxId}
                    </span>
                  </div>
                )}
              </div>

              {intent.status === 'credited' ? (
                <div className="rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/70 p-3.5 text-xs text-emerald-900 dark:text-emerald-200 flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    {serverNote ||
                      `${formatCoins(intent.expectedCoins)} verified and credited to your Smash Coins wallet.`}
                  </span>
                </div>
              ) : (
                <div className="rounded-xl bg-indigo-50/60 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800/70 p-3.5 text-xs text-indigo-900 dark:text-indigo-200 flex items-start gap-2">
                  <Clock className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    {serverNote ||
                      'Returning from Cashfree is UI feedback only. Tap the button below to ask our backend to recheck the payment status.'}
                  </span>
                </div>
              )}

              {errorMsg && (
                <div
                  role="alert"
                  className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 px-3.5 py-2.5 text-xs text-rose-800 dark:text-rose-200"
                >
                  {errorMsg}
                </div>
              )}

              {intent.status !== 'credited' && (
                <button
                  type="button"
                  disabled={rechecking}
                  onClick={() => void handleRecheck()}
                  className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw
                    className={`w-4 h-4 ${rechecking ? 'animate-spin' : ''}`}
                  />
                  <span>
                    {rechecking
                      ? 'Checking with Cashfree server…'
                      : 'Recheck payment status'}
                  </span>
                </button>
              )}
            </>
          )}

          <div className="pt-3 border-t border-[var(--app-border)] flex flex-col sm:flex-row gap-2.5">
            {savedDraft && (
              <Link
                to="/checkout?resume=1"
                className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5"
              >
                <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                <span>Resume saved checkout quote</span>
              </Link>
            )}
            <Link
              to="/wallet"
              className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-xs sm:text-sm font-semibold text-[var(--app-ink-strong)] inline-flex items-center justify-center gap-1.5"
            >
              <Wallet className="w-4 h-4" aria-hidden="true" />
              <span>Open Smash Coins Wallet</span>
            </Link>
          </div>

          <p className="text-[11px] text-[var(--app-ink-soft)] inline-flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
            <span>
              Protected by raw-body HMAC webhook verification and atomic
              idempotent settlement.
            </span>
          </p>
        </section>
      </div>
    </AppShell>
  );
}
