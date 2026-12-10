import { Link, NavLink, useLocation } from 'react-router-dom';
import {
  Coins,
  HelpCircle,
  Handshake,
  LayoutGrid,
  Package,
  Settings,
  ShieldCheck,
  ShoppingBag,
  User,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { SITE_CONFIG } from '../config/siteConfig';
import { useAuth } from '../context/AuthContext';
import { usePartner } from '../lib/partners';

interface AppShellProps {
  title: string;
  subtitle?: string;
  action?: ReactNode;
  hideBottomNav?: boolean;
  children: ReactNode;
}

const DESKTOP_NAV = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutGrid },
  { to: '/services', label: 'Services', icon: ShoppingBag },
  { to: '/orders', label: 'My Orders', icon: Package },
  { to: '/wallet', label: 'Smash Coins', icon: Coins },
  { to: '/help', label: 'Help', icon: HelpCircle },
  { to: '/settings', label: 'Settings', icon: Settings },
] as const;

const MOBILE_BOTTOM_NAV = [
  { to: '/services', label: 'Services', icon: ShoppingBag },
  { to: '/orders', label: 'Orders', icon: Package },
  { to: '/wallet', label: 'Wallet', icon: Coins },
  { to: '/settings', label: 'Profile', icon: User },
] as const;

export function AppShell({
  title,
  subtitle,
  action,
  hideBottomNav = false,
  children,
}: AppShellProps) {
  const { user, profile, privateProfile, isAdmin, devFixturesEnabled } =
    useAuth();
  const location = useLocation();
  const { partner } = usePartner(user?.uid);
  const partnerNav = { to: '/partner', label: partner ? 'Partner' : 'Join as a Partner', icon: Handshake };
  const desktopNav = [...DESKTOP_NAV, partnerNav];
  const mobileNav = [...MOBILE_BOTTOM_NAV, partnerNav];

  const studentLabel =
    privateProfile?.displayName ||
    profile?.displayName ||
    user?.displayName ||
    user?.email ||
    'Student';
  const divisionLabel =
    privateProfile?.division || profile?.division || 'FE Student';
  const coinCount = profile?.smashCoins ?? 0;

  return (
    <div className="min-h-dvh bg-[var(--app-bg)] text-[var(--app-ink)] flex flex-col md:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex md:w-64 md:shrink-0 md:flex-col bg-[var(--app-chrome-bg)] text-white border-r border-[var(--app-chrome-border)] sticky top-0 h-dvh">
        <div className="px-6 pt-6 pb-5 border-b border-white/10">
          <Link
            to="/dashboard"
            className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap inline-block"
          >
            {SITE_CONFIG.brand.name}
          </Link>
          <p className="mt-1 text-xs text-slate-300/80 leading-snug">
            TCET First-Year Student Services
          </p>
        </div>

        <nav
          aria-label="Primary navigation"
          className="flex-1 px-3 py-4 space-y-1 overflow-y-auto"
        >
          {desktopNav.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) =>
                `min-h-[44px] px-3.5 py-2.5 rounded-xl text-sm font-medium flex items-center gap-3 transition-colors whitespace-nowrap ${
                  isActive
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-300 hover:bg-white/8 hover:text-white'
                }`
              }
            >
              <Icon className="w-[18px] h-[18px] shrink-0" aria-hidden="true" />
              <span>{label}</span>
            </NavLink>
          ))}

          {isAdmin && (
            <NavLink
              to="/admin"
              className={({ isActive }) =>
                `min-h-[44px] px-3.5 py-2.5 rounded-xl text-sm font-medium flex items-center gap-3 transition-colors whitespace-nowrap mt-3 ${
                  isActive
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-300 hover:bg-white/8 hover:text-white'
                }`
              }
            >
              <ShieldCheck
                className="w-[18px] h-[18px] shrink-0"
                aria-hidden="true"
              />
              <span>Admin Desk</span>
            </NavLink>
          )}
        </nav>

        <div className="p-4 border-t border-white/10 space-y-3">
          <Link
            to="/wallet"
            className="block rounded-xl bg-white/6 border border-white/10 px-3.5 py-3 hover:border-indigo-400/50 transition-colors"
          >
            <div className="text-xs text-slate-300/80">
              {SITE_CONFIG.smashCoins.name}
            </div>
            <div className="mt-0.5 font-mono text-lg font-semibold tabular-nums text-white">
              {coinCount} coins
            </div>
          </Link>

          <Link
            to="/settings"
            className="flex items-center gap-3 px-2 py-1.5 rounded-lg hover:bg-white/8 transition-colors min-w-0"
          >
            <div className="w-8 h-8 rounded-full bg-indigo-500/30 border border-indigo-300/30 text-indigo-100 text-xs font-semibold flex items-center justify-center shrink-0">
              {studentLabel.slice(0, 1).toUpperCase()}
            </div>
            <div className="min-w-0">
              <div className="text-sm font-medium text-white truncate">
                {studentLabel}
              </div>
              <div className="text-xs text-slate-400 truncate">
                {divisionLabel}
              </div>
            </div>
          </Link>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Mobile non-fixed top header */}
        <header className="portal-mobile-header md:hidden">
          <Link to="/services" className="flex min-h-11 items-center gap-2 font-display text-xs font-bold">
            <span className="brand-mark" aria-hidden="true"><img src="/brand/mascot.webp" alt="" /></span>
            {SITE_CONFIG.brand.name}
          </Link>
          <div className="flex items-center gap-2">
            {isAdmin && location.pathname !== '/admin' && (
              <Link to="/admin" className="grid min-h-11 place-items-center" aria-label="Admin dashboard"><ShieldCheck size={18} /></Link>
            )}
            <Link to="/wallet" className="flex min-h-11 items-center gap-1.5 text-xs" aria-label={`Wallet, ${coinCount} coins`}>
              <Coins size={16} aria-hidden="true" /> {coinCount} coins
            </Link>
          </div>
        </header>

        {devFixturesEnabled && (
          <div className="bg-indigo-950 text-indigo-100 px-4 py-2 text-xs flex flex-wrap items-center justify-between gap-2">
            <span>
              Development fixture mode is active. Sample records are shown
              locally.
            </span>
            <Link
              to="/settings"
              className="underline font-medium text-white whitespace-nowrap"
            >
              Manage in Settings
            </Link>
          </div>
        )}

        <main
          className={`flex-1 w-full max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-7 ${
            hideBottomNav ? 'pb-10' : 'pb-nav-safe md:pb-10'
          }`}
        >
          <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3 mb-6">
            <div className="min-w-0">
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--app-ink-strong)]">
                {title}
              </h1>
              {subtitle && (
                <p className="mt-1 text-sm text-[var(--app-ink-muted)] leading-relaxed">
                  {subtitle}
                </p>
              )}
            </div>
            {action && <div className="shrink-0">{action}</div>}
          </div>

          {children}
        </main>
      </div>

      {/* Mobile Fixed Bottom Navigation Bar (Services, Orders, Wallet, Profile) */}
      {!hideBottomNav && (
        <nav
          aria-label="Mobile navigation"
          data-testid="mobile-bottom-nav"
          style={{ backgroundColor: 'var(--app-nav-bg)' }}
          className="md:hidden fixed bottom-0 left-0 right-0 z-40 backdrop-blur-md border-t border-[var(--app-border)] pb-safe"
        >
          <div className="grid grid-cols-5 min-h-[60px] max-w-lg mx-auto">
            {mobileNav.map(({ to, label, icon: Icon }) => (
              <NavLink
                key={to}
                to={to}
                className={({ isActive }) =>
                  `min-h-[44px] flex flex-col items-center justify-center gap-0.5 px-0.5 text-center leading-tight text-[10px] font-medium transition-colors ${
                    isActive
                      ? 'text-[var(--app-accent)]'
                      : 'text-[var(--app-ink-soft)] hover:text-[var(--app-ink-strong)]'
                  }`
                }
              >
                {({ isActive }) => (
                  <>
                    <Icon
                      className={`w-5 h-5 ${
                        isActive ? 'stroke-[2.25]' : 'stroke-[1.75]'
                      }`}
                      aria-hidden="true"
                    />
                    <span>{label}</span>
                  </>
                )}
              </NavLink>
            ))}
          </div>
        </nav>
      )}
    </div>
  );
}
