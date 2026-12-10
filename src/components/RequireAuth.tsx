import { Link, Navigate } from 'react-router-dom';
import {
  Ban,
  Clock,
  LogOut,
  ShieldAlert,
  UserCheck,
  XCircle,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { SITE_CONFIG } from '../config/siteConfig';
import { useAuth } from '../context/AuthContext';

export function RequireAuth({ children }: { children: ReactNode }) {
  const {
    user,
    approval,
    accessState,
    logout,
  } = useAuth();

  if (accessState === 'loading') {
    return (
      <div className="min-h-dvh bg-[var(--app-bg)] text-[var(--app-ink)] flex items-center justify-center p-4">
        <div className="text-center space-y-2">
          <div className="w-7 h-7 border-2 border-indigo-600 border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-sm text-[var(--app-ink-muted)]">
            Verifying your session and enrollment status…
          </p>
        </div>
      </div>
    );
  }

  if (accessState === 'unauthenticated' || accessState === 'verify_email') {
    return <Navigate to="/?intro=skip" replace />;
  }

  if (accessState === 'ineligible') {
    return (
      <div className="min-h-dvh bg-[var(--app-bg)] text-[var(--app-ink)] flex items-center justify-center p-4">
        <div
          data-testid="ineligible-account-gate"
          className="max-w-md w-full bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl p-6 space-y-5"
        >
          <div className="w-11 h-11 rounded-xl bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 flex items-center justify-center">
            <ShieldAlert className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-xl font-bold text-[var(--app-ink-strong)]">
              Account not eligible
            </h1>
            <p className="text-sm text-[var(--app-ink-muted)] leading-relaxed">
              You signed in with{' '}
              <span className="font-mono text-xs text-[var(--app-ink-strong)]">
                {user?.email || 'an unverified account'}
              </span>
              . {SITE_CONFIG.brand.name} only accepts verified TCET{' '}
              <span className="font-mono text-xs text-[var(--app-ink-strong)]">
                @tcetmumbai.in
              </span>{' '}
              accounts for student enrollment.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void logout()}
            className="w-full min-h-[48px] px-4 py-3 rounded-xl bg-[#081024] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 hover:bg-[#132245] transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4" aria-hidden="true" />
            <span>Sign out and switch accounts</span>
          </button>
        </div>
      </div>
    );
  }

  if (accessState === 'suspended') {
    return (
      <div className="min-h-dvh bg-[var(--app-bg)] text-[var(--app-ink)] flex items-center justify-center p-4">
        <div
          data-testid="suspended-account-gate"
          className="max-w-md w-full bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl p-6 space-y-5"
        >
          <div className="w-11 h-11 rounded-xl bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 flex items-center justify-center">
            <Ban className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-xl font-bold text-[var(--app-ink-strong)]">
              Access suspended
            </h1>
            <p className="text-sm text-[var(--app-ink-muted)] leading-relaxed">
              Protected student actions for{' '}
              <span className="font-mono text-xs text-[var(--app-ink-strong)]">
                {user?.email}
              </span>{' '}
              have been suspended by a coordinator. Existing sessions cannot
              place orders or view student records until reinstated.
            </p>
            {approval?.reviewNote && (
              <p className="text-xs text-[var(--app-ink)] bg-[var(--app-surface-subtle)] border border-[var(--app-border)] rounded-xl p-3 mt-2">
                <span className="font-semibold">Coordinator note: </span>
                {approval.reviewNote}
              </p>
            )}
          </div>
          <div className="flex flex-col sm:flex-row gap-2.5">
            <a
              href={`mailto:${SITE_CONFIG.support.email}`}
              className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl border border-[var(--app-border-strong)] text-sm font-medium text-[var(--app-ink-strong)] inline-flex items-center justify-center"
            >
              Contact support
            </a>
            <button
              type="button"
              onClick={() => void logout()}
              className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-[#081024] text-white text-sm font-medium inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <LogOut className="w-4 h-4" aria-hidden="true" />
              <span>Sign out</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (
    accessState === 'needs_request' ||
    accessState === 'pending' ||
    accessState === 'rejected'
  ) {
    const isRejected = accessState === 'rejected';
    const isPending = accessState === 'pending';

    return (
      <div className="min-h-dvh bg-[var(--app-bg)] text-[var(--app-ink)] flex items-center justify-center p-4">
        <div
          data-testid={`access-gate-${accessState}`}
          className="max-w-md w-full bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl p-6 space-y-5"
        >
          <div className="w-11 h-11 rounded-xl bg-[var(--app-surface-subtle)] text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
            {isRejected ? (
              <XCircle className="w-5 h-5 text-rose-600 dark:text-rose-400" />
            ) : isPending ? (
              <Clock className="w-5 h-5" />
            ) : (
              <UserCheck className="w-5 h-5" />
            )}
          </div>
          <div className="space-y-1.5">
            <h1 className="text-xl font-bold text-[var(--app-ink-strong)]">
              {isRejected
                ? 'Enrollment request not approved'
                : isPending
                  ? 'Enrollment approval pending'
                  : 'Complete TCET enrollment verification'}
            </h1>
            <p className="text-sm text-[var(--app-ink-muted)] leading-relaxed">
              {isRejected
                ? 'Your previous access request was rejected. Review the note below or submit corrected branch, semester, and division details.'
                : isPending
                  ? `Your TCET email (${user?.email}) is verified. Our student desk is reviewing your TCET enrollment details (${approval?.branch || 'FE'} · ${approval?.semester || 'Sem 1'} · ${approval?.division || 'FE'}).`
                  : `Your TCET email (${user?.email}) is verified, but it isn’t on the TCET first-year allowlist yet. Request access using your branch, semester, and division.`}
            </p>
            {approval?.reviewNote && (
              <p className="text-xs text-[var(--app-ink)] bg-[var(--app-surface-subtle)] border border-[var(--app-border)] rounded-xl p-3 mt-2">
                <span className="font-semibold">Review note: </span>
                {approval.reviewNote}
              </p>
            )}
          </div>
          <div className="flex flex-col sm:flex-row gap-2.5">
            <Link
              to="/request-access"
              className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium inline-flex items-center justify-center transition-colors"
            >
              {isPending ? 'View request status' : 'Request access'}
            </Link>
            <button
              type="button"
              onClick={() => void logout()}
              className="min-h-[44px] px-4 py-2.5 rounded-xl border border-[var(--app-border-strong)] text-sm font-medium text-[var(--app-ink-strong)] inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <LogOut className="w-4 h-4" aria-hidden="true" />
              <span>Sign out</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
