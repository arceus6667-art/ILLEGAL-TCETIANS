import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Eye, EyeOff, Play } from 'lucide-react';
import { SITE_CONFIG } from '../config/siteConfig';
import { useAuth } from '../context/AuthContext';
import { GoogleSignInButton } from '../components/GoogleSignInButton';
import { IntroPreloader, shouldBypassIntro, type IntroExitReason } from '../components/IntroPreloader';

export function LandingPage() {
  const { user, accessState, isAdmin, authReady, signingIn, authError, redirectFallbackSuggested,
    signInWithEmail, signInWithGoogle, signInWithGoogleRedirect, refreshProfile, clearAuthError, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [showIntro, setShowIntro] = useState(() => !shouldBypassIntro(location.pathname, location.search));
  const [replay, setReplay] = useState(false);
  const [register, setRegister] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [verificationMessage, setVerificationMessage] = useState('');

  useEffect(() => {
    if (accessState === 'approved') navigate(isAdmin ? '/admin' : '/services', { replace: true });
    if (['needs_request', 'pending', 'rejected', 'suspended'].includes(accessState)) {
      navigate('/request-access', { replace: true });
    }
  }, [accessState, isAdmin, navigate]);

  const closeIntro = useCallback((_reason: IntroExitReason) => {
    setShowIntro(false);
    setReplay(false);
  }, []);

  function submitEmail(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void signInWithEmail(email, password, register);
  }

  async function checkVerification() {
    try {
      await refreshProfile();
      if (!user?.emailVerified) setVerificationMessage('Your email is still unverified. Open the verification link, then try again.');
    } catch {
      setVerificationMessage('Could not check verification. Try again in a moment.');
    }
  }

  return (
    <main className="login-layout">
      {authReady && showIntro && !user && <IntroPreloader onComplete={closeIntro} forceReplay={replay} />}
      <div className="login-panel" inert={authReady && showIntro && !user}>
        <div className="login-brand" aria-label={SITE_CONFIG.brand.name}>
          <span className="brand-mark brand-mark-large" aria-hidden="true"><img src="/brand/mascot.webp" alt="" /></span>
          <span>ILLEGAL<br />TCETIANS</span>
        </div>
        {accessState === 'verify_email' ? (
          <div className="login-form">
            <h1 className="text-xl font-semibold">Verify your TCET email</h1>
            <p className="text-sm">Open the verification link sent to {user?.email}, then return here.</p>
            <button className="primary-action" type="button" onClick={() => void checkVerification()}>I verified my email</button>
            {verificationMessage && <p role="status" className="text-sm">{verificationMessage}</p>}
            <button type="button" className="text-sm underline" onClick={() => void logout()}>Use another account</button>
          </div>
        ) : accessState === 'ineligible' ? (
          <div className="login-form">
            <p role="alert">Only @tcetmumbai.in accounts can sign in as students.</p>
            <button className="primary-action" type="button" onClick={() => void logout()}>Use another account</button>
          </div>
        ) : (
          <>
            <div className="login-toggle" role="group" aria-label="Sign-in method">
              <button type="button" aria-pressed={!register} onClick={() => { setRegister(false); clearAuthError(); }}>Sign in</button>
              <button type="button" aria-pressed={register} onClick={() => { setRegister(true); clearAuthError(); }}>Register</button>
            </div>
            <form className="login-form" onSubmit={submitEmail}>
              <label>TCET email
                <input type="email" autoComplete="email" required placeholder="name@tcetmumbai.in" value={email} onChange={(e) => setEmail(e.target.value)} />
              </label>
              <label>Password
                <span className="password-input">
                  <input type={showPassword ? 'text' : 'password'} autoComplete={register ? 'new-password' : 'current-password'} required minLength={6} placeholder="Enter password" value={password} onChange={(e) => setPassword(e.target.value)} />
                  <button type="button" aria-label={showPassword ? 'Hide password' : 'Show password'} onClick={() => setShowPassword(!showPassword)}>
                    {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </span>
              </label>
              <button className="primary-action" type="submit" disabled={signingIn}>
                {signingIn ? 'Please wait…' : register ? 'Create account' : 'Sign in'}
              </button>
            </form>
            <div className="login-divider">or</div>
            <GoogleSignInButton fullWidth loading={signingIn} onClick={() => void signInWithGoogle()} />
            <div className="login-note">
              <p>{SITE_CONFIG.brand.tagline}</p>
              <p>Only @tcetmumbai.in accounts can sign in as students.</p>
            </div>
            {redirectFallbackSuggested && <button type="button" className="mt-4 min-h-11 text-sm underline" onClick={() => void signInWithGoogleRedirect()}>Use Google in this tab</button>}
            {authError && <p role="alert" className="mt-4 text-sm text-rose-700">{authError}</p>}
          </>
        )}
        <button className="login-replay" type="button" onClick={() => { setReplay(true); setShowIntro(true); }}>
          <Play size={14} aria-hidden="true" /> Replay intro
        </button>
      </div>
    </main>
  );
}
