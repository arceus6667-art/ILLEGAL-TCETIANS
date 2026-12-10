import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  createUserWithEmailAndPassword,
  getRedirectResult,
  sendEmailVerification,
  signInWithEmailAndPassword,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
} from 'firebase/auth';
import { SITE_CONFIG } from '../config/siteConfig';
import { auth, googleProvider } from '../lib/firebase';
import {
  checkIsAdminUser,
  ensurePrivateProfile,
  ensureUserProfile,
  subscribeStudentApproval,
  syncStudentApproval,
} from '../lib/firestoreService';
import { isVerifiedStudentEmail } from '../lib/validation';
import type {
  PrivateProfileRecord,
  StudentApprovalRecord,
  UserProfile,
} from '../types/models';
import { useTheme } from './ThemeContext';

export type EffectiveAccessState =
  | 'loading'
  | 'unauthenticated'
  | 'verify_email'
  | 'ineligible'
  | 'needs_request'
  | 'pending'
  | 'rejected'
  | 'suspended'
  | 'approved';

interface AuthContextValue {
  user: User | null;
  profile: UserProfile | null;
  privateProfile: PrivateProfileRecord | null;
  approval: StudentApprovalRecord | null;
  accessState: EffectiveAccessState;
  authReady: boolean;
  isAdmin: boolean;
  signingIn: boolean;
  redirectFallbackSuggested: boolean;
  authError: string | null;
  devFixturesEnabled: boolean;
  setDevFixturesEnabled: (enabled: boolean) => void;
  signInWithGoogle: () => Promise<User | null>;
  signInWithGoogleRedirect: () => Promise<void>;
  signInWithEmail: (email: string, password: string, register: boolean) => Promise<void>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  clearAuthError: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const DEV_FIXTURE_STORAGE_KEY = 'tcet_desk_dev_fixtures';

function readInitialDevFixtures(): boolean {
  if (!SITE_CONFIG.dev.isDevelopmentBuild) return false;
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get('devFixtures') === '1') return true;
    const stored = window.localStorage.getItem(DEV_FIXTURE_STORAGE_KEY);
    if (stored === 'true') return true;
    if (stored === 'false') return false;
  } catch {
    // Ignore storage read errors
  }
  return SITE_CONFIG.dev.defaultFixturesEnabled;
}

function markRedirectPending(pending: boolean): void {
  try {
    if (pending) {
      window.sessionStorage.setItem(
        SITE_CONFIG.auth.redirectPendingSessionKey,
        '1',
      );
    } else {
      window.sessionStorage.removeItem(
        SITE_CONFIG.auth.redirectPendingSessionKey,
      );
    }
  } catch {
    // Ignore storage errors
  }
}

export function isAuthRedirectPending(): boolean {
  try {
    return (
      window.sessionStorage.getItem(
        SITE_CONFIG.auth.redirectPendingSessionKey,
      ) === '1'
    );
  } catch {
    return false;
  }
}

function isLikelyMobileInAppBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /FBAN|FBAV|Instagram|Line\/|Twitter|WhatsApp|Snapchat/i.test(ua);
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const { savedTheme, commitTheme } = useTheme();
  const savedThemeRef = useRef(savedTheme);
  savedThemeRef.current = savedTheme;

  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [privateProfile, setPrivateProfile] =
    useState<PrivateProfileRecord | null>(null);
  const [approval, setApproval] = useState<StudentApprovalRecord | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [emailVerified, setEmailVerified] = useState(false);
  const [approvalHydrated, setApprovalHydrated] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [redirectFallbackSuggested, setRedirectFallbackSuggested] =
    useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [devFixturesEnabled, setDevFixturesState] = useState<boolean>(
    readInitialDevFixtures,
  );

  // Resolve mobile redirect result on boot
  useEffect(() => {
    let active = true;
    getRedirectResult(auth)
      .then(() => {
        if (active) {
          markRedirectPending(false);
        }
      })
      .catch((err) => {
        if (!active) return;
        markRedirectPending(false);
        const code =
          typeof err === 'object' && err !== null && 'code' in err
            ? String((err as { code?: unknown }).code)
            : '';
        if (code && code !== 'auth/no-auth-event') {
          setAuthError(
            'Google redirect sign-in could not complete. Please tap Continue with Google to try again.',
          );
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const hydrateAccount = useCallback(
    async (firebaseUser: User | null) => {
      if (!firebaseUser) {
        setProfile(null);
        setPrivateProfile(null);
        setApproval(null);
        setIsAdmin(false);
        setApprovalHydrated(true);
        return;
      }

      setEmailVerified(firebaseUser.emailVerified);
      setApprovalHydrated(false);
      try {
        const adminFlag = await checkIsAdminUser(firebaseUser);
        setIsAdmin(adminFlag);

        const eligible =
          adminFlag ||
          isVerifiedStudentEmail(
            firebaseUser.email,
            firebaseUser.emailVerified,
          );

        if (!eligible) {
          setApproval(null);
          setProfile(null);
          setPrivateProfile(null);
          setApprovalHydrated(true);
          return;
        }

        const syncedApproval = await syncStudentApproval(firebaseUser);
        setApproval(syncedApproval);

        // Only hydrate full profile & private profile for approved accounts
        if (syncedApproval?.status === 'approved' || adminFlag) {
          const [loadedUser, loadedPrivate] = await Promise.all([
            ensureUserProfile(firebaseUser, 'approved'),
            ensurePrivateProfile(firebaseUser, savedThemeRef.current),
          ]);
          setProfile(loadedUser);
          setPrivateProfile(loadedPrivate);
          commitTheme(loadedPrivate.theme);
        } else {
          setProfile(null);
          setPrivateProfile(null);
        }
      } catch (err) {
        console.error('Failed to hydrate student account:', err);
      } finally {
        setApprovalHydrated(true);
      }
    },
    [commitTheme],
  );

  // Subscribe to Firebase Auth session restore & changes
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
      void hydrateAccount(firebaseUser);
    });
    return unsubscribe;
  }, [hydrateAccount]);

  // Real-time listener on /studentApprovals/{uid} so suspension blocks existing sessions immediately
  useEffect(() => {
    if (!authReady || !user) return;
    const eligible =
      isAdmin || isVerifiedStudentEmail(user.email, user.emailVerified);
    if (!eligible) return;

    const unsubscribe = subscribeStudentApproval(
      user.uid,
      (liveApproval) => {
        setApproval(liveApproval);
        if (liveApproval?.status === 'approved' && !privateProfile) {
          void Promise.all([
            ensureUserProfile(user, 'approved'),
            ensurePrivateProfile(user, savedThemeRef.current),
          ])
            .then(([uDoc, pDoc]) => {
              setProfile(uDoc);
              setPrivateProfile(pDoc);
              commitTheme(pDoc.theme);
            })
            .catch((err) => {
              console.error('Could not hydrate approved profile:', err);
            });
        }
      },
      (err) => {
        console.warn('Approval subscription warning:', err);
      },
    );

    return unsubscribe;
  }, [authReady, user, isAdmin, privateProfile, commitTheme]);

  const setDevFixturesEnabled = useCallback((enabled: boolean) => {
    if (!SITE_CONFIG.dev.isDevelopmentBuild) return;
    setDevFixturesState(enabled);
    try {
      window.localStorage.setItem(
        DEV_FIXTURE_STORAGE_KEY,
        enabled ? 'true' : 'false',
      );
    } catch {
      // Ignore storage write errors
    }
  }, []);

  const signInWithGoogleRedirect = useCallback(async () => {
    setSigningIn(true);
    setAuthError(null);
    markRedirectPending(true);
    try {
      await signInWithRedirect(auth, googleProvider);
    } catch {
      markRedirectPending(false);
      setSigningIn(false);
      setAuthError(
        'Could not start Google redirect sign-in. Make sure this domain is listed in Firebase Authorized Domains.',
      );
    }
  }, []);

  const signInWithGoogle = useCallback(async (): Promise<User | null> => {
    setSigningIn(true);
    setAuthError(null);
    setRedirectFallbackSuggested(false);

    // Embedded mobile WebViews often block popups: use redirect directly
    if (isLikelyMobileInAppBrowser()) {
      await signInWithGoogleRedirect();
      return null;
    }

    try {
      const result = await signInWithPopup(auth, googleProvider);
      await hydrateAccount(result.user);
      return result.user;
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      if (
        code === 'auth/popup-blocked' ||
        code === 'auth/operation-not-supported-in-this-environment'
      ) {
        setRedirectFallbackSuggested(true);
        setAuthError(
          'Your browser blocked the Google popup. Use the full-page mobile redirect option below or allow popups.',
        );
      } else if (
        code === 'auth/popup-closed-by-user' ||
        code === 'auth/cancelled-popup-request'
      ) {
        setAuthError(
          'Sign-in window closed before completing. Tap Continue with Google when ready.',
        );
      } else if (code === 'auth/unauthorized-domain') {
        setAuthError(
          'This domain is not authorized for Firebase Google Sign-In. Add it in Firebase Authentication -> Authorized domains.',
        );
      } else if (code === 'auth/network-request-failed') {
        setAuthError(
          'Network error while contacting Google Sign-In. Check your connection and try again.',
        );
      } else {
        setAuthError('Could not complete Google Sign-In. Please try again.');
      }
      return null;
    } finally {
      setSigningIn(false);
    }
  }, [hydrateAccount, signInWithGoogleRedirect]);

  const signInWithEmail = useCallback(async (email: string, password: string, register: boolean) => {
    const normalized = email.trim().toLowerCase();
    setAuthError(null);
    if (!isVerifiedStudentEmail(normalized, true)) {
      setAuthError('Use your @tcetmumbai.in student email.');
      return;
    }
    setSigningIn(true);
    try {
      if (register) {
        const { user: created } = await createUserWithEmailAndPassword(auth, normalized, password);
        await sendEmailVerification(created);
      } else {
        await signInWithEmailAndPassword(auth, normalized, password);
      }
    } catch (error) {
      const code = typeof error === 'object' && error && 'code' in error ? error.code : '';
      setAuthError(
        code === 'auth/email-already-in-use' ? 'This email already has an account. Use Sign in or Continue with Google.' :
        code === 'auth/weak-password' ? 'Choose a password with at least six characters.' :
        code === 'auth/operation-not-allowed' ? 'Email and password sign-in is awaiting Firebase setup.' :
        'Could not complete email sign-in. Check your details and try again.',
      );
    } finally {
      setSigningIn(false);
    }
  }, []);

  const logout = useCallback(async () => {
    setAuthError(null);
    markRedirectPending(false);
    await signOut(auth);
    setProfile(null);
    setPrivateProfile(null);
    setApproval(null);
    setIsAdmin(false);
  }, []);

  const refreshProfile = useCallback(async () => {
    if (auth.currentUser) {
      await auth.currentUser.reload();
      await auth.currentUser.getIdToken(true);
      await hydrateAccount(auth.currentUser);
    }
  }, [hydrateAccount]);

  const clearAuthError = useCallback(() => setAuthError(null), []);

  const accessState = useMemo<EffectiveAccessState>(() => {
    if (!authReady || (user && !approvalHydrated)) return 'loading';
    if (!user) return 'unauthenticated';
    if (isAdmin) return 'approved';
    if (!emailVerified && isVerifiedStudentEmail(user.email, true)) return 'verify_email';
    if (!isVerifiedStudentEmail(user.email, emailVerified)) {
      return 'ineligible';
    }
    if (!approval) return 'needs_request';
    if (approval.status === 'suspended') return 'suspended';
    if (approval.status === 'rejected') return 'rejected';
    if (approval.status === 'pending') return 'pending';
    return 'approved';
  }, [authReady, user, approvalHydrated, isAdmin, approval, emailVerified]);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      profile,
      privateProfile,
      approval,
      accessState,
      authReady,
      isAdmin,
      signingIn,
      redirectFallbackSuggested,
      authError,
      devFixturesEnabled: SITE_CONFIG.dev.isDevelopmentBuild && devFixturesEnabled,
      setDevFixturesEnabled,
      signInWithGoogle,
      signInWithGoogleRedirect,
      signInWithEmail,
      logout,
      refreshProfile,
      clearAuthError,
    }),
    [
      user,
      profile,
      privateProfile,
      approval,
      accessState,
      authReady,
      isAdmin,
      signingIn,
      redirectFallbackSuggested,
      authError,
      devFixturesEnabled,
      setDevFixturesEnabled,
      signInWithGoogle,
      signInWithGoogleRedirect,
      signInWithEmail,
      logout,
      refreshProfile,
      clearAuthError,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return ctx;
}
