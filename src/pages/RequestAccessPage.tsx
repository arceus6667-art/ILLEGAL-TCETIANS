import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  Ban,
  CheckCircle2,
  Clock,
  LogOut,
  RefreshCw,
  Send,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import { SITE_CONFIG } from '../config/siteConfig';
import { useAuth } from '../context/AuthContext';
import {
  fetchUserAccessRequests,
  submitAccessRequest,
} from '../lib/firestoreService';
import {
  FE_BRANCHES,
  FE_SEMESTERS,
  FIELD_LIMITS,
  type AccessRequestRecord,
} from '../types/models';
import { GoogleSignInButton } from '../components/GoogleSignInButton';
import {
  AccessStatusLabel,
  ApprovalStatusLabel,
  formatShortDate,
} from '../components/StatusLabels';

export function RequestAccessPage() {
  const {
    user,
    approval,
    accessState,
    authReady,
    signingIn,
    redirectFallbackSuggested,
    authError,
    signInWithGoogle,
    signInWithGoogleRedirect,
    logout,
    refreshProfile,
  } = useAuth();

  const [fullName, setFullName] = useState('');
  const [branch, setBranch] = useState<string>(FE_BRANCHES[0]);
  const [semester, setSemester] = useState<string>(FE_SEMESTERS[0]);
  const [division, setDivision] = useState('');
  const [admissionRef, setAdmissionRef] = useState('');
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submittedSuccess, setSubmittedSuccess] = useState(false);
  const [requests, setRequests] = useState<AccessRequestRecord[]>([]);
  const [loadingRequests, setLoadingRequests] = useState(false);

  useEffect(() => {
    if (user?.displayName && !fullName) {
      setFullName(user.displayName);
    }
    if (approval?.branch) setBranch(approval.branch);
    if (approval?.semester) setSemester(approval.semester);
    if (approval?.division && !division) setDivision(approval.division);
  }, [user, approval, fullName, division]);

  useEffect(() => {
    if (
      !authReady ||
      !user ||
      accessState === 'ineligible' ||
      accessState === 'unauthenticated'
    ) {
      return;
    }
    let active = true;
    setLoadingRequests(true);
    fetchUserAccessRequests(user.uid)
      .then((list) => {
        if (active) setRequests(list);
      })
      .catch((err) => {
        console.error('Could not load access requests:', err);
      })
      .finally(() => {
        if (active) setLoadingRequests(false);
      });
    return () => {
      active = false;
    };
  }, [authReady, user, accessState]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setSubmitError(null);

    if (!fullName.trim() || !branch.trim() || !semester.trim() || !division.trim()) {
      setSubmitError(
        'Please complete your full name, branch, semester, and FE division.',
      );
      return;
    }

    setSubmitting(true);
    try {
      const created = await submitAccessRequest({
        user,
        fullName,
        branch,
        semester,
        division,
        admissionRef,
        reason: reason.trim() || 'TCET first-year enrollment verification.',
      });
      setRequests((prev) => [created, ...prev]);
      setSubmittedSuccess(true);
      setReason('');
      await refreshProfile();
    } catch (err) {
      setSubmitError(
        err instanceof Error
          ? err.message
          : 'Could not save your request right now. Please try again.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-dvh bg-[var(--app-bg)] text-[var(--app-ink)] flex flex-col">
      <header className="bg-[var(--app-chrome-bg)] text-white border-b border-[var(--app-chrome-border)] pt-safe">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          <Link
            to={accessState === 'approved' ? '/dashboard' : '/'}
            className="min-h-[44px] inline-flex items-center gap-2 text-sm font-medium text-slate-200 hover:text-white"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span>
              {accessState === 'approved'
                ? 'Dashboard'
                : SITE_CONFIG.brand.name}
            </span>
          </Link>
          <div className="flex items-center gap-3">
            <span className="text-xs text-slate-400 whitespace-nowrap">
              FE Access Status
            </span>
            {user && (
              <button
                type="button"
                onClick={() => void logout()}
                className="min-h-[44px] px-2 text-xs text-indigo-200 hover:text-white inline-flex items-center gap-1 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Sign out</span>
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 w-full max-w-2xl mx-auto px-4 sm:px-6 py-6 sm:py-10 pb-16 space-y-6">
        <div className="space-y-1.5">
          <h1 className="text-2xl font-bold tracking-tight text-[var(--app-ink-strong)]">
            TCET enrollment access
          </h1>
          <p className="text-sm text-[var(--app-ink-muted)] leading-relaxed">
            Sign in with your verified TCET{' '}
            <span className="font-mono text-xs text-[var(--app-ink-strong)]">
              @tcetmumbai.in
            </span>{' '}
            account. Allowlisted accounts enter immediately; otherwise submit
            your branch, semester, and division for coordinator review.
          </p>
        </div>

        {/* Unauthenticated step */}
        {!user && (
          <div className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl p-5 sm:p-6 space-y-4">
            <h2 className="text-base font-bold text-[var(--app-ink-strong)]">
              Step 1: Verify your personal Gmail
            </h2>
            <p className="text-sm text-[var(--app-ink-muted)] leading-relaxed">
              Your TCET email verifies account ownership. Enrollment approval is
              checked separately against our TCET first-year allowlist or admin
              review queue.
            </p>
            {authError && (
              <p
                role="alert"
                className="text-sm text-rose-700 dark:text-rose-200 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 rounded-xl px-3.5 py-2.5"
              >
                {authError}
              </p>
            )}
            <GoogleSignInButton
              variant="dark"
              fullWidth
              loading={signingIn}
              onClick={() => void signInWithGoogle()}
            />
            {redirectFallbackSuggested && (
              <button
                type="button"
                onClick={() => void signInWithGoogleRedirect()}
                className="w-full min-h-[44px] px-4 py-2.5 rounded-xl border border-[var(--app-border-strong)] text-sm font-medium text-[var(--app-ink-strong)] cursor-pointer"
              >
                Continue via mobile redirect instead
              </button>
            )}
          </div>
        )}

        {/* Ineligible account (non-gmail or unverified) */}
        {user && accessState === 'ineligible' && (
          <section className="bg-[var(--app-surface)] border border-rose-300 dark:border-rose-800 rounded-2xl p-5 sm:p-6 space-y-4">
            <div className="flex items-start gap-3">
              <ShieldAlert className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h2 className="text-base font-bold text-[var(--app-ink-strong)]">
                  Verified @tcetmumbai.in account required
                </h2>
                <p className="text-sm text-[var(--app-ink-muted)] leading-relaxed">
                  Currently signed in as{' '}
                  <span className="font-mono text-xs text-[var(--app-ink-strong)]">
                    {user.email}
                  </span>
                  . Non-Gmail or unverified accounts are ineligible for TCET
                  student enrollment.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void logout()}
              className="min-h-[44px] px-4 py-2.5 rounded-xl bg-[#081024] text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
            >
              <LogOut className="w-4 h-4" aria-hidden="true" />
              <span>Sign out and switch account</span>
            </button>
          </section>
        )}

        {/* Current Enrollment Status Banner for eligible signed-in users */}
        {user && accessState !== 'ineligible' && approval && (
          <section className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-[var(--app-ink-soft)]">
                Current enrollment state ·{' '}
                <span className="font-mono">{user.email}</span>
              </span>
              <ApprovalStatusLabel status={approval.status} />
            </div>

            {approval.status === 'approved' && (
              <div className="space-y-3">
                <div className="flex items-start gap-2.5 text-sm text-emerald-700 dark:text-emerald-300">
                  <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />
                  <span>
                    Your TCET first-year access is active. You can place orders,
                    track pickups, and customize your private profile.
                  </span>
                </div>
                <Link
                  to="/dashboard"
                  className="min-h-[44px] px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold inline-flex items-center"
                >
                  Open Student Dashboard
                </Link>
              </div>
            )}

            {approval.status === 'pending' && (
              <div className="space-y-3">
                <div className="flex items-start gap-2.5 text-sm text-[var(--app-ink)]">
                  <Clock className="w-4 h-4 text-indigo-600 dark:text-indigo-400 mt-0.5 shrink-0" />
                  <span>
                    Your request ({approval.branch} · {approval.semester} ·{' '}
                    {approval.division}) is waiting for coordinator review.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => void refreshProfile()}
                  className="min-h-[44px] px-4 py-2 rounded-xl border border-[var(--app-border-strong)] text-xs font-medium text-[var(--app-ink-strong)] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Check approval status</span>
                </button>
              </div>
            )}

            {approval.status === 'rejected' && (
              <div className="flex items-start gap-2.5 text-sm text-amber-800 dark:text-amber-300">
                <XCircle className="w-4 h-4 mt-0.5 shrink-0" />
                <div>
                  <p>
                    Your previous request was rejected. You may submit corrected
                    branch, semester, and division details below.
                  </p>
                  {approval.reviewNote && (
                    <p className="text-xs mt-1 font-medium">
                      Note: {approval.reviewNote}
                    </p>
                  )}
                </div>
              </div>
            )}

            {approval.status === 'suspended' && (
              <div className="flex items-start gap-2.5 text-sm text-rose-700 dark:text-rose-300">
                <Ban className="w-4 h-4 mt-0.5 shrink-0" />
                <div>
                  <p>
                    Your account has been suspended by a coordinator. New access
                    requests and student services are disabled until reinstated.
                  </p>
                  {approval.reviewNote && (
                    <p className="text-xs mt-1 font-medium">
                      Reason: {approval.reviewNote}
                    </p>
                  )}
                </div>
              </div>
            )}
          </section>
        )}

        {/* Enrollment Request Form (shown for needs_request or rejected states) */}
        {user &&
          (accessState === 'needs_request' || accessState === 'rejected') && (
            <form
              onSubmit={handleSubmit}
              className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl p-5 sm:p-6 space-y-4"
            >
              <div className="text-xs text-[var(--app-ink-soft)]">
                Verified Gmail:{' '}
                <span className="font-mono font-medium text-[var(--app-ink-strong)]">
                  {user.email}
                </span>
              </div>

              {submittedSuccess && (
                <div
                  role="status"
                  className="rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 px-4 py-3 text-sm text-emerald-900 dark:text-emerald-200 flex items-start gap-2.5"
                >
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 mt-0.5 shrink-0" />
                  <span>
                    Access request submitted. Coordinators review pending FE
                    requests daily.
                  </span>
                </div>
              )}

              {submitError && (
                <p
                  role="alert"
                  className="text-sm text-rose-700 dark:text-rose-200 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 rounded-xl px-3.5 py-2.5"
                >
                  {submitError}
                </p>
              )}

              <label className="block space-y-1.5">
                <span className="text-sm font-medium text-[var(--app-ink-strong)]">
                  Full name
                </span>
                <input
                  type="text"
                  required
                  maxLength={FIELD_LIMITS.displayNameMax}
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="e.g. Riya Deshmukh"
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-[var(--app-border-strong)] bg-[var(--app-input-bg)] text-sm text-[var(--app-ink-strong)] focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
                />
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="block space-y-1.5 sm:col-span-1">
                  <span className="text-sm font-medium text-[var(--app-ink-strong)]">
                    Branch
                  </span>
                  <select
                    value={branch}
                    onChange={(e) => setBranch(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2.5 rounded-xl border border-[var(--app-border-strong)] bg-[var(--app-input-bg)] text-sm text-[var(--app-ink-strong)] focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
                  >
                    {FE_BRANCHES.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block space-y-1.5">
                  <span className="text-sm font-medium text-[var(--app-ink-strong)]">
                    Semester
                  </span>
                  <select
                    value={semester}
                    onChange={(e) => setSemester(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2.5 rounded-xl border border-[var(--app-border-strong)] bg-[var(--app-input-bg)] text-sm text-[var(--app-ink-strong)] focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
                  >
                    {FE_SEMESTERS.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block space-y-1.5">
                  <span className="text-sm font-medium text-[var(--app-ink-strong)]">
                    Division
                  </span>
                  <input
                    type="text"
                    required
                    maxLength={FIELD_LIMITS.divisionMax}
                    value={division}
                    onChange={(e) => setDivision(e.target.value)}
                    placeholder="FE-A"
                    className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-[var(--app-border-strong)] bg-[var(--app-input-bg)] text-sm text-[var(--app-ink-strong)] focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
                  />
                </label>
              </div>

              <label className="block space-y-1.5">
                <span className="text-sm font-medium text-[var(--app-ink-strong)]">
                  CAP / Admission ref (optional)
                </span>
                <input
                  type="text"
                  maxLength={FIELD_LIMITS.admissionRefMax}
                  value={admissionRef}
                  onChange={(e) => setAdmissionRef(e.target.value)}
                  placeholder="e.g. EN26-10421"
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-[var(--app-border-strong)] bg-[var(--app-input-bg)] text-sm font-mono text-[var(--app-ink-strong)] focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="text-sm font-medium text-[var(--app-ink-strong)]">
                  Short note (optional)
                </span>
                <textarea
                  rows={2}
                  maxLength={FIELD_LIMITS.reasonMax}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="e.g. Admitted in CAP Round 2, Roll 18."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--app-border-strong)] bg-[var(--app-input-bg)] text-sm text-[var(--app-ink-strong)] focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
                />
              </label>

              <button
                type="submit"
                disabled={submitting}
                className="w-full sm:w-auto min-h-[48px] px-5 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
              >
                <Send className="w-4 h-4" aria-hidden="true" />
                <span>
                  {submitting ? 'Submitting…' : 'Submit enrollment request'}
                </span>
              </button>
            </form>
          )}

        {/* Request History */}
        {user && accessState !== 'ineligible' && (
          <section className="space-y-3">
            <h2 className="text-base font-bold text-[var(--app-ink-strong)]">
              Your submitted requests
            </h2>
            {loadingRequests ? (
              <p className="text-sm text-[var(--app-ink-soft)]">
                Loading requests…
              </p>
            ) : requests.length === 0 ? (
              <p className="text-sm text-[var(--app-ink-soft)]">
                No enrollment requests submitted from this account yet.
              </p>
            ) : (
              <div className="space-y-3">
                {requests.map((req) => (
                  <div
                    key={req.requestId}
                    className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl p-4 space-y-1.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono text-xs text-[var(--app-ink-soft)]">
                        {req.requestId}
                      </span>
                      <AccessStatusLabel status={req.status} />
                    </div>
                    <div className="text-sm font-semibold text-[var(--app-ink-strong)]">
                      {req.fullName} · {req.branch} · {req.semester} ·{' '}
                      {req.division}
                    </div>
                    {req.reviewNote && (
                      <p className="text-xs text-[var(--app-ink-muted)]">
                        Review note: {req.reviewNote}
                      </p>
                    )}
                    <div className="text-[11px] text-[var(--app-ink-soft)]">
                      Submitted {formatShortDate(req.createdAtMs)}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
