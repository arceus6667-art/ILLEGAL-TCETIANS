import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  CheckCircle2,
  Lock,
  LogOut,
  Monitor,
  Moon,
  RotateCcw,
  Save,
  ShieldCheck,
  Sparkles,
  Sun,
} from 'lucide-react';
import { SITE_CONFIG } from '../config/siteConfig';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { savePrivateProfileAndTheme } from '../lib/firestoreService';
import {
  SOCIAL_PLATFORM_LABELS,
  SOCIAL_PLATFORM_PLACEHOLDERS,
  validateAllSocialLinks,
  validateDisplayName,
} from '../lib/validation';
import {
  FE_BRANCHES,
  FE_SEMESTERS,
  FIELD_LIMITS,
  type SocialLinks,
  type SocialPlatform,
  type ThemePreference,
} from '../types/models';
import { AppShell } from '../components/AppShell';
import { ApprovalStatusLabel } from '../components/StatusLabels';

const THEME_OPTIONS: {
  id: ThemePreference;
  label: string;
  caption: string;
  icon: typeof Sun;
}[] = [
  { id: 'light', label: 'Light', caption: 'Cool-white', icon: Sun },
  { id: 'dark', label: 'Dark', caption: 'Deep slate', icon: Moon },
  { id: 'midnight', label: 'Midnight', caption: 'Obsidian navy', icon: Sparkles },
  { id: 'system', label: 'System', caption: 'Match device', icon: Monitor },
];

const SOCIAL_PLATFORMS: SocialPlatform[] = [
  'linkedin',
  'instagram',
  'facebook',
  'reddit',
];

export function SettingsPage() {
  const {
    user,
    profile,
    privateProfile,
    approval,
    isAdmin,
    devFixturesEnabled,
    setDevFixturesEnabled,
    logout,
    refreshProfile,
  } = useAuth();
  const { savedTheme, activeTheme, previewTheme, commitTheme, revertPreview } =
    useTheme();
  const navigate = useNavigate();

  const [displayName, setDisplayName] = useState('');
  const [branch, setBranch] = useState<string>(FE_BRANCHES[0]);
  const [semester, setSemester] = useState<string>(FE_SEMESTERS[0]);
  const [division, setDivision] = useState('');
  const [rollNumber, setRollNumber] = useState('');
  const [phone, setPhone] = useState('');
  const [socialLinks, setSocialLinks] = useState<SocialLinks>({
    linkedin: '',
    instagram: '',
    facebook: '',
    reddit: '',
  });
  const [selectedTheme, setSelectedTheme] =
    useState<ThemePreference>(savedTheme);
  const [fieldErrors, setFieldErrors] = useState<
    Partial<Record<'displayName' | SocialPlatform, string>>
  >({});
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{
    kind: 'success' | 'error';
    text: string;
  } | null>(null);

  const hydrateFromSaved = () => {
    const src = privateProfile;
    setDisplayName(
      src?.displayName ||
        profile?.displayName ||
        user?.displayName ||
        'TCET Student',
    );
    setBranch(src?.branch || profile?.branch || FE_BRANCHES[0]);
    setSemester(src?.semester || approval?.semester || FE_SEMESTERS[0]);
    setDivision(src?.division || profile?.division || approval?.division || '');
    setRollNumber(src?.rollNumber || profile?.rollNumber || '');
    setPhone(src?.phone || profile?.phone || '');
    setSocialLinks({
      linkedin: src?.socialLinks.linkedin || '',
      instagram: src?.socialLinks.instagram || '',
      facebook: src?.socialLinks.facebook || '',
      reddit: src?.socialLinks.reddit || '',
    });
    const persistedTheme = src?.theme || savedTheme;
    setSelectedTheme(persistedTheme);
    setFieldErrors({});
  };

  useEffect(() => {
    hydrateFromSaved();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [privateProfile?.uid, privateProfile?.updatedAtMs]);

  // Revert any unsaved theme preview if user navigates away without saving
  useEffect(() => {
    return () => {
      revertPreview();
    };
  }, [revertPreview]);

  const isDirty = useMemo(() => {
    const src = privateProfile;
    if (!src) return selectedTheme !== savedTheme;
    return (
      displayName.trim() !== src.displayName ||
      branch !== (src.branch || FE_BRANCHES[0]) ||
      semester !== (src.semester || FE_SEMESTERS[0]) ||
      division.trim() !== src.division ||
      rollNumber.trim() !== src.rollNumber ||
      phone.trim() !== src.phone ||
      socialLinks.linkedin.trim() !== src.socialLinks.linkedin ||
      socialLinks.instagram.trim() !== src.socialLinks.instagram ||
      socialLinks.facebook.trim() !== src.socialLinks.facebook ||
      socialLinks.reddit.trim() !== src.socialLinks.reddit ||
      selectedTheme !== src.theme
    );
  }, [
    privateProfile,
    displayName,
    branch,
    semester,
    division,
    rollNumber,
    phone,
    socialLinks,
    selectedTheme,
    savedTheme,
  ]);

  const handleThemeSelect = (theme: ThemePreference) => {
    setSelectedTheme(theme);
    previewTheme(theme);
    setFeedback(null);
  };

  const handleCancel = () => {
    hydrateFromSaved();
    revertPreview();
    setFeedback({ kind: 'success', text: 'Unsaved changes discarded.' });
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setFeedback(null);

    const nextErrors: Partial<Record<'displayName' | SocialPlatform, string>> =
      {};
    const nameResult = validateDisplayName(displayName);
    if (!nameResult.valid) {
      nextErrors.displayName = nameResult.error;
    }

    const socialResult = validateAllSocialLinks(socialLinks);
    if (!socialResult.valid) {
      Object.assign(nextErrors, socialResult.errors);
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      setFeedback({
        kind: 'error',
        text: 'Fix the highlighted profile fields before saving.',
      });
      return;
    }

    setFieldErrors({});
    setSaving(true);
    try {
      await savePrivateProfileAndTheme(user.uid, {
        displayName: nameResult.normalized,
        branch,
        semester,
        division,
        rollNumber,
        phone,
        socialLinks: socialResult.normalized,
        theme: selectedTheme,
      });
      commitTheme(selectedTheme);
      await refreshProfile();
      setFeedback({ kind: 'success', text: 'Profile and theme saved.' });
    } catch (err) {
      setFeedback({
        kind: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Could not save your profile right now.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleSignOut = async () => {
    revertPreview();
    await logout();
    navigate('/', { replace: true });
  };

  return (
    <AppShell
      title="Profile & Settings"
      subtitle="Private student details, optional social links, and appearance."
    >
      <div className="max-w-2xl space-y-6">
        {/* Compact mobile feedback bar */}
        {feedback && (
          <div
            role={feedback.kind === 'error' ? 'alert' : 'status'}
            data-testid="settings-feedback"
            className={`rounded-xl px-4 py-3 text-sm flex items-center gap-2 border ${
              feedback.kind === 'success'
                ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
                : 'bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
            }`}
          >
            <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{feedback.text}</span>
          </div>
        )}

        {/* Durable Google Identity (separate from editable displayName) */}
        <section className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <div className="text-xs text-[var(--app-ink-soft)]">
                Google identity (read-only)
              </div>
              <div className="text-sm font-bold text-[var(--app-ink-strong)] truncate">
                {privateProfile?.googleName || user?.displayName || 'Google User'}
              </div>
              <div className="text-xs font-mono text-[var(--app-ink-muted)] truncate">
                {privateProfile?.googleEmail || user?.email}
              </div>
            </div>

            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-[var(--app-border-strong)] bg-[var(--app-surface)] hover:bg-[var(--app-surface-subtle)] text-sm font-medium text-[var(--app-ink-strong)] inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
            >
              <LogOut className="w-4 h-4" aria-hidden="true" />
              <span>Sign out</span>
            </button>
          </div>

          <div className="pt-3 border-t border-[var(--app-border)] flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--app-ink-soft)]">
            <span className="font-mono truncate max-w-full">
              UID: {user?.uid}
            </span>
            <ApprovalStatusLabel status={approval?.status || 'approved'} />
          </div>
        </section>

        {/* Editable Private Profile + Social Links + Theme Form */}
        <form onSubmit={handleSave} className="space-y-6">
          {/* Theme Selector */}
          <section className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl p-4 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-[var(--app-ink-strong)]">
                  Appearance theme
                </h2>
                <p className="text-xs text-[var(--app-ink-muted)] mt-0.5">
                  Preview updates immediately. Saved to your account and cached
                  before first paint.
                </p>
              </div>
              {activeTheme !== savedTheme && (
                <span className="text-xs font-medium text-indigo-600 dark:text-indigo-400">
                  Previewing · Save to keep
                </span>
              )}
            </div>

            <div
              role="radiogroup"
              aria-label="Theme preference"
              className="grid grid-cols-2 sm:grid-cols-4 gap-2.5"
            >
              {THEME_OPTIONS.map(({ id, label, caption, icon: Icon }) => {
                const selected = selectedTheme === id;
                return (
                  <button
                    key={id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    data-testid={`theme-option-${id}`}
                    onClick={() => handleThemeSelect(id)}
                    className={`min-h-[68px] p-3 rounded-xl border text-left transition-colors cursor-pointer flex flex-col justify-between gap-1.5 ${
                      selected
                        ? 'border-indigo-600 bg-indigo-600/10 text-[var(--app-ink-strong)]'
                        : 'border-[var(--app-border)] bg-[var(--app-surface-subtle)]/50 text-[var(--app-ink-muted)] hover:border-[var(--app-border-strong)]'
                    }`}
                  >
                    <Icon
                      className={`w-4 h-4 ${
                        selected
                          ? 'text-indigo-600 dark:text-indigo-400'
                          : 'text-[var(--app-ink-soft)]'
                      }`}
                      aria-hidden="true"
                    />
                    <div>
                      <div className="text-xs sm:text-sm font-semibold text-[var(--app-ink-strong)]">
                        {label}
                      </div>
                      <div className="text-[11px] text-[var(--app-ink-soft)]">
                        {caption}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Editable Display Name & FE Details */}
          <section className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl p-4 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-bold text-[var(--app-ink-strong)]">
                Student profile
              </h2>
              <span className="inline-flex items-center gap-1 text-xs text-[var(--app-ink-soft)]">
                <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Private to you</span>
              </span>
            </div>

            <label className="block space-y-1.5">
              <span className="text-sm font-medium text-[var(--app-ink-strong)]">
                Editable display name
              </span>
              <input
                type="text"
                required
                maxLength={FIELD_LIMITS.displayNameMax}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-[var(--app-border-strong)] bg-[var(--app-input-bg)] text-sm text-[var(--app-ink-strong)] focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
              />
              {fieldErrors.displayName && (
                <span className="block text-xs text-rose-600 dark:text-rose-400">
                  {fieldErrors.displayName}
                </span>
              )}
              <span className="block text-xs text-[var(--app-ink-soft)]">
                Stored separately from your Google account name and printed on
                pickup labels.
              </span>
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block space-y-1.5">
                <span className="text-sm font-medium text-[var(--app-ink-strong)]">
                  Branch
                </span>
                <select
                  value={branch}
                  onChange={(e) => setBranch(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-[var(--app-border-strong)] bg-[var(--app-input-bg)] text-sm text-[var(--app-ink-strong)] focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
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
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-[var(--app-border-strong)] bg-[var(--app-input-bg)] text-sm text-[var(--app-ink-strong)] focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
                >
                  {FE_SEMESTERS.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1.5">
                <span className="text-sm font-medium text-[var(--app-ink-strong)]">
                  FE Division
                </span>
                <input
                  type="text"
                  maxLength={FIELD_LIMITS.divisionMax}
                  value={division}
                  onChange={(e) => setDivision(e.target.value)}
                  placeholder="FE-A"
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-[var(--app-border-strong)] bg-[var(--app-input-bg)] text-sm text-[var(--app-ink-strong)] focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="text-sm font-medium text-[var(--app-ink-strong)]">
                  Roll number
                </span>
                <input
                  type="text"
                  maxLength={FIELD_LIMITS.rollNumberMax}
                  value={rollNumber}
                  onChange={(e) => setRollNumber(e.target.value)}
                  placeholder="24"
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-[var(--app-border-strong)] bg-[var(--app-input-bg)] text-sm font-mono text-[var(--app-ink-strong)] focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
                />
              </label>
            </div>

            <label className="block space-y-1.5">
              <span className="text-sm font-medium text-[var(--app-ink-strong)]">
                Phone / WhatsApp (optional)
              </span>
              <input
                type="tel"
                maxLength={FIELD_LIMITS.phoneMax}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+91 98XXXXXXXX"
                className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-[var(--app-border-strong)] bg-[var(--app-input-bg)] text-sm font-mono text-[var(--app-ink-strong)] focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
              />
            </label>
          </section>

          {/* Optional Social Profile URLs */}
          <section className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl p-4 sm:p-6 space-y-4">
            <div>
              <h2 className="text-base font-bold text-[var(--app-ink-strong)]">
                Optional social links
              </h2>
              <p className="text-xs text-[var(--app-ink-muted)] mt-0.5">
                HTTPS links to official platform domains only. Kept strictly
                private to your account by default.
              </p>
            </div>

            <div className="space-y-3.5">
              {SOCIAL_PLATFORMS.map((platform) => (
                <label key={platform} className="block space-y-1.5">
                  <span className="text-sm font-medium text-[var(--app-ink-strong)]">
                    {SOCIAL_PLATFORM_LABELS[platform]} URL
                  </span>
                  <input
                    type="url"
                    inputMode="url"
                    maxLength={FIELD_LIMITS.socialUrlMax}
                    value={socialLinks[platform]}
                    onChange={(e) =>
                      setSocialLinks((prev) => ({
                        ...prev,
                        [platform]: e.target.value,
                      }))
                    }
                    placeholder={SOCIAL_PLATFORM_PLACEHOLDERS[platform]}
                    className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-[var(--app-border-strong)] bg-[var(--app-input-bg)] text-sm font-mono text-[var(--app-ink-strong)] focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
                  />
                  {fieldErrors[platform] && (
                    <span className="block text-xs text-rose-600 dark:text-rose-400">
                      {fieldErrors[platform]}
                    </span>
                  )}
                </label>
              ))}
            </div>
          </section>

          {/* Clear Save & Cancel Actions */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
            <button
              type="submit"
              disabled={saving}
              data-testid="save-profile-btn"
              className="flex-1 sm:flex-none min-h-[48px] px-6 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
            >
              <Save className="w-4 h-4" aria-hidden="true" />
              <span>{saving ? 'Saving…' : 'Save changes'}</span>
            </button>
            <button
              type="button"
              disabled={saving || !isDirty}
              onClick={handleCancel}
              data-testid="cancel-profile-btn"
              className="min-h-[48px] px-5 py-3 rounded-xl border border-[var(--app-border-strong)] bg-[var(--app-surface)] hover:bg-[var(--app-surface-subtle)] text-sm font-medium text-[var(--app-ink-strong)] inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <RotateCcw className="w-4 h-4" aria-hidden="true" />
              <span>Cancel</span>
            </button>
          </div>
        </form>

        {/* Quick Links (Admin & Request Access) */}
        <section className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl divide-y divide-[var(--app-border)]">
          {(isAdmin || SITE_CONFIG.dev.isDevelopmentBuild) && (
            <Link
              to="/admin"
              className="min-h-[56px] px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 hover:bg-[var(--app-surface-subtle)] transition-colors rounded-t-2xl"
            >
              <div className="flex items-center gap-3">
                <ShieldCheck
                  className="w-5 h-5 text-indigo-600 dark:text-indigo-400 shrink-0"
                  aria-hidden="true"
                />
                <div>
                  <div className="text-sm font-semibold text-[var(--app-ink-strong)]">
                    Admin Operations Desk
                  </div>
                  <div className="text-xs text-[var(--app-ink-soft)]">
                    Allowlist, enrollment approvals, suspensions, orders
                  </div>
                </div>
              </div>
              <span className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 whitespace-nowrap">
                Open →
              </span>
            </Link>
          )}

          <Link
            to="/request-access"
            className="min-h-[56px] px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 hover:bg-[var(--app-surface-subtle)] transition-colors rounded-b-2xl"
          >
            <div>
              <div className="text-sm font-semibold text-[var(--app-ink-strong)]">
                Enrollment Status & Requests
              </div>
              <div className="text-xs text-[var(--app-ink-soft)]">
                View your TCET verification record
              </div>
            </div>
            <span className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 whitespace-nowrap">
              View →
            </span>
          </Link>
        </section>

        {/* Explicit Development-Only Fixture Switch */}
        {SITE_CONFIG.dev.isDevelopmentBuild && (
          <section className="rounded-2xl bg-[var(--app-surface-subtle)] border border-[var(--app-border)] p-4 sm:p-5 flex items-center justify-between gap-4">
            <div className="space-y-0.5">
              <div className="text-sm font-bold text-[var(--app-ink-strong)]">
                Development fixture data
              </div>
              <p className="text-xs text-[var(--app-ink-muted)]">
                Local DEV build only. Disabled in production builds.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={devFixturesEnabled}
              onClick={() => setDevFixturesEnabled(!devFixturesEnabled)}
              className={`min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                devFixturesEnabled
                  ? 'bg-indigo-600 text-white'
                  : 'bg-[var(--app-surface)] border border-[var(--app-border-strong)] text-[var(--app-ink-strong)]'
              }`}
            >
              {devFixturesEnabled ? 'Fixtures ON' : 'Fixtures OFF'}
            </button>
          </section>
        )}

        <p className="text-xs text-[var(--app-ink-soft)] leading-relaxed">
          {SITE_CONFIG.brand.disclaimer} Support:{' '}
          <a
            href={`mailto:${SITE_CONFIG.support.email}`}
            className="underline text-[var(--app-ink-strong)]"
          >
            {SITE_CONFIG.support.email}
          </a>{' '}
          · {SITE_CONFIG.support.whatsappLabel}
        </p>
      </div>
    </AppShell>
  );
}
