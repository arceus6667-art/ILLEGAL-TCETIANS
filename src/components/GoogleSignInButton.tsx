import { Loader2 } from 'lucide-react';

interface GoogleSignInButtonProps {
  onClick: () => void;
  loading?: boolean;
  disabled?: boolean;
  variant?: 'light' | 'dark';
  fullWidth?: boolean;
  label?: string;
}

export function GoogleSignInButton({
  onClick,
  loading = false,
  disabled = false,
  variant = 'light',
  fullWidth = false,
  label = 'Continue with Google',
}: GoogleSignInButtonProps) {
  const styles =
    variant === 'light'
      ? 'bg-white text-[#081024] hover:bg-slate-50 border border-white/90 shadow-sm'
      : 'bg-[#081024] text-white hover:bg-[#132245] border border-[#1D315E]';

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled || loading}
      data-testid="continue-with-google-btn"
      className={`min-h-[48px] px-5 py-3 rounded-xl font-medium text-sm sm:text-base inline-flex items-center justify-center gap-3 transition-all active:scale-[0.99] disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 ${styles} ${
        fullWidth ? 'w-full' : ''
      }`}
    >
      {loading ? (
        <Loader2 className="w-5 h-5 animate-spin shrink-0" aria-hidden="true" />
      ) : (
        <svg
          className="w-5 h-5 shrink-0"
          viewBox="0 0 24 24"
          aria-hidden="true"
        >
          <path
            fill="#4285F4"
            d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
          />
          <path
            fill="#34A853"
            d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
          />
          <path
            fill="#FBBC05"
            d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
          />
          <path
            fill="#EA4335"
            d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
          />
        </svg>
      )}
      <span>{loading ? 'Signing in…' : label}</span>
    </button>
  );
}
