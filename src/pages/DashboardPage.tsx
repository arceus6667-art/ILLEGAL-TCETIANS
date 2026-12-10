import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Clock,
  Coins,
  MapPin,
  Package,
  ShoppingBag,
} from 'lucide-react';
import { SITE_CONFIG } from '../config/siteConfig';
import { SEED_CATALOG_SERVICES } from '../data/catalogSeed';
import { useAuth } from '../context/AuthContext';
import { fetchUserOrders, subscribeWallet } from '../lib/firestoreService';
import type { OrderRecord, WalletRecord } from '../types/models';
import { AppShell } from '../components/AppShell';
import {
  formatCoins,
  formatInr,
  formatShortDate,
  OrderStatusLabel,
} from '../components/StatusLabels';

export function DashboardPage() {
  const { user, profile, privateProfile, authReady } = useAuth();
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [wallet, setWallet] = useState<WalletRecord | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!authReady || !user) return;
    let active = true;
    setLoading(true);
    fetchUserOrders(user.uid)
      .then((rows) => {
        if (active) setOrders(rows);
      })
      .catch((err) => {
        console.error('Dashboard failed to fetch orders:', err);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    const unsubWallet = subscribeWallet(user.uid, (w) => {
      if (active) setWallet(w);
    });
    return () => {
      active = false;
      unsubWallet();
    };
  }, [authReady, user]);

  const activeOrders = orders.filter(
    (o) =>
      o.status !== 'collected' &&
      o.status !== 'rejected' &&
      o.status !== 'cancelled',
  );
  const latestActive = activeOrders[0] ?? null;
  const fullName =
    privateProfile?.displayName ||
    profile?.displayName ||
    user?.displayName ||
    'Student';
  const firstName = fullName.split(' ')[0];
  const coinBalance = wallet?.balanceCoins ?? profile?.smashCoins ?? 0;

  const profileIncomplete =
    !(privateProfile?.division || profile?.division) ||
    !(privateProfile?.branch || profile?.branch);

  return (
    <AppShell
      title={`Hi, ${firstName}`}
      subtitle={`${SITE_CONFIG.support.pickupLocation} · ${SITE_CONFIG.support.deskHours}`}
      action={
        <Link
          to="/services"
          className="min-h-[44px] px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap"
        >
          <ShoppingBag className="w-4 h-4" aria-hidden="true" />
          <span>New order</span>
        </Link>
      }
    >
      <div className="space-y-6">
        <section className="grid grid-cols-2 gap-3 sm:gap-4">
          <Link
            to="/orders"
            className="rounded-2xl bg-[#081024] border border-[#1A2B52] text-white p-4 sm:p-5 flex flex-col justify-between gap-3 hover:bg-[#0D1833] transition-colors"
          >
            <div className="flex items-center justify-between text-slate-300">
              <span className="text-xs font-medium">Active orders</span>
              <Package className="w-4 h-4 text-indigo-300" aria-hidden="true" />
            </div>
            <div>
              <div className="font-mono text-2xl sm:text-3xl font-semibold tabular-nums">
                {loading ? '—' : activeOrders.length}
              </div>
              <div className="text-xs text-slate-400 mt-0.5">
                {orders.length} total orders
              </div>
            </div>
          </Link>

          <Link
            to="/wallet"
            className="rounded-2xl bg-[var(--app-surface)] border border-[var(--app-border)] p-4 sm:p-5 flex flex-col justify-between gap-3 hover:border-indigo-400 transition-colors"
          >
            <div className="flex items-center justify-between text-[var(--app-ink-muted)]">
              <span className="text-xs font-medium">Smash Coins</span>
              <Coins
                className="w-4 h-4 text-indigo-600 dark:text-indigo-400"
                aria-hidden="true"
              />
            </div>
            <div>
              <div className="font-mono text-2xl sm:text-3xl font-semibold tabular-nums text-[var(--app-ink-strong)]">
                {coinBalance}
              </div>
              <div className="text-xs text-[var(--app-ink-soft)] mt-0.5">
                ₹1 = 1 Coin ({formatInr(coinBalance)})
              </div>
            </div>
          </Link>
        </section>

        {profileIncomplete && (
          <section className="rounded-2xl bg-[var(--app-surface-subtle)] border border-[var(--app-border)] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <h2 className="text-sm font-bold text-[var(--app-ink-strong)]">
                Save your FE division and roll number
              </h2>
              <p className="text-xs sm:text-sm text-[var(--app-ink-muted)]">
                Auto-fills student cover details and checkout forms on every
                order.
              </p>
            </div>
            <Link
              to="/settings"
              className="min-h-[44px] px-4 py-2 rounded-xl bg-[var(--app-surface)] border border-[var(--app-border-strong)] text-[var(--app-ink-strong)] text-sm font-medium inline-flex items-center justify-center whitespace-nowrap hover:border-indigo-400 transition-colors shrink-0"
            >
              Update profile
            </Link>
          </section>
        )}

        <section className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-bold text-[var(--app-ink-strong)]">
              Current order status
            </h2>
            <Link
              to="/orders"
              className="min-h-[44px] inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 dark:text-indigo-400 whitespace-nowrap"
            >
              <span>All orders</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
          </div>

          {loading ? (
            <div className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl p-5 text-sm text-[var(--app-ink-soft)]">
              Loading your orders…
            </div>
          ) : latestActive ? (
            <Link
              to={`/orders/${latestActive.orderId}`}
              className="block bg-[var(--app-surface)] border border-[var(--app-border)] hover:border-indigo-400 rounded-2xl p-4 sm:p-5 transition-colors"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-xs text-[var(--app-ink-soft)]">
                  {latestActive.orderId}
                </span>
                <OrderStatusLabel status={latestActive.status} />
              </div>
              <div className="mt-2 flex items-baseline justify-between gap-3">
                <h3 className="text-base font-bold text-[var(--app-ink-strong)] truncate">
                  {latestActive.snapshot.serviceTitle} ·{' '}
                  {latestActive.snapshot.subjectCode}
                </h3>
                <span className="font-mono text-sm sm:text-base font-semibold tabular-nums text-[var(--app-ink-strong)] shrink-0">
                  {formatCoins(latestActive.totalCoins)}
                </span>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--app-ink-muted)]">
                <span className="inline-flex items-center gap-1">
                  <Clock
                    className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400"
                    aria-hidden="true"
                  />
                  {latestActive.dueAtKolkataLabel
                    ? `Due ${latestActive.dueAtKolkataLabel}`
                    : latestActive.snapshot.deliveryPromiseLabel}
                </span>
                <span aria-hidden="true">·</span>
                <span>{formatShortDate(latestActive.createdAtMs)}</span>
              </div>
            </Link>
          ) : (
            <div className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <h3 className="text-sm font-semibold text-[var(--app-ink-strong)]">
                  No active campus orders
                </h3>
                <p className="text-xs sm:text-sm text-[var(--app-ink-muted)]">
                  Explore First-Year journal support, Maths packs, EGD reviews,
                  Workshop prints, and Mechanics support.
                </p>
              </div>
              <Link
                to="/services"
                className="min-h-[44px] px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium inline-flex items-center justify-center whitespace-nowrap transition-colors shrink-0"
              >
                Browse catalog
              </Link>
            </div>
          )}
        </section>

        <section className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-bold text-[var(--app-ink-strong)]">
              First-Year catalog highlights
            </h2>
            <Link
              to="/services"
              className="min-h-[44px] inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 dark:text-indigo-400 whitespace-nowrap"
            >
              <span>Full catalog</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            {SEED_CATALOG_SERVICES.slice(0, 3).map((service) => (
              <Link
                key={service.serviceId}
                to={`/checkout/${service.serviceId}`}
                className="bg-[var(--app-surface)] border border-[var(--app-border)] hover:border-indigo-400 rounded-2xl p-4 flex flex-col justify-between gap-3 transition-colors"
              >
                <div>
                  <div className="text-xs text-[var(--app-ink-soft)]">
                    24h Standard · 10–12h Rush
                  </div>
                  <h3 className="mt-1 text-sm font-bold text-[var(--app-ink-strong)]">
                    {service.title}
                  </h3>
                </div>
                <div className="flex items-center justify-between pt-2 border-t border-[var(--app-border)]">
                  <span className="font-mono text-sm sm:text-base font-semibold tabular-nums text-[var(--app-ink-strong)]">
                    {service.pricingMode === 'from' ? 'From ' : ''}
                    {service.baseCoins} coins
                  </span>
                  <span className="text-xs font-semibold text-indigo-600 dark:text-indigo-400">
                    Quote →
                  </span>
                </div>
              </Link>
            ))}
          </div>
        </section>

        <section className="rounded-2xl bg-[var(--app-surface)] border border-[var(--app-border)] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-[var(--app-ink-muted)]">
          <div className="flex items-start gap-2.5">
            <MapPin
              className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <div>
              <span className="font-semibold text-[var(--app-ink-strong)]">
                Pickup point:
              </span>{' '}
              {SITE_CONFIG.support.pickupLocation} (
              {SITE_CONFIG.support.deskHours})
            </div>
          </div>
          <a
            href={`mailto:${SITE_CONFIG.support.email}`}
            className="font-medium text-indigo-600 dark:text-indigo-400 whitespace-nowrap"
          >
            {SITE_CONFIG.support.email}
          </a>
        </section>
      </div>
    </AppShell>
  );
}
