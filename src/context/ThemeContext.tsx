import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { isValidThemePreference } from '../lib/validation';
import type { ResolvedTheme, ThemePreference } from '../types/models';

export const THEME_CACHE_KEY = 'tcet_desk_theme_v1';

interface ThemeContextValue {
  /** Last saved theme preference (synced to Firestore + local cache). */
  savedTheme: ThemePreference;
  /** Currently active theme on screen (may differ while previewing unsaved theme). */
  activeTheme: ThemePreference;
  /** Resolved concrete palette applied to <html data-theme="..."> */
  resolvedTheme: ResolvedTheme;
  /** Live-preview a theme without writing to Firestore or localStorage yet. */
  previewTheme: (theme: ThemePreference) => void;
  /** Commit a theme as the saved preference and update local pre-paint cache. */
  commitTheme: (theme: ThemePreference) => void;
  /** Revert any live preview back to the last saved theme. */
  revertPreview: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

function readCachedTheme(): ThemePreference {
  try {
    const raw = window.localStorage.getItem(THEME_CACHE_KEY);
    if (isValidThemePreference(raw)) {
      return raw;
    }
  } catch {
    // Ignore storage read errors
  }
  return 'system';
}

export function writeCachedTheme(theme: ThemePreference): void {
  try {
    window.localStorage.setItem(THEME_CACHE_KEY, theme);
  } catch {
    // Ignore storage write errors
  }
}

export function resolveThemePalette(pref: ThemePreference): ResolvedTheme {
  if (pref !== 'system') return pref;
  if (
    typeof window !== 'undefined' &&
    window.matchMedia &&
    window.matchMedia('(prefers-color-scheme: dark)').matches
  ) {
    return 'dark';
  }
  return 'light';
}

export function applyThemeToDocument(pref: ThemePreference): ResolvedTheme {
  const resolved = resolveThemePalette(pref);
  if (typeof document === 'undefined') return resolved;

  const root = document.documentElement;
  root.setAttribute('data-theme', resolved);
  root.setAttribute('data-theme-pref', pref);

  if (resolved === 'dark' || resolved === 'midnight') {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }

  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute(
      'content',
      resolved === 'midnight'
        ? '#040712'
        : resolved === 'dark'
          ? '#0B1325'
          : '#081024',
    );
  }
  return resolved;
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [savedTheme, setSavedTheme] = useState<ThemePreference>(readCachedTheme);
  const [previewingTheme, setPreviewingTheme] =
    useState<ThemePreference | null>(null);
  const [systemTick, setSystemTick] = useState(0);

  const activeTheme = previewingTheme ?? savedTheme;

  // Listen to OS dark mode changes when preference is "system"
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = () => setSystemTick((n) => n + 1);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);

  const resolvedTheme = useMemo(() => {
    void systemTick;
    return applyThemeToDocument(activeTheme);
  }, [activeTheme, systemTick]);

  const previewTheme = useCallback((theme: ThemePreference) => {
    setPreviewingTheme(theme);
  }, []);

  const commitTheme = useCallback((theme: ThemePreference) => {
    setSavedTheme(theme);
    setPreviewingTheme(null);
    writeCachedTheme(theme);
  }, []);

  const revertPreview = useCallback(() => {
    setPreviewingTheme(null);
  }, []);

  const value = useMemo<ThemeContextValue>(
    () => ({
      savedTheme,
      activeTheme,
      resolvedTheme,
      previewTheme,
      commitTheme,
      revertPreview,
    }),
    [
      savedTheme,
      activeTheme,
      resolvedTheme,
      previewTheme,
      commitTheme,
      revertPreview,
    ],
  );

  return (
    <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return ctx;
}
