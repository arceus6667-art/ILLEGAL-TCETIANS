import { useCallback, useEffect, useRef, useState } from 'react';
import { FastForward } from 'lucide-react';
import { SITE_CONFIG } from '../config/siteConfig';

export type IntroExitReason =
  | 'ended'
  | 'skipped'
  | 'error'
  | 'start_timeout'
  | 'max_duration'
  | 'reduced_motion'
  | 'bypassed';

const BYPASS_QUERY_KEYS = [
  'code',
  'state',
  'authRedirect',
  'mode',
  'oobCode',
  'order_id',
  'cf_id',
  'payment_status',
  'txStatus',
  'cashfree',
];

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function hasSeenIntroInSession(): boolean {
  try {
    return window.sessionStorage.getItem(SITE_CONFIG.media.introSessionKey) === '1';
  } catch {
    return false;
  }
}

export function markIntroSeenInSession(): void {
  try {
    window.sessionStorage.setItem(SITE_CONFIG.media.introSessionKey, '1');
  } catch {
    // Ignore restricted sessionStorage
  }
}

export function clearIntroSeenInSession(): void {
  try {
    window.sessionStorage.removeItem(SITE_CONFIG.media.introSessionKey);
  } catch {
    // Ignore restricted sessionStorage
  }
}

export function shouldBypassIntro(pathname: string, search: string): boolean {
  // Only show intro on the exact public landing path "/"
  if (pathname !== '/') return true;
  if (pathname.startsWith('/__/auth')) return true;

  try {
    if (
      window.sessionStorage.getItem(
        SITE_CONFIG.auth.redirectPendingSessionKey,
      ) === '1'
    ) {
      return true;
    }
  } catch {
    // Ignore storage restrictions
  }

  const params = new URLSearchParams(search);
  if (params.get('intro') === 'fallback' || params.get('intro') === 'skip') {
    return true;
  }
  for (const key of BYPASS_QUERY_KEYS) {
    if (params.has(key)) return true;
  }

  if (prefersReducedMotion()) return true;
  if (hasSeenIntroInSession()) return true;

  return false;
}

interface IntroPreloaderProps {
  onComplete: (reason: IntroExitReason) => void;
  forceReplay?: boolean;
}

export function IntroPreloader({
  onComplete,
  forceReplay = false,
}: IntroPreloaderProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const completedRef = useRef(false);
  const playbackStartedRef = useRef(false);
  const [exiting, setExiting] = useState(false);
  const [progress, setProgress] = useState(0);
  const [audioEnabled, setAudioEnabled] = useState(false);
  const soundTimerRef = useRef<number>(0);

  const finish = useCallback(
    (reason: IntroExitReason) => {
      if (completedRef.current) return;
      completedRef.current = true;
      markIntroSeenInSession();
      videoRef.current?.pause();
      setExiting(true);
      window.setTimeout(() => {
        onComplete(reason);
      }, 160);
    },
    [onComplete],
  );

  useEffect(() => {
    if (!forceReplay && prefersReducedMotion()) {
      finish('reduced_motion');
      return;
    }

    // 2-second start timeout: fall back cleanly if playback cannot begin
    const startTimer = window.setTimeout(() => {
      if (!playbackStartedRef.current) {
        finish('start_timeout');
      }
    }, SITE_CONFIG.media.introStartTimeoutMs);

    // 5-second hard cap even if the media file runs longer
    const maxCapTimer = window.setTimeout(() => {
      if (videoRef.current?.muted !== false) finish('max_duration');
    }, SITE_CONFIG.media.introMaxDurationMs);

    const videoEl = videoRef.current;
    if (videoEl) {
      videoEl.muted = false;
      videoEl.playsInline = true;
      void videoEl.play().then(() => setAudioEnabled(true)).catch(() => {
        videoEl.muted = true;
        void videoEl.play().catch(() => finish('error'));
      });
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        finish('skipped');
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.clearTimeout(startTimer);
      window.clearTimeout(maxCapTimer);
      window.clearTimeout(soundTimerRef.current);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [finish, forceReplay]);

  function playWithSound() {
    const video = videoRef.current;
    if (!video) return;
    video.currentTime = 0;
    video.muted = false;
    setAudioEnabled(true);
    soundTimerRef.current = window.setTimeout(() => finish('max_duration'), SITE_CONFIG.media.introMaxDurationMs);
    void video.play().catch(() => {
      video.muted = true;
      setAudioEnabled(false);
    });
  }

  const handlePlaying = () => {
    playbackStartedRef.current = true;
  };

  const handleTimeUpdate = () => {
    const el = videoRef.current;
    if (!el) return;
    if (el.currentTime > 0.04) {
      playbackStartedRef.current = true;
    }
    const effectiveDuration = Math.min(
      el.duration && Number.isFinite(el.duration)
        ? el.duration
        : SITE_CONFIG.media.introMaxDurationMs / 1000,
      SITE_CONFIG.media.introMaxDurationMs / 1000,
    );
    if (effectiveDuration > 0) {
      setProgress(Math.min(100, (el.currentTime / effectiveDuration) * 100));
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${SITE_CONFIG.brand.name} opening intro`}
      data-testid="intro-preloader"
      className={`fixed inset-0 z-50 bg-[#060B1A] text-white flex flex-col justify-between transition-opacity duration-150 ${
        exiting ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      {/* Top bar with wordmark and accessible skip button */}
      <div className="pt-safe px-4 py-3 flex items-center justify-between gap-3 shrink-0">
        <span className="font-display text-sm font-bold tracking-tight text-white/90 whitespace-nowrap">
          {SITE_CONFIG.brand.name}
        </span>
        <button
          type="button"
          onClick={() => finish('skipped')}
          data-testid="skip-intro-btn"
          className="min-h-[44px] min-w-[44px] px-4 py-2 rounded-xl bg-white/12 hover:bg-white/20 active:scale-[0.98] text-white text-sm font-medium inline-flex items-center gap-2 border border-white/15 transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-400"
        >
          <span>Skip intro</span>
          <FastForward className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      {/* Full-frame uncropped video stage */}
      <div className="flex-1 min-h-0 w-full flex items-center justify-center px-2 sm:px-6">
        <div className="w-full max-w-5xl max-h-full aspect-video flex items-center justify-center bg-[#060B1A] rounded-xl overflow-hidden">
          <video
            ref={videoRef}
            src={SITE_CONFIG.media.introVideoSrc}
            poster={SITE_CONFIG.media.introPosterSrc}
            autoPlay
            muted={!audioEnabled}
            playsInline
            preload="auto"
            onPlaying={handlePlaying}
            onTimeUpdate={handleTimeUpdate}
            onEnded={() => finish('ended')}
            onError={() => finish('error')}
            className="w-full h-full object-contain"
          />
        </div>
      </div>

      {/* Subtle bottom progress track & thumb-friendly secondary skip hint */}
      <div className="pb-safe px-4 pb-5 pt-3 shrink-0">
        <div className="max-w-md mx-auto space-y-3 text-center">
          {!audioEnabled && (
            <button type="button" onClick={playWithSound} className="min-h-11 rounded-lg bg-white px-4 text-sm font-semibold text-slate-900">
              Play with sound
            </button>
          )}
          <div
            className="h-1 w-full bg-white/15 rounded-full overflow-hidden"
            aria-hidden="true"
          >
            <div
              className="h-full bg-indigo-400 transition-[width] duration-150 ease-linear"
              style={{ width: `${progress}%` }}
            />
          </div>
          <p className="text-center text-xs text-slate-300/80">
            Preparing {SITE_CONFIG.brand.name} sign-in…
          </p>
        </div>
      </div>
    </div>
  );
}
