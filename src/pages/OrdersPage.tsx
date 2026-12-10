import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Clock,
  Coins,
  FileCheck2,
  Package,
  RefreshCw,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  fetchOrderById,
  fetchUserOrders,
  transitionOrderStatusRemote,
} from '../lib/firestoreService';
import type { OrderRecord, OrderStatus } from '../types/models';
import { AppShell } from '../components/AppShell';
import {
  formatCoins,
  formatShortDate,
  OrderStatusLabel,
} from '../components/StatusLabels';

const ACTIVE_STEPS: { id: OrderStatus; label: string }[] = [
  { id: 'requested', label: 'Requested' },
  { id: 'confirmed', label: 'Confirmed' },
  { id: 'awaiting_paper', label: 'Paper' },
  { id: 'in_progress', label: 'Working' },
  { id: 'ready', label: 'Ready' },
  { id: 'collected', label: 'Collected' },
];

function getStepIndex(status: OrderStatus): number {
  const idx = ACTIVE_STEPS.findIndex((s) => s.id === status);
  return idx === -1 ? 0 : idx;
}

export function OrdersPage() {
  const { orderId } = useParams<{ orderId?: string }>();
  const { user, authReady } = useAuth();

  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [directOrder, setDirectOrder] = useState<OrderRecord | null>(null);
  const [filter, setFilter] = useState<'all' | 'active' | 'past'>('all');
  const [loading, setLoading] = useState(true);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);

  const loadOrders = useCallback(async () => {
    if (!authReady || !user) return;
    setLoading(true);
    try {
      if (orderId) {
        const found = await fetchOrderById(orderId);
        setDirectOrder(found);
      } else {
        const list = await fetchUserOrders(user.uid);
        setOrders(list);
      }
    } catch (err) {
      console.error('Failed to load orders:', err);
    } finally {
      setLoading(false);
    }
  }, [authReady, user, orderId]);

  useEffect(() => {
    void loadOrders();
  }, [loadOrders]);

  const displayedOrders = useMemo(() => {
    if (filter === 'active') {
      return orders.filter(
        (o) =>
          o.status !== 'collected' &&
          o.status !== 'rejected' &&
          o.status !== 'cancelled',
      );
    }
    if (filter === 'past') {
      return orders.filter(
        (o) =>
          o.status === 'collected' ||
          o.status === 'rejected' ||
          o.status === 'cancelled',
      );
    }
    return orders;
  }, [orders, filter]);

  const handleCancelOrder = async (targetOrderId: string) => {
    setCancellingId(targetOrderId);
    setActionMessage(null);
    try {
      const res = await transitionOrderStatusRemote({
        orderId: targetOrderId,
        targetStatus: 'cancelled',
        statusNote: 'Cancelled by student before production started.',
      });
      setActionMessage(
        res.refunded
          ? `Order ${targetOrderId} cancelled and ${formatCoins(res.refundAmount)} refunded to your wallet.`
          : `Order ${targetOrderId} cancelled.`,
      );
      await loadOrders();
    } catch (err) {
      setActionMessage(
        err instanceof Error
          ? err.message
          : 'Could not cancel this order. Only Requested or Awaiting Paper orders can be cancelled by students.',
      );
    } finally {
      setCancellingId(null);
    }
  };

  if (orderId) {
    const stepIdx = directOrder ? getStepIndex(directOrder.status) : 0;
    const isTerminalBad =
      directOrder?.status === 'cancelled' || directOrder?.status === 'rejected';
    const studentCanCancel =
      directOrder?.status === 'requested' ||
      directOrder?.status === 'awaiting_paper';

    return (
      <AppShell
        title={directOrder ? directOrder.orderId : 'Order details'}
        subtitle="Immutable order snapshot & Asia/Kolkata delivery clock."
        action={
          <Link
            to="/orders"
            className="min-h-[44px] inline-flex items-center gap-1.5 text-sm font-medium text-[var(--app-ink-muted)] hover:text-[var(--app-ink-strong)]"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span>All orders</span>
          </Link>
        }
      >
        {loading ? (
          <div className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl p-6 text-sm text-[var(--app-ink-soft)]">
            Loading order {orderId}…
          </div>
        ) : !directOrder ? (
          <div className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl p-6 space-y-3">
            <h2 className="text-base font-bold text-[var(--app-ink-strong)]">
              Order not found
            </h2>
            <p className="text-sm text-[var(--app-ink-muted)]">
              We couldn’t find order{' '}
              <span className="font-mono text-[var(--app-ink-strong)]">
                {orderId}
              </span>{' '}
              under your account.
            </p>
            <Link
              to="/orders"
              className="min-h-[44px] px-4 py-2 rounded-xl bg-indigo-600 text-white text-sm font-medium inline-flex items-center"
            >
              Back to My Orders
            </Link>
          </div>
        ) : (
          <div className="max-w-xl mx-auto space-y-5">
            {actionMessage && (
              <div
                role="status"
                className="rounded-xl bg-[var(--app-surface-subtle)] border border-[var(--app-border)] px-4 py-3 text-sm text-[var(--app-ink-strong)]"
              >
                {actionMessage}
              </div>
            )}

            <section className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl p-5 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <OrderStatusLabel status={directOrder.status} />
                <span className="text-xs text-[var(--app-ink-soft)]">
                  Requested {formatShortDate(directOrder.createdAtMs)}
                </span>
              </div>

              <div>
                <h2 className="text-lg font-bold text-[var(--app-ink-strong)]">
                  {directOrder.snapshot.serviceTitle}
                </h2>
                <p className="text-xs sm:text-sm text-[var(--app-ink-muted)] mt-1">
                  {directOrder.snapshot.subjectName} (
                  {directOrder.snapshot.subjectCode}) ·{' '}
                  {directOrder.snapshot.variantLabel}
                  {directOrder.snapshot.pageCount
                    ? ` · ${directOrder.snapshot.pageCount} pages`
                    : ''}
                </p>
              </div>

              {/* Clear Next Action Callout */}
              <div className="rounded-xl bg-indigo-50/75 dark:bg-indigo-950/35 border border-indigo-200 dark:border-indigo-800/70 p-3.5 space-y-1">
                <div className="text-xs font-bold uppercase tracking-wide text-indigo-800 dark:text-indigo-200">
                  Next action
                </div>
                <p className="text-xs sm:text-sm text-indigo-950 dark:text-indigo-100 leading-relaxed">
                  {directOrder.status === 'requested' &&
                    'No action needed yet. A coordinator will review and confirm your request shortly.'}
                  {directOrder.status === 'awaiting_paper' &&
                    'Bring your paper to Outside Gate 2 · First-Year Corridor Desk (Mon–Sat, 8:30 AM – 5:30 PM) so we can record handover and start your delivery clock.'}
                  {directOrder.status === 'confirmed' &&
                    `Confirmed! Work is queued and your order is promised by ${directOrder.dueAtKolkataLabel || 'the locked IST deadline'}.`}
                  {directOrder.status === 'in_progress' &&
                    `Work is underway. Promised ready by ${directOrder.dueAtKolkataLabel || 'the locked IST deadline'}.`}
                  {directOrder.status === 'ready' &&
                    'Ready for pickup! Visit Outside Gate 2 · First-Year Corridor Desk with this Order ID and your roll number.'}
                  {directOrder.status === 'collected' &&
                    'Order collected and completed. Thank you for using ILLEGAL TCETIANS!'}
                  {(directOrder.status === 'rejected' ||
                    directOrder.status === 'cancelled') &&
                    (directOrder.refunded
                      ? `Order closed. ${formatCoins(directOrder.totalCoins)} was reversed to your Smash Coins wallet.`
                      : 'Order closed.')}
                </p>
                {directOrder.statusNote && (
                  <p className="text-[11px] text-indigo-900/75 dark:text-indigo-200/80 pt-0.5">
                    Coordinator note: {directOrder.statusNote}
                  </p>
                )}
              </div>

              {/* Delivery Clock Banner (Asia/Kolkata) */}
              <div className="rounded-xl bg-[var(--app-surface-subtle)] border border-[var(--app-border)] p-3.5 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-[var(--app-ink-strong)] inline-flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
                    <span>Delivery promise ({directOrder.snapshot.deliveryPromiseLabel})</span>
                  </div>
                  <Link
                    to="/help?topic=timers"
                    className="text-[11px] font-medium text-indigo-600 dark:text-indigo-400 underline shrink-0"
                  >
                    Timer rules
                  </Link>
                </div>
                {directOrder.dueAtKolkataLabel ? (
                  <p className="text-sm font-mono font-semibold text-indigo-700 dark:text-indigo-300">
                    Due by {directOrder.dueAtKolkataLabel}
                  </p>
                ) : directOrder.snapshot.paperOption === 'student_supplied' ? (
                  <p className="text-xs text-[var(--app-ink-muted)]">
                    Clock paused — starts after both coordinator confirmation and
                    recorded desk paper handover (Asia/Kolkata).
                  </p>
                ) : (
                  <p className="text-xs text-[var(--app-ink-muted)]">
                    Clock starts automatically when coordinator confirms your
                    order (Asia/Kolkata).
                  </p>
                )}
              </div>

              {!isTerminalBad && (
                <div className="grid grid-cols-6 gap-1.5 pt-1">
                  {ACTIVE_STEPS.map((step, i) => {
                    const reached = i <= stepIdx;
                    return (
                      <div key={step.id} className="space-y-1">
                        <div
                          className={`h-1.5 rounded-full ${
                            reached
                              ? 'bg-indigo-600'
                              : 'bg-[var(--app-surface-subtle)]'
                          }`}
                        />
                        <div
                          className={`text-[10px] font-medium truncate ${
                            reached
                              ? 'text-[var(--app-ink-strong)]'
                              : 'text-[var(--app-ink-soft)]'
                          }`}
                        >
                          {step.label}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Order Timeline (Asia/Kolkata) */}
              <div className="border-t border-[var(--app-border)] pt-4 space-y-2">
                <div className="text-xs font-semibold text-[var(--app-ink-soft)]">
                  Order timeline (IST)
                </div>
                <ol className="space-y-1.5 text-xs">
                  <li className="flex items-center justify-between gap-2">
                    <span className="text-[var(--app-ink-strong)]">1. Order requested &amp; coins debited</span>
                    <span className="font-mono text-[var(--app-ink-soft)]">
                      {formatShortDate(directOrder.createdAtMs)}
                    </span>
                  </li>
                  <li className="flex items-center justify-between gap-2">
                    <span className={directOrder.confirmedAtMs ? 'text-[var(--app-ink-strong)]' : 'text-[var(--app-ink-soft)]'}>
                      2. Coordinator confirmed
                    </span>
                    <span className="font-mono text-[var(--app-ink-soft)]">
                      {directOrder.confirmedAtMs ? formatShortDate(directOrder.confirmedAtMs) : 'Pending'}
                    </span>
                  </li>
                  {directOrder.snapshot.paperOption === 'student_supplied' && (
                    <li className="flex items-center justify-between gap-2">
                      <span className={directOrder.paperHandoverAtMs ? 'text-[var(--app-ink-strong)]' : 'text-[var(--app-ink-soft)]'}>
                        3. Paper handover recorded
                      </span>
                      <span className="font-mono text-[var(--app-ink-soft)]">
                        {directOrder.paperHandoverAtMs ? formatShortDate(directOrder.paperHandoverAtMs) : 'Awaiting desk handover'}
                      </span>
                    </li>
                  )}
                  <li className="flex items-center justify-between gap-2">
                    <span className={directOrder.dueAtKolkataLabel ? 'text-[var(--app-ink-strong)]' : 'text-[var(--app-ink-soft)]'}>
                      {directOrder.snapshot.paperOption === 'student_supplied' ? '4.' : '3.'} Promised deadline
                    </span>
                    <span className="font-mono text-[var(--app-ink-soft)] text-right">
                      {directOrder.dueAtKolkataLabel || 'Starts after clock trigger'}
                    </span>
                  </li>
                </ol>
              </div>

              {/* Immutable Price & Service Snapshot */}
              <div className="border-t border-[var(--app-border)] pt-4 space-y-2 text-xs sm:text-sm">
                <div className="text-xs font-semibold text-[var(--app-ink-soft)] inline-flex items-center gap-1">
                  <FileCheck2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>
                    Locked price snapshot (Catalog v
                    {directOrder.snapshot.catalogVersion})
                  </span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-[var(--app-ink-muted)]">
                    Academic batch
                  </span>
                  <span className="text-[var(--app-ink-strong)] text-right">
                    {directOrder.snapshot.semester} ·{' '}
                    {directOrder.snapshot.slot === 'physics'
                      ? 'Physics'
                      : 'Chemistry'}{' '}
                    Slot
                  </span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-[var(--app-ink-muted)]">
                    Service coins
                  </span>
                  <span className="font-mono tabular-nums text-[var(--app-ink-strong)]">
                    {directOrder.snapshot.serviceCoinsAfterTier} coins
                    {directOrder.snapshot.rushMultiplierApplied > 1
                      ? ` (${directOrder.snapshot.baseServiceCoins} × ${directOrder.snapshot.rushMultiplierApplied})`
                      : ''}
                  </span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-[var(--app-ink-muted)]">Paper</span>
                  <span className="text-[var(--app-ink-strong)] text-right">
                    {directOrder.snapshot.paperSpecSummary} (+
                    {directOrder.snapshot.paperCoins})
                  </span>
                </div>
                <div className="flex justify-between gap-3 pt-2 border-t border-[var(--app-border)] font-semibold">
                  <span className="text-[var(--app-ink-strong)]">
                    Total debited
                  </span>
                  <span className="font-mono tabular-nums text-[var(--app-ink-strong)]">
                    {formatCoins(directOrder.totalCoins)}
                  </span>
                </div>
                <div className="flex justify-between gap-3 text-xs text-[var(--app-ink-soft)]">
                  <span>Debit ledger ref</span>
                  <span className="font-mono">{directOrder.debitTxId}</span>
                </div>
                {directOrder.refunded && (
                  <div className="flex justify-between gap-3 text-xs text-emerald-700 dark:text-emerald-400 font-medium">
                    <span className="inline-flex items-center gap-1">
                      <Coins className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Reversed exactly once</span>
                    </span>
                    <span className="font-mono">
                      +{directOrder.totalCoins} ({directOrder.refundTxId})
                    </span>
                  </div>
                )}
              </div>

              {directOrder.notes && (
                <div className="rounded-xl bg-[var(--app-surface-subtle)] border border-[var(--app-border)] p-3.5 text-xs text-[var(--app-ink)]">
                  <strong className="text-[var(--app-ink-strong)]">
                    Notes:{' '}
                  </strong>
                  {directOrder.notes}
                </div>
              )}

              {studentCanCancel && (
                <div className="pt-2 border-t border-[var(--app-border)] flex justify-end">
                  <button
                    type="button"
                    disabled={cancellingId === directOrder.orderId}
                    onClick={() => void handleCancelOrder(directOrder.orderId)}
                    className="min-h-[44px] px-4 py-2 rounded-xl border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-sm font-medium transition-colors cursor-pointer disabled:opacity-60"
                  >
                    {cancellingId === directOrder.orderId
                      ? 'Cancelling & refunding…'
                      : 'Cancel & refund coins'}
                  </button>
                </div>
              )}
            </section>
          </div>
        )}
      </AppShell>
    );
  }

  return (
    <AppShell
      title="My Orders"
      subtitle="Track 8-state order progress, paper handover, and Asia/Kolkata due times."
      action={
        <button
          type="button"
          onClick={() => void loadOrders()}
          className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[var(--app-surface)] border border-[var(--app-border)] text-sm font-medium text-[var(--app-ink-strong)] inline-flex items-center gap-2 hover:border-indigo-400 transition-colors cursor-pointer whitespace-nowrap"
        >
          <RefreshCw className="w-4 h-4" aria-hidden="true" />
          <span>Refresh</span>
        </button>
      }
    >
      <div className="space-y-5">
        <div
          role="tablist"
          aria-label="Filter orders"
          className="flex items-center gap-1.5"
        >
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'active', label: 'Active' },
              { id: 'past', label: 'Past' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={filter === tab.id}
              onClick={() => setFilter(tab.id)}
              className={`min-h-[44px] px-4 py-2 rounded-xl text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                filter === tab.id
                  ? 'bg-indigo-600 text-white'
                  : 'bg-[var(--app-surface)] border border-[var(--app-border)] text-[var(--app-ink-muted)] hover:text-[var(--app-ink-strong)]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {loading ? (
          <div className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl p-6 text-sm text-[var(--app-ink-soft)]">
            Loading your orders…
          </div>
        ) : displayedOrders.length === 0 ? (
          <div className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl p-6 text-center space-y-3">
            <div className="w-11 h-11 rounded-xl bg-[var(--app-surface-subtle)] text-indigo-600 dark:text-indigo-400 flex items-center justify-center mx-auto">
              <Package className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <h2 className="text-base font-bold text-[var(--app-ink-strong)]">
                No orders yet
              </h2>
              <p className="text-sm text-[var(--app-ink-muted)] max-w-sm mx-auto">
                Configure First-Year journal support, Maths tutorials, EGD
                packages, Workshop prints, or Engineering Mechanics support.
              </p>
            </div>
            <div className="pt-1">
              <Link
                to="/services"
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium inline-flex items-center transition-colors"
              >
                Browse catalog
              </Link>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            {displayedOrders.map((order) => (
              <Link
                key={order.orderId}
                to={`/orders/${order.orderId}`}
                className="block bg-[var(--app-surface)] border border-[var(--app-border)] hover:border-indigo-400 rounded-2xl p-4 sm:p-5 transition-colors"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-xs text-[var(--app-ink-soft)]">
                    {order.orderId}
                  </span>
                  <OrderStatusLabel status={order.status} />
                </div>

                <div className="mt-2 flex items-baseline justify-between gap-3">
                  <h3 className="text-base font-bold text-[var(--app-ink-strong)] truncate">
                    {order.snapshot.serviceTitle} ·{' '}
                    {order.snapshot.subjectCode}
                  </h3>
                  <span className="font-mono text-sm sm:text-base font-semibold tabular-nums text-[var(--app-ink-strong)] shrink-0">
                    {order.totalCoins} coins
                  </span>
                </div>

                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--app-ink-muted)]">
                  <span>{order.snapshot.variantLabel}</span>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1">
                    <Clock
                      className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400"
                      aria-hidden="true"
                    />
                    {order.dueAtKolkataLabel
                      ? `Due ${order.dueAtKolkataLabel}`
                      : order.snapshot.deliveryPromiseLabel}
                  </span>
                  {order.refunded && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                        Refunded
                      </span>
                    </>
                  )}
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>
    </AppShell>
  );
}
