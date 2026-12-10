import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Ban,
  BookOpen,
  CheckCircle2,
  ClipboardList,
  Clock,
  Database,
  FileInput,
  Plus,
  Receipt,
  RefreshCw,
  Save,
  ShieldAlert,
  Trash2,
  UserCheck,
  Wrench,
} from 'lucide-react';
import { SITE_CONFIG } from '../config/siteConfig';
import { SEED_CATALOG_CONFIG } from '../data/catalogSeed';
import { getDevFixtureAccessRequests } from '../data/devFixtures';
import { useAuth } from '../context/AuthContext';
import {
  addAllowlistEmailAdmin,
  fetchAdminAuditLogsAdmin,
  fetchAllAccessRequestsAdmin,
  fetchAllOrdersAdmin,
  fetchAllStudentApprovalsAdmin,
  fetchAllTopupIntentsAdmin,
  fetchAllowlistAdmin,
  fetchCatalogData,
  recheckCashfreeTopup,
  removeAllowlistEmailAdmin,
  reviewAccessRequestAdmin,
  saveCatalogConfigAdmin,
  saveCatalogServiceAdmin,
  seedCatalogAdmin,
  transitionOrderStatusRemote,
} from '../lib/firestoreService';
import type {
  AccessRequestRecord,
  AdminAuditLogRecord,
  CatalogBatchConfig,
  CatalogService,
  EnrollmentAllowlistRecord,
  OrderRecord,
  OrderStatus,
  PaymentEnvironment,
  StudentApprovalRecord,
  TopupIntentRecord,
} from '../types/models';
import { AdminPartnerOperations } from '../components/AdminPartnerOperations';
import { AppShell } from '../components/AppShell';
import {
  AccessStatusLabel,
  ApprovalStatusLabel,
  formatCoins,
  formatInr,
  formatShortDate,
  OrderStatusLabel,
  TopupStatusLabel,
} from '../components/StatusLabels';

type AdminTab =
  | 'orders'
  | 'catalog'
  | 'reconciliation'
  | 'requests'
  | 'students'
  | 'allowlist'
  | 'audit'
  | 'setup';

export function AdminPage() {
  const { user, isAdmin, devFixturesEnabled } = useAuth();
  const [tab, setTab] = useState<AdminTab>('orders');

  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [requests, setRequests] = useState<AccessRequestRecord[]>([]);
  const [approvals, setApprovals] = useState<StudentApprovalRecord[]>([]);
  const [allowlist, setAllowlist] = useState<EnrollmentAllowlistRecord[]>([]);
  const [topups, setTopups] = useState<TopupIntentRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AdminAuditLogRecord[]>([]);
  const [actionReason, setActionReason] = useState('');
  const [envFilter, setEnvFilter] = useState<'all' | PaymentEnvironment>('all');

  // Editable Catalog state
  const [catalogConfig, setCatalogConfig] =
    useState<CatalogBatchConfig>(SEED_CATALOG_CONFIG);
  const [catalogServices, setCatalogServices] = useState<CatalogService[]>([]);
  const [isCatalogSeeded, setIsCatalogSeeded] = useState(false);

  const [newAllowEmail, setNewAllowEmail] = useState('');
  const [newAllowNote, setNewAllowNote] = useState('');
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadAdminData = useCallback(async () => {
    if (!isAdmin) return;
    setLoading(true);
    try {
      const [
        allOrders,
        allRequests,
        allApprovals,
        allAllowlist,
        allTopups,
        catalogBundle,
        allAuditLogs,
      ] = await Promise.all([
        fetchAllOrdersAdmin(),
        fetchAllAccessRequestsAdmin(),
        fetchAllStudentApprovalsAdmin(),
        fetchAllowlistAdmin(),
        fetchAllTopupIntentsAdmin(),
        fetchCatalogData(true),
        fetchAdminAuditLogsAdmin(),
      ]);
      setOrders(allOrders);
      setRequests(allRequests);
      setApprovals(allApprovals);
      setAllowlist(allAllowlist);
      setTopups(allTopups);
      setCatalogConfig(catalogBundle.config);
      setCatalogServices(catalogBundle.services);
      setIsCatalogSeeded(catalogBundle.isSeededInFirestore);
      setAuditLogs(allAuditLogs);
    } catch (err) {
      console.error('Admin load failed:', err);
    } finally {
      setLoading(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    if (isAdmin) {
      void loadAdminData();
    }
  }, [isAdmin, loadAdminData]);

  // ==================== 8-STATE ORDER TRANSITIONS ====================

  const handleOrderTransition = async (
    order: OrderRecord,
    targetStatus: OrderStatus,
    note?: string,
  ) => {
    setBusyId(`${order.orderId}-${targetStatus}`);
    setNotice(null);
    try {
      const res = await transitionOrderStatusRemote({
        orderId: order.orderId,
        targetStatus,
        statusNote: actionReason.trim() || note,
      });
      setActionReason('');
      const parts = [`Order ${order.orderId} moved to ${res.status}.`];
      if (res.dueAtKolkataLabel) {
        parts.push(`Due: ${res.dueAtKolkataLabel}.`);
      }
      if (res.refunded) {
        parts.push(`Reversed ${res.refundAmount} Smash Coins once.`);
      }
      setNotice(parts.join(' '));
      await loadAdminData();
    } catch (err) {
      setNotice(
        err instanceof Error
          ? err.message
          : 'Could not transition order status. Ensure Cloud Functions are running.',
      );
    } finally {
      setBusyId(null);
    }
  };

  // ==================== EDITABLE CATALOG ====================

  const handleSeedCatalog = async () => {
    setBusyId('seed-catalog');
    setNotice(null);
    try {
      await seedCatalogAdmin();
      setNotice(
        'First-Year Engineering Sciences and Humanities catalog seeded into Firestore.',
      );
      await loadAdminData();
    } catch (err) {
      setNotice(
        err instanceof Error ? err.message : 'Failed to seed catalog.',
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveCatalogConfig = async () => {
    setBusyId('save-config');
    setNotice(null);
    try {
      await saveCatalogConfigAdmin(
        catalogConfig,
        user
          ? {
              actorUid: user.uid,
              actorEmail: user.email || 'admin',
              reason:
                actionReason.trim() ||
                'Updated batch, capacity, or scope limits.',
            }
          : undefined,
      );
      setActionReason('');
      setNotice(
        'Batch configuration, standard/rush capacity, scope limits, and wallet limits saved and audited.',
      );
      await loadAdminData();
    } catch (err) {
      setNotice(
        err instanceof Error ? err.message : 'Could not save catalog config.',
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveService = async (service: CatalogService) => {
    setBusyId(`svc-${service.serviceId}`);
    setNotice(null);
    try {
      await saveCatalogServiceAdmin(
        service,
        user
          ? {
              actorUid: user.uid,
              actorEmail: user.email || 'admin',
              reason:
                actionReason.trim() ||
                `Updated ${service.title} pricing/availability.`,
            }
          : undefined,
      );
      setActionReason('');
      setNotice(
        `Saved "${service.title}" (audited). Previously placed orders keep their immutable snapshots.`,
      );
      await loadAdminData();
    } catch (err) {
      setNotice(
        err instanceof Error ? err.message : 'Could not update service.',
      );
    } finally {
      setBusyId(null);
    }
  };

  // ==================== CASHFREE RECONCILIATION ====================

  const handleRecheckTopup = async (topupOrderId: string) => {
    setBusyId(`topup-${topupOrderId}`);
    setNotice(null);
    try {
      const res = await recheckCashfreeTopup(topupOrderId);
      setNotice(
        `Top-up ${topupOrderId} verified: ${res.status}${
          res.creditedCoins > 0 ? ` (+${res.creditedCoins} coins)` : ''
        }${res.reason ? ` — ${res.reason}` : ''}`,
      );
      await loadAdminData();
    } catch (err) {
      setNotice(
        err instanceof Error
          ? err.message
          : 'Could not recheck top-up status with Cashfree.',
      );
    } finally {
      setBusyId(null);
    }
  };

  // ==================== ACCESS REQUESTS & ALLOWLIST ====================

  const handleReviewRequest = async (
    req: AccessRequestRecord,
    decision: 'approved' | 'rejected',
  ) => {
    if (!user) return;
    setBusyId(req.requestId);
    setNotice(null);
    try {
      await reviewAccessRequestAdmin({
        requestId: req.requestId,
        targetUserId: req.userId,
        decision,
        reviewNote:
          actionReason.trim() ||
          (decision === 'approved'
            ? 'Verified by coordinator.'
            : 'Details could not be matched to FE enrollment list.'),
        reviewerEmail: user.email || 'admin',
      });
      setActionReason('');
      setNotice(`Request ${req.requestId} marked ${decision} (audited).`);
      await loadAdminData();
    } catch {
      setNotice('Could not update access request.');
    } finally {
      setBusyId(null);
    }
  };

  const handleStudentApprovalAction = async (
    student: StudentApprovalRecord,
    decision: 'approved' | 'suspended' | 'rejected',
  ) => {
    if (!user) return;
    setBusyId(student.uid);
    setNotice(null);
    try {
      await reviewAccessRequestAdmin({
        targetUserId: student.uid,
        decision,
        reviewNote:
          actionReason.trim() ||
          (decision === 'suspended'
            ? 'Suspended by coordinator.'
            : decision === 'approved'
              ? 'Active student access confirmed.'
              : 'Access rejected by coordinator.'),
        reviewerEmail: user.email || 'admin',
      });
      setActionReason('');
      setNotice(`Student ${student.email} is now ${decision} (audited).`);
      await loadAdminData();
    } catch {
      setNotice('Could not update student approval status.');
    } finally {
      setBusyId(null);
    }
  };

  const handleAddAllowlist = async (e: FormEvent) => {
    e.preventDefault();
    if (!user || !newAllowEmail.trim()) return;
    setBusyId('add-allowlist');
    setNotice(null);
    try {
      await addAllowlistEmailAdmin(
        newAllowEmail,
        newAllowNote || 'FE enrollment list',
        user.email || 'admin',
      );
      setNewAllowEmail('');
      setNewAllowNote('');
      setNotice('Gmail address added to exact-email allowlist.');
      await loadAdminData();
    } catch (err) {
      setNotice(
        err instanceof Error
          ? err.message
          : 'Could not add email to allowlist.',
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleRemoveAllowlist = async (email: string) => {
    setBusyId(email);
    setNotice(null);
    try {
      await removeAllowlistEmailAdmin(email);
      setNotice(`Removed ${email} from allowlist.`);
      await loadAdminData();
    } catch {
      setNotice('Could not remove email from allowlist.');
    } finally {
      setBusyId(null);
    }
  };

  if (!isAdmin) {
    return (
      <AppShell
        title="Admin Desk"
        subtitle="Restricted to verified student coordinators."
      >
        <div className="max-w-xl bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl p-6 space-y-4">
          <div className="w-11 h-11 rounded-xl bg-[var(--app-surface-subtle)] text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
            <ShieldAlert className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="space-y-1.5">
            <h2 className="text-base font-bold text-[var(--app-ink-strong)]">
              Coordinator access required
            </h2>
            <p className="text-sm text-[var(--app-ink-muted)] leading-relaxed">
              Signed in as{' '}
              <span className="font-mono text-xs text-[var(--app-ink-strong)]">
                {user?.email}
              </span>
              . Admin privileges are granted only via{' '}
              <span className="font-mono text-xs text-[var(--app-ink-strong)]">
                node scripts/bootstrap-admin.mjs --project &lt;PROJECT_ID&gt;
                --email &lt;ADMIN_GMAIL&gt;
              </span>
              .
            </p>
          </div>
        </div>
      </AppShell>
    );
  }

  const displayedRequests =
    requests.length > 0
      ? requests
      : devFixturesEnabled && user
        ? getDevFixtureAccessRequests(user.uid)
        : [];

  const filteredTopups =
    envFilter === 'all'
      ? topups
      : topups.filter((t) => t.environment === envFilter);

  return (
    <AppShell
      title="Admin Desk"
      subtitle="8-state orders, editable First-Year catalog, Cashfree reconciliation, and student approvals."
      action={
        <button
          type="button"
          onClick={() => void loadAdminData()}
          className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[var(--app-surface)] border border-[var(--app-border)] text-sm font-medium text-[var(--app-ink-strong)] inline-flex items-center gap-2 hover:border-indigo-400 transition-colors cursor-pointer whitespace-nowrap"
        >
          <RefreshCw className="w-4 h-4" aria-hidden="true" />
          <span>Refresh</span>
        </button>
      }
    >
      <div className="space-y-5">
        {notice && (
          <div
            role="status"
            className="rounded-xl bg-[var(--app-surface-subtle)] border border-[var(--app-border)] px-4 py-3 text-xs sm:text-sm text-[var(--app-ink-strong)] flex items-center gap-2"
          >
            <CheckCircle2 className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
            <span>{notice}</span>
          </div>
        )}

        {/* Audited Action Reason Bar */}
        <div className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl p-3.5 flex flex-col sm:flex-row sm:items-center gap-2.5">
          <label
            htmlFor="admin-audit-reason"
            className="text-xs font-semibold text-[var(--app-ink-strong)] whitespace-nowrap"
          >
            Audit reason / note:
          </label>
          <input
            id="admin-audit-reason"
            type="text"
            maxLength={240}
            value={actionReason}
            onChange={(e) => setActionReason(e.target.value)}
            placeholder="Optional reason recorded with rejections, suspensions, cancellations, or catalog edits…"
            className="flex-1 min-h-[40px] px-3 py-1.5 rounded-xl border border-[var(--app-border-strong)] bg-[var(--app-input-bg)] text-xs sm:text-sm text-[var(--app-ink-strong)]"
          />
        </div>

        {/* Section Tabs */}
        <div
          role="tablist"
          aria-label="Admin sections"
          className="flex items-center gap-1.5 overflow-x-auto pb-1"
        >
          {(
            [
              { id: 'orders', label: `Orders (${orders.length})` },
              { id: 'catalog', label: 'Catalog & Limits' },
              { id: 'reconciliation', label: `Top-Ups (${topups.length})` },
              { id: 'requests', label: `Requests (${displayedRequests.length})` },
              { id: 'students', label: `Students (${approvals.length})` },
              { id: 'allowlist', label: `Allowlist (${allowlist.length})` },
              { id: 'audit', label: `Audit (${auditLogs.length})` },
              { id: 'setup', label: 'Setup' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              onClick={() => setTab(item.id)}
              className={`min-h-[44px] px-3.5 py-2 rounded-xl text-xs sm:text-sm font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                tab === item.id
                  ? 'bg-indigo-600 text-white'
                  : 'bg-[var(--app-surface)] border border-[var(--app-border)] text-[var(--app-ink-muted)] hover:text-[var(--app-ink-strong)]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {/* ==================== 8-STATE ORDERS QUEUE ==================== */}
        {tab === 'orders' && <AdminPartnerOperations orders={orders} />}

      {tab === 'orders' && (
          <div className="space-y-3">
            {loading ? (
              <div className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl p-5 text-sm text-[var(--app-ink-soft)]">
                Loading orders…
              </div>
            ) : orders.length === 0 ? (
              <div className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl p-6 text-sm text-[var(--app-ink-muted)]">
                No student orders placed yet.
              </div>
            ) : (
              orders.map((order) => {
                const isStudentPaper =
                  order.snapshot.paperOption === 'student_supplied';
                return (
                  <div
                    key={order.orderId}
                    className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl p-4 sm:p-5 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono text-xs text-[var(--app-ink-soft)]">
                        {order.orderId} · {formatShortDate(order.createdAtMs)}
                      </span>
                      <OrderStatusLabel status={order.status} />
                    </div>

                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <div>
                        <h3 className="text-base font-bold text-[var(--app-ink-strong)]">
                          {order.snapshot.serviceTitle} ({order.snapshot.variantLabel})
                        </h3>
                        <p className="text-xs text-[var(--app-ink-muted)] mt-0.5">
                          {order.snapshot.subjectName} · {order.snapshot.slot}{' '}
                          slot ({order.snapshot.semester}) ·{' '}
                          {order.snapshot.deliveryPromiseLabel}
                        </p>
                        <p className="text-xs text-[var(--app-ink-soft)] mt-0.5">
                          {order.studentName} ({order.division} · Roll{' '}
                          {order.rollNumber}) · {order.snapshot.paperSpecSummary}
                        </p>
                      </div>
                      <span className="font-mono text-base font-bold tabular-nums text-[var(--app-ink-strong)]">
                        {formatCoins(order.totalCoins)}
                      </span>
                    </div>

                    <div className="text-xs text-[var(--app-ink-muted)] flex flex-wrap items-center gap-x-4 gap-y-1">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                        {order.dueAtKolkataLabel
                          ? `Due: ${order.dueAtKolkataLabel}`
                          : isStudentPaper
                            ? 'Clock paused until confirmation + paper handover'
                            : 'Clock starts on confirmation'}
                      </span>
                      {order.refunded && (
                        <span className="font-mono text-emerald-700 dark:text-emerald-400">
                          Refunded ({order.refundTxId})
                        </span>
                      )}
                    </div>

                    {/* Valid 8-state action buttons */}
                    <div className="pt-2 border-t border-[var(--app-border)] flex flex-wrap gap-2">
                      {order.status === 'requested' && (
                        <>
                          <button
                            type="button"
                            disabled={busyId !== null}
                            onClick={() =>
                              void handleOrderTransition(
                                order,
                                isStudentPaper ? 'awaiting_paper' : 'confirmed',
                                isStudentPaper
                                  ? 'Confirmed — awaiting student paper handover at Gate 2.'
                                  : 'Confirmed — Asia/Kolkata delivery clock started.',
                              )
                            }
                            className="min-h-[44px] px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                          >
                            {isStudentPaper
                              ? 'Confirm → Awaiting Paper'
                              : 'Confirm & Start Clock'}
                          </button>
                          <button
                            type="button"
                            disabled={busyId !== null}
                            onClick={() =>
                              void handleOrderTransition(
                                order,
                                'rejected',
                                'Rejected by coordinator — Smash Coins reversed.',
                              )
                            }
                            className="min-h-[44px] px-3.5 py-2 rounded-xl border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-semibold cursor-pointer disabled:opacity-50"
                          >
                            Reject & Refund
                          </button>
                        </>
                      )}

                      {order.status === 'awaiting_paper' && (
                        <>
                          <button
                            type="button"
                            disabled={busyId !== null}
                            onClick={() =>
                              void handleOrderTransition(
                                order,
                                'in_progress',
                                'Paper handover recorded at desk — Asia/Kolkata clock started.',
                              )
                            }
                            className="min-h-[44px] px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                          >
                            <FileInput className="w-3.5 h-3.5" />
                            <span>Record Paper Handover & Start Clock</span>
                          </button>
                          <button
                            type="button"
                            disabled={busyId !== null}
                            onClick={() =>
                              void handleOrderTransition(
                                order,
                                'cancelled',
                                'Cancelled before handover — Smash Coins reversed.',
                              )
                            }
                            className="min-h-[44px] px-3.5 py-2 rounded-xl border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-semibold cursor-pointer disabled:opacity-50"
                          >
                            Cancel & Refund
                          </button>
                        </>
                      )}

                      {order.status === 'confirmed' && (
                        <>
                          <button
                            type="button"
                            disabled={busyId !== null}
                            onClick={() =>
                              void handleOrderTransition(order, 'in_progress')
                            }
                            className="min-h-[44px] px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                          >
                            Start Work (In Progress)
                          </button>
                          <button
                            type="button"
                            disabled={busyId !== null}
                            onClick={() =>
                              void handleOrderTransition(
                                order,
                                'cancelled',
                                'Cancelled — Smash Coins reversed.',
                              )
                            }
                            className="min-h-[44px] px-3.5 py-2 rounded-xl border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-semibold cursor-pointer disabled:opacity-50"
                          >
                            Cancel & Refund
                          </button>
                        </>
                      )}

                      {order.status === 'in_progress' && (
                        <>
                          <button
                            type="button"
                            disabled={busyId !== null}
                            onClick={() =>
                              void handleOrderTransition(
                                order,
                                'ready',
                                'Ready for pickup at Gate 2 desk.',
                              )
                            }
                            className="min-h-[44px] px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                          >
                            Mark Ready
                          </button>
                          <button
                            type="button"
                            disabled={busyId !== null}
                            onClick={() =>
                              void handleOrderTransition(
                                order,
                                'cancelled',
                                'Cancelled mid-work — Smash Coins reversed.',
                              )
                            }
                            className="min-h-[44px] px-3.5 py-2 rounded-xl border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-semibold cursor-pointer disabled:opacity-50"
                          >
                            Cancel & Refund
                          </button>
                        </>
                      )}

                      {order.status === 'ready' && (
                        <button
                          type="button"
                          disabled={busyId !== null}
                          onClick={() =>
                            void handleOrderTransition(
                              order,
                              'collected',
                              'Collected by student.',
                            )
                          }
                          className="min-h-[44px] px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                        >
                          Mark Collected
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

        {/* ==================== EDITABLE FIRESTORE CATALOG ==================== */}
        {tab === 'catalog' && (
          <div className="space-y-5">
            <section className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-bold text-[var(--app-ink-strong)] inline-flex items-center gap-1.5">
                    <Database className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                    <span>Editable First-Year Catalog</span>
                  </h2>
                  <p className="text-xs text-[var(--app-ink-muted)] mt-0.5">
                    {catalogConfig.departmentName} · AY{' '}
                    {catalogConfig.academicYear} ·{' '}
                    {isCatalogSeeded
                      ? 'Synced with Firestore'
                      : 'Using local defaults — seed to persist edits'}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={busyId === 'seed-catalog'}
                  onClick={() => void handleSeedCatalog()}
                  className="min-h-[44px] px-3.5 py-2 rounded-xl border border-indigo-400 text-indigo-700 dark:text-indigo-300 text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  {busyId === 'seed-catalog'
                    ? 'Seeding…'
                    : isCatalogSeeded
                      ? 'Re-seed Default Catalog'
                      : 'Seed First-Year Catalog'}
                </button>
              </div>

              {/* Slot-to-Semester Mapping & Rush Capacity */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-[var(--app-border)]">
                <label className="space-y-1 text-xs">
                  <span className="font-medium text-[var(--app-ink-muted)]">
                    Physics Slot Semester
                  </span>
                  <select
                    value={catalogConfig.slotSemesterMapping.physics}
                    onChange={(e) =>
                      setCatalogConfig((prev) => ({
                        ...prev,
                        slotSemesterMapping: {
                          ...prev.slotSemesterMapping,
                          physics: e.target.value as 'Sem 1' | 'Sem 2',
                        },
                      }))
                    }
                    className="w-full min-h-[44px] px-3 rounded-xl border border-[var(--app-border-strong)] bg-[var(--app-input-bg)] text-sm text-[var(--app-ink-strong)]"
                  >
                    <option value="Sem 1">Sem 1</option>
                    <option value="Sem 2">Sem 2</option>
                  </select>
                </label>

                <label className="space-y-1 text-xs">
                  <span className="font-medium text-[var(--app-ink-muted)]">
                    Chemistry Slot Semester
                  </span>
                  <select
                    value={catalogConfig.slotSemesterMapping.chemistry}
                    onChange={(e) =>
                      setCatalogConfig((prev) => ({
                        ...prev,
                        slotSemesterMapping: {
                          ...prev.slotSemesterMapping,
                          chemistry: e.target.value as 'Sem 1' | 'Sem 2',
                        },
                      }))
                    }
                    className="w-full min-h-[44px] px-3 rounded-xl border border-[var(--app-border-strong)] bg-[var(--app-input-bg)] text-sm text-[var(--app-ink-strong)]"
                  >
                    <option value="Sem 1">Sem 1</option>
                    <option value="Sem 2">Sem 2</option>
                  </select>
                </label>

                <label className="space-y-1 text-xs">
                  <span className="font-medium text-[var(--app-ink-muted)]">
                    Standard 24h Slots Remaining
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={200}
                    value={catalogConfig.capacity.standardSlotsRemaining ?? 25}
                    onChange={(e) =>
                      setCatalogConfig((prev) => ({
                        ...prev,
                        capacity: {
                          ...prev.capacity,
                          standardSlotsRemaining: Math.max(
                            0,
                            Number(e.target.value) || 0,
                          ),
                        },
                      }))
                    }
                    className="w-full min-h-[44px] px-3 rounded-xl border border-[var(--app-border-strong)] bg-[var(--app-input-bg)] font-mono text-sm text-[var(--app-ink-strong)]"
                  />
                </label>

                <label className="space-y-1 text-xs">
                  <span className="font-medium text-[var(--app-ink-muted)]">
                    Rush Slots Remaining (1.75× multiplier)
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={catalogConfig.capacity.rushSlotsRemaining}
                    onChange={(e) =>
                      setCatalogConfig((prev) => ({
                        ...prev,
                        capacity: {
                          ...prev.capacity,
                          rushSlotsRemaining: Math.max(
                            0,
                            Number(e.target.value) || 0,
                          ),
                        },
                      }))
                    }
                    className="w-full min-h-[44px] px-3 rounded-xl border border-[var(--app-border-strong)] bg-[var(--app-input-bg)] font-mono text-sm text-[var(--app-ink-strong)]"
                  />
                </label>

                <label className="space-y-1 text-xs">
                  <span className="font-medium text-[var(--app-ink-muted)]">
                    Max Pages Per Print Order (Scope Limit)
                  </span>
                  <input
                    type="number"
                    min={30}
                    max={500}
                    value={catalogConfig.scopeLimits?.maxPagesPerOrder ?? 200}
                    onChange={(e) =>
                      setCatalogConfig((prev) => ({
                        ...prev,
                        scopeLimits: {
                          maxActiveOrdersPerStudent:
                            prev.scopeLimits?.maxActiveOrdersPerStudent ?? 4,
                          pilotInviteOnly:
                            prev.scopeLimits?.pilotInviteOnly ?? true,
                          maxPagesPerOrder: Math.max(
                            30,
                            Number(e.target.value) || 200,
                          ),
                        },
                      }))
                    }
                    className="w-full min-h-[44px] px-3 rounded-xl border border-[var(--app-border-strong)] bg-[var(--app-input-bg)] font-mono text-sm text-[var(--app-ink-strong)]"
                  />
                </label>

                <label className="space-y-1 text-xs">
                  <span className="font-medium text-[var(--app-ink-muted)]">
                    Wallet Top-Up Max Limit (INR)
                  </span>
                  <input
                    type="number"
                    min={100}
                    max={25000}
                    step={50}
                    value={catalogConfig.walletPolicy.maxTopupInr}
                    onChange={(e) =>
                      setCatalogConfig((prev) => ({
                        ...prev,
                        walletPolicy: {
                          ...prev.walletPolicy,
                          maxTopupInr: Math.max(
                            prev.walletPolicy.minTopupInr,
                            Number(e.target.value) || 5000,
                          ),
                        },
                      }))
                    }
                    className="w-full min-h-[44px] px-3 rounded-xl border border-[var(--app-border-strong)] bg-[var(--app-input-bg)] font-mono text-sm text-[var(--app-ink-strong)]"
                  />
                </label>
              </div>

              <div className="flex flex-wrap gap-4 pt-2">
                <label className="inline-flex items-center gap-2 text-xs text-[var(--app-ink-strong)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={catalogConfig.capacity.standardEnabled !== false}
                    onChange={(e) =>
                      setCatalogConfig((prev) => ({
                        ...prev,
                        capacity: {
                          ...prev.capacity,
                          standardEnabled: e.target.checked,
                        },
                      }))
                    }
                    className="w-4 h-4 accent-indigo-600"
                  />
                  <span>Standard 24h queue open</span>
                </label>

                <label className="inline-flex items-center gap-2 text-xs text-[var(--app-ink-strong)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={catalogConfig.capacity.rushEnabled}
                    onChange={(e) =>
                      setCatalogConfig((prev) => ({
                        ...prev,
                        capacity: {
                          ...prev.capacity,
                          rushEnabled: e.target.checked,
                        },
                      }))
                    }
                    className="w-4 h-4 accent-indigo-600"
                  />
                  <span>Rush 10–12h delivery open</span>
                </label>

                <label className="inline-flex items-center gap-2 text-xs text-[var(--app-ink-strong)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={catalogConfig.walletPolicy.livePaymentsEnabled}
                    onChange={(e) =>
                      setCatalogConfig((prev) => ({
                        ...prev,
                        walletPolicy: {
                          ...prev.walletPolicy,
                          livePaymentsEnabled: e.target.checked,
                        },
                      }))
                    }
                    className="w-4 h-4 accent-indigo-600"
                  />
                  <span>
                    Cashfree Production Switch (server env{' '}
                    <code className="font-mono">CASHFREE_LIVE_ENABLED</code>{' '}
                    must also be true)
                  </span>
                </label>
              </div>

              {/* Branches roadmap toggles */}
              <div className="pt-2 border-t border-[var(--app-border)] space-y-2">
                <p className="text-xs font-semibold text-[var(--app-ink-muted)]">
                  Department Branches (extensible for AI &amp; DS, AI &amp; ML,
                  Computer Science)
                </p>
                <div className="flex flex-wrap gap-2">
                  {catalogConfig.branches.map((br) => (
                    <button
                      key={br.id}
                      type="button"
                      onClick={() =>
                        setCatalogConfig((prev) => ({
                          ...prev,
                          branches: prev.branches.map((item) =>
                            item.id === br.id
                              ? {
                                  ...item,
                                  enabled: !item.enabled,
                                  comingSoon: item.enabled,
                                }
                              : item,
                          ),
                        }))
                      }
                      className={`min-h-[40px] px-3 py-1.5 rounded-xl border text-xs font-medium cursor-pointer ${
                        br.enabled
                          ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
                          : 'bg-[var(--app-surface-subtle)] border-[var(--app-border)] text-[var(--app-ink-muted)]'
                      }`}
                    >
                      {br.name} · {br.enabled ? 'Active' : 'Upcoming'}
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="button"
                disabled={busyId === 'save-config'}
                onClick={() => void handleSaveCatalogConfig()}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Save className="w-4 h-4" />
                <span>
                  {busyId === 'save-config'
                    ? 'Saving config…'
                    : 'Save batch & capacity settings'}
                </span>
              </button>
            </section>

            {/* Editable Service Prices */}
            <section className="space-y-3">
              <h3 className="text-sm font-bold text-[var(--app-ink-strong)] inline-flex items-center gap-1.5">
                <BookOpen className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                <span>Service Offers &amp; Pricing (Smash Coins)</span>
              </h3>
              {catalogServices.map((svc) => (
                <div
                  key={svc.serviceId}
                  className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-sm font-bold text-[var(--app-ink-strong)]">
                        {svc.title}
                      </div>
                      <div className="text-[11px] font-mono text-[var(--app-ink-soft)]">
                        {svc.serviceId} · v{svc.catalogVersion} ·{' '}
                        {svc.pricingMode === 'from' ? 'From price' : 'Fixed price'}
                      </div>
                    </div>
                    <label className="inline-flex items-center gap-1.5 text-xs text-[var(--app-ink-strong)] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={svc.available}
                        onChange={(e) =>
                          setCatalogServices((prev) =>
                            prev.map((s) =>
                              s.serviceId === svc.serviceId
                                ? { ...s, available: e.target.checked }
                                : s,
                            ),
                          )
                        }
                        className="w-4 h-4 accent-indigo-600"
                      />
                      <span>Available</span>
                    </label>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {svc.variants.map((v) => (
                      <label
                        key={v.variantId}
                        className="block rounded-xl bg-[var(--app-surface-subtle)] border border-[var(--app-border)] p-3 space-y-1 text-xs"
                      >
                        <span className="font-semibold text-[var(--app-ink-strong)]">
                          {v.label} (Coins)
                        </span>
                        <input
                          type="number"
                          min={0}
                          step={1}
                          value={v.priceCoins}
                          onChange={(e) => {
                            const nextPrice = Math.max(
                              0,
                              Math.round(Number(e.target.value) || 0),
                            );
                            setCatalogServices((prev) =>
                              prev.map((s) =>
                                s.serviceId === svc.serviceId
                                  ? {
                                      ...s,
                                      baseCoins:
                                        s.variants[0]?.variantId === v.variantId
                                          ? nextPrice
                                          : s.baseCoins,
                                      variants: s.variants.map((item) =>
                                        item.variantId === v.variantId
                                          ? { ...item, priceCoins: nextPrice }
                                          : item,
                                      ),
                                    }
                                  : s,
                              ),
                            );
                          }}
                          className="w-full min-h-[40px] px-2.5 rounded-lg border border-[var(--app-border-strong)] bg-[var(--app-input-bg)] font-mono text-sm text-[var(--app-ink-strong)]"
                        />
                      </label>
                    ))}
                  </div>

                  <button
                    type="button"
                    disabled={busyId === `svc-${svc.serviceId}`}
                    onClick={() => void handleSaveService(svc)}
                    className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>
                      {busyId === `svc-${svc.serviceId}`
                        ? 'Saving…'
                        : 'Save offer changes'}
                    </span>
                  </button>
                </div>
              ))}
            </section>
          </div>
        )}

        {/* ==================== CASHFREE RECONCILIATION ==================== */}
        {tab === 'reconciliation' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs text-[var(--app-ink-muted)] inline-flex items-center gap-1.5">
                <Receipt className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                <span>
                  Sandbox and production top-ups are separated strictly by
                  environment.
                </span>
              </div>
              <div className="flex gap-1.5">
                {(['all', 'sandbox', 'production'] as const).map((env) => (
                  <button
                    key={env}
                    type="button"
                    onClick={() => setEnvFilter(env)}
                    className={`min-h-[38px] px-3 py-1 rounded-lg text-xs font-mono uppercase cursor-pointer ${
                      envFilter === env
                        ? 'bg-indigo-600 text-white'
                        : 'bg-[var(--app-surface)] border border-[var(--app-border)] text-[var(--app-ink-muted)]'
                    }`}
                  >
                    {env}
                  </button>
                ))}
              </div>
            </div>

            {filteredTopups.length === 0 ? (
              <div className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl p-6 text-sm text-[var(--app-ink-muted)]">
                No top-up intents in this environment yet.
              </div>
            ) : (
              filteredTopups.map((item) => (
                <div
                  key={item.topupOrderId}
                  className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl p-4 space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-xs text-[var(--app-ink-soft)]">
                      {item.topupOrderId} · {item.environment.toUpperCase()} ·{' '}
                      {formatShortDate(item.createdAtMs)}
                    </span>
                    <TopupStatusLabel status={item.status} />
                  </div>
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <div className="text-sm font-bold text-[var(--app-ink-strong)]">
                      {formatInr(item.amountInr)} ({item.amountPaise} paise) →{' '}
                      {formatCoins(item.expectedCoins)}
                    </div>
                    <span className="font-mono text-xs text-[var(--app-ink-muted)]">
                      UID: {item.uid}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px] font-mono text-[var(--app-ink-soft)] bg-[var(--app-surface-subtle)] rounded-xl p-2.5">
                    <div>Provider Order: {item.providerOrderId}</div>
                    <div>CF Order ID: {item.cfOrderId || '—'}</div>
                    <div>Payment ID: {item.providerPaymentId || '—'}</div>
                    <div>Bank Ref: {item.bankReference || '—'}</div>
                    <div>Method: {item.paymentMethodGroup || '—'}</div>
                    <div>Ledger Tx: {item.ledgerTxId || '—'}</div>
                  </div>
                  {item.status !== 'credited' && (
                    <button
                      type="button"
                      disabled={busyId === `topup-${item.topupOrderId}`}
                      onClick={() => void handleRecheckTopup(item.topupOrderId)}
                      className="min-h-[40px] px-3.5 py-1.5 rounded-xl border border-[var(--app-border)] text-xs font-semibold text-[var(--app-ink-strong)] hover:border-indigo-400 cursor-pointer disabled:opacity-50"
                    >
                      {busyId === `topup-${item.topupOrderId}`
                        ? 'Rechecking…'
                        : 'Recheck with Cashfree'}
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        )}

        {/* ==================== ACCESS REQUESTS ==================== */}
        {tab === 'requests' && (
          <div className="space-y-3">
            {displayedRequests.length === 0 ? (
              <div className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl p-6 text-sm text-[var(--app-ink-muted)]">
                No enrollment access requests yet.
              </div>
            ) : (
              displayedRequests.map((req) => (
                <div
                  key={req.requestId}
                  className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl p-4 sm:p-5 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-xs text-[var(--app-ink-soft)]">
                      {req.requestId} · {req.email}
                    </span>
                    <AccessStatusLabel status={req.status} />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-[var(--app-ink-strong)]">
                      {req.fullName} · {req.branch} · {req.semester} ·{' '}
                      {req.division}
                    </h3>
                    <p className="text-xs text-[var(--app-ink-muted)] mt-1 leading-relaxed">
                      {req.reason}
                    </p>
                  </div>
                  {req.status === 'pending' &&
                    !req.requestId.startsWith('DEV-') && (
                      <div className="pt-2 border-t border-[var(--app-border)] flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={busyId === req.requestId}
                          onClick={() =>
                            void handleReviewRequest(req, 'approved')
                          }
                          className="min-h-[44px] px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                        >
                          Approve student
                        </button>
                        <button
                          type="button"
                          disabled={busyId === req.requestId}
                          onClick={() =>
                            void handleReviewRequest(req, 'rejected')
                          }
                          className="min-h-[44px] px-4 py-2 rounded-xl border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-medium cursor-pointer disabled:opacity-60"
                        >
                          Reject
                        </button>
                      </div>
                    )}
                </div>
              ))
            )}
          </div>
        )}

        {/* ==================== STUDENTS ROSTER ==================== */}
        {tab === 'students' && (
          <div className="space-y-3">
            {approvals.length === 0 ? (
              <div className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl p-6 text-sm text-[var(--app-ink-muted)]">
                No student approval records found yet.
              </div>
            ) : (
              approvals.map((student) => (
                <div
                  key={student.uid}
                  className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl p-4 sm:p-5 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-xs text-[var(--app-ink-soft)]">
                      {student.email} · {student.role}
                    </span>
                    <ApprovalStatusLabel status={student.status} />
                  </div>
                  <div className="text-xs text-[var(--app-ink-muted)]">
                    UID: <span className="font-mono">{student.uid}</span>
                    {student.branch && (
                      <>
                        {' · '}
                        {student.branch} · {student.semester} ·{' '}
                        {student.division}
                      </>
                    )}
                  </div>
                  {student.uid !== user?.uid && (
                    <div className="pt-2 border-t border-[var(--app-border)] flex flex-wrap gap-2">
                      {student.status !== 'approved' && (
                        <button
                          type="button"
                          disabled={busyId === student.uid}
                          onClick={() =>
                            void handleStudentApprovalAction(
                              student,
                              'approved',
                            )
                          }
                          className="min-h-[44px] px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                        >
                          <UserCheck className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Approve / Reinstate</span>
                        </button>
                      )}
                      {student.status !== 'suspended' && (
                        <button
                          type="button"
                          disabled={busyId === student.uid}
                          onClick={() =>
                            void handleStudentApprovalAction(
                              student,
                              'suspended',
                            )
                          }
                          className="min-h-[44px] px-3.5 py-2 rounded-xl border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                        >
                          <Ban className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Suspend session</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        )}

        {/* ==================== ALLOWLIST ==================== */}
        {tab === 'allowlist' && (
          <div className="space-y-4">
            <form
              onSubmit={handleAddAllowlist}
              className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl p-4 sm:p-5 space-y-3"
            >
              <h2 className="text-sm font-bold text-[var(--app-ink-strong)]">
                Add verified @tcetmumbai.in to enrollment allowlist
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="email"
                  required
                  value={newAllowEmail}
                  onChange={(e) => setNewAllowEmail(e.target.value)}
                  placeholder="student.name@tcetmumbai.in"
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-[var(--app-border-strong)] bg-[var(--app-input-bg)] text-sm font-mono text-[var(--app-ink-strong)]"
                />
                <input
                  type="text"
                  maxLength={160}
                  value={newAllowNote}
                  onChange={(e) => setNewAllowNote(e.target.value)}
                  placeholder="FE-A · Roll 12 (optional)"
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-[var(--app-border-strong)] bg-[var(--app-input-bg)] text-sm text-[var(--app-ink-strong)]"
                />
              </div>
              <button
                type="submit"
                disabled={busyId === 'add-allowlist'}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>Add to allowlist</span>
              </button>
            </form>

            {allowlist.length === 0 ? (
              <div className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl p-5 text-sm text-[var(--app-ink-muted)]">
                No pre-approved Gmail addresses added yet.
              </div>
            ) : (
              <div className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl divide-y divide-[var(--app-border)]">
                {allowlist.map((item) => (
                  <div
                    key={item.email}
                    className="p-4 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="font-mono text-sm text-[var(--app-ink-strong)] truncate">
                        {item.email}
                      </div>
                      <div className="text-xs text-[var(--app-ink-soft)] mt-0.5">
                        {item.note || 'Pre-approved FE student'} · Added by{' '}
                        {item.addedBy}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={busyId === item.email}
                      onClick={() => void handleRemoveAllowlist(item.email)}
                      aria-label={`Remove ${item.email}`}
                      className="min-h-[44px] min-w-[44px] rounded-xl border border-[var(--app-border)] text-rose-600 dark:text-rose-400 flex items-center justify-center cursor-pointer disabled:opacity-50"
                    >
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ==================== AUDITED ADMIN LOG ==================== */}
        {tab === 'audit' && (
          <div className="space-y-3">
            <div className="text-xs text-[var(--app-ink-muted)] inline-flex items-center gap-1.5">
              <ClipboardList className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              <span>
                Immutable trail of coordinator approvals, suspensions, order
                transitions, catalog edits, and payment reconciliation checks.
              </span>
            </div>
            {auditLogs.length === 0 ? (
              <div className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl p-6 text-sm text-[var(--app-ink-muted)]">
                No audited admin actions recorded yet.
              </div>
            ) : (
              <div className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl divide-y divide-[var(--app-border)]">
                {auditLogs.map((log) => (
                  <div key={log.auditId} className="p-4 space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-mono font-semibold text-indigo-700 dark:text-indigo-300">
                        {log.action}
                      </span>
                      <span className="font-mono text-[var(--app-ink-soft)]">
                        {formatShortDate(log.createdAtMs)} IST
                      </span>
                    </div>
                    <p className="text-sm text-[var(--app-ink-strong)]">
                      {log.summary}
                    </p>
                    <div className="text-xs text-[var(--app-ink-muted)]">
                      <span className="font-semibold">Actor:</span>{' '}
                      <span className="font-mono">{log.actorEmail}</span> ·{' '}
                      <span className="font-semibold">Record:</span>{' '}
                      <span className="font-mono">
                        {log.targetCollection}/{log.targetId}
                      </span>
                    </div>
                    {log.reason && (
                      <div className="text-xs text-[var(--app-ink-soft)]">
                        <span className="font-semibold">Reason:</span>{' '}
                        {log.reason}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ==================== SETUP CHECKLIST ==================== */}
        {tab === 'setup' && (
          <div className="space-y-3">
            {SITE_CONFIG.integrationChecklist.map((item) => (
              <div
                key={item.id}
                className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl p-4 sm:p-5 space-y-1.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-[var(--app-ink-strong)]">
                    {item.name}
                  </h3>
                  <span
                    className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                      item.status === 'connected'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-indigo-700 dark:text-indigo-400'
                    }`}
                  >
                    {item.status === 'connected' ? (
                      <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                    ) : (
                      <Wrench className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    <span>
                      {item.status === 'connected'
                        ? 'Configured'
                        : item.status === 'setup_required'
                          ? 'Setup required'
                          : 'Planned'}
                    </span>
                  </span>
                </div>
                <p className="text-xs sm:text-sm text-[var(--app-ink-muted)]">
                  {item.summary}
                </p>
                <p className="text-xs text-[var(--app-ink)] pt-1">
                  <span className="font-semibold">Next:</span> {item.nextStep}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>
    </AppShell>
  );
}
