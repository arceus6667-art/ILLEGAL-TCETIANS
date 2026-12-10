import { Link, useLocation } from 'react-router-dom';
import {
  ArrowLeft,
  Ban,
  Clock,
  Lock,
  LogOut,
  ShieldAlert,
  UserCheck,
  XCircle,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { SITE_CONFIG } from '../config/siteConfig';
import { useAuth } from '../context/AuthContext';
import { GoogleSignInButton } from './GoogleSignInButton';

export function RequireAuth({ children }: { children: ReactNode }) {
  const {
    user,
    approval,
    accessState,
    signingIn,
    redirectFallbackSuggested,
    authError,
    signInWithGoogle,
    signInWithGoogleRedirect,
    logout,
  } = useAuth();
  const location = useLocation();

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

  if (accessState === 'unauthenticated') {
    return (
      <div className="min-h-dvh bg-[var(--app-bg)] text-[var(--app-ink)] flex flex-col justify-between p-4 sm:p-6">
        <div className="max-w-md w-full mx-auto pt-4">
          <Link
            to="/"
            className="min-h-[44px] inline-flex items-center gap-2 text-sm font-medium text-[var(--app-ink-muted)] hover:text-[var(--app-ink-strong)]"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span>Back to {SITE_CONFIG.brand.name}</span>
          </Link>
        </div>

        <div className="max-w-md w-full mx-auto bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl p-6 space-y-5 my-8">
          <div className="w-11 h-11 rounded-xl bg-[var(--app-surface-subtle)] text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
            <Lock className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-xl font-bold text-[var(--app-ink-strong)]">
              Sign in with Gmail
            </h1>
            <p className="text-sm text-[var(--app-ink-muted)] leading-relaxed">
              Sign in with your verified personal{' '}
              <span className="font-mono text-xs text-[var(--app-ink-strong)]">
                @gmail.com
              </span>{' '}
              account to open{' '}
              <span className="font-mono text-xs text-[var(--app-ink-strong)]">
                {location.pathname}
              </span>
              .
            </p>
          </div>

          {authError && (
            <p
              role="alert"
              className="text-sm text-rose-700 dark:text-rose-200 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 rounded-xl px-3.5 py-2.5"
            >
              {authError}
            </p>
          )}

          <div className="space-y-2.5">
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
                className="w-full min-h-[44px] px-4 py-2.5 rounded-xl border border-[var(--app-border-strong)] bg-[var(--app-surface-subtle)] text-sm font-medium text-[var(--app-ink-strong)] cursor-pointer"
              >
                Continue via mobile redirect instead
              </button>
            )}
          </div>

          <p className="text-xs text-[var(--app-ink-soft)] text-center">
            Need TCET first-year enrollment approval?{' '}
            <Link
              to="/request-access"
              className="text-indigo-600 dark:text-indigo-400 font-medium underline"
            >
              Request access
            </Link>
          </p>
        </div>

        <footer className="text-center text-xs text-[var(--app-ink-soft)] pb-safe">
          {SITE_CONFIG.brand.name} · {SITE_CONFIG.support.email}
        </footer>
      </div>
    );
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
              . {SITE_CONFIG.brand.name} only accepts verified personal{' '}
              <span className="font-mono text-xs text-[var(--app-ink-strong)]">
                @gmail.com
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
            <span>Sign out and switch to Gmail</span>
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
                  ? `Your Gmail (${user?.email}) is verified. Our student desk is reviewing your TCET enrollment details (${approval?.branch || 'FE'} · ${approval?.semester || 'Sem 1'} · ${approval?.division || 'FE'}).`
                  : `Your Gmail (${user?.email}) is verified, but it isn’t on the TCET first-year allowlist yet. Request access using your branch, semester, and division.`}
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
