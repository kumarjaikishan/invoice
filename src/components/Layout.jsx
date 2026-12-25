import { useMemo, useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import {
  LuHistory,
  LuMenu,
  LuMoon,
  LuPackage,
  LuReceipt,
  LuScanBarcode,
  LuSettings,
  LuSmartphone,
  LuSun,
  LuVolume2,
  LuVolumeX,
  LuX,
} from 'react-icons/lu';
import { useStore } from '../context/StoreContext';
import { useScanner } from '../modules/scanner/ScannerContext';
import { ToastStack } from './Toast';

export function Layout() {
  const { settings, toggleTheme, updateSettings, draftTotals, products, invoices } = useStore();
  const { isMobileConnected, activeSession, startSession, setShowModal, loading: scannerLoading } = useScanner();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const lowStockCount = useMemo(
    () => products.filter((p) => p.stock <= 5).length,
    [products]
  );

  const pendingCount = useMemo(
    () => invoices.filter((i) => i.status === 'Pending').length,
    [invoices]
  );

  const navItems = [
    {
      to: '/',
      label: 'Billing',
      icon: LuReceipt,
      badge: draftTotals.itemCount > 0 ? draftTotals.itemCount : null,
      badgeTone: 'neutral',
      end: true,
    },
    {
      to: '/catalog',
      label: 'Catalog',
      icon: LuPackage,
      badge: lowStockCount > 0 ? lowStockCount : null,
      badgeTone: 'amber',
    },
    {
      to: '/history',
      label: 'History',
      icon: LuHistory,
      badge: pendingCount > 0 ? pendingCount : null,
      badgeTone: 'blue',
    },
    {
      to: '/settings',
      label: 'Settings',
      icon: LuSettings,
      badge: null,
    },
  ];

  const badgeStyles = {
    neutral: 'bg-zinc-200 text-zinc-800 dark:bg-zinc-800 dark:text-zinc-200',
    amber: 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-400',
    blue: 'bg-blue-100 text-blue-700 dark:bg-blue-500/15 dark:text-blue-400',
  };

  return (
    <div className="flex min-h-screen flex-col md:flex-row bg-canvas text-foreground">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex md:w-56 md:flex-col md:fixed md:inset-y-0 border-r border-border bg-surface print:hidden">
        <div className="flex h-14 items-center gap-2.5 border-b border-border px-4">
          <div className="flex h-7 w-7 items-center justify-center rounded-md bg-foreground text-surface">
            <LuScanBarcode className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold tracking-tight text-foreground">
              InvoiceDesk
            </div>
            <div className="truncate text-[11px] text-muted">
              {settings.businessName}
            </div>
          </div>
        </div>

        <nav className="flex-1 space-y-0.5 p-2.5" aria-label="Primary navigation">
          {navItems.map(({ to, label, icon: Icon, badge, badgeTone, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                `group flex items-center justify-between rounded-md px-2.5 py-2 text-sm transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                  isActive
                    ? 'bg-subtle font-medium text-foreground'
                    : 'text-muted hover:bg-subtle/60 hover:text-foreground'
                }`
              }
            >
              {({ isActive }) => (
                <>
                  <span className="flex items-center gap-2.5">
                    <Icon
                      className={`h-4 w-4 ${
                        isActive ? 'text-accent' : 'text-muted group-hover:text-foreground'
                      }`}
                    />
                    {label}
                  </span>
                  {badge !== null && (
                    <span
                      className={`rounded px-1.5 py-0.5 text-[11px] font-medium tabular-nums ${
                        badgeStyles[badgeTone] || badgeStyles.neutral
                      }`}
                    >
                      {badge}
                    </span>
                  )}
                </>
              )}
            </NavLink>
          ))}
        </nav>

        <div className="border-t border-border p-2.5 space-y-1">
          <button
            type="button"
            onClick={() => (activeSession ? setShowModal(true) : startSession())}
            disabled={scannerLoading}
            className={`flex w-full items-center justify-between rounded-md border px-2.5 py-2 text-xs font-medium transition-colors cursor-pointer disabled:opacity-50 ${
              isMobileConnected
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                : activeSession
                ? 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400'
                : 'border-border bg-canvas text-foreground hover:bg-subtle'
            }`}
          >
            <span className="flex items-center gap-2">
              <LuSmartphone className="h-3.5 w-3.5" />
              Phone Scanner
            </span>
            <span className="flex items-center gap-1.5 text-[11px]">
              {isMobileConnected ? (
                <>
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                  Live
                </>
              ) : activeSession ? (
                'Waiting'
              ) : (
                'Pair'
              )}
            </span>
          </button>

          <button
            type="button"
            onClick={() => updateSettings({ soundEnabled: !settings.soundEnabled })}
            className="flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-xs font-medium text-muted hover:bg-subtle hover:text-foreground transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-2">
              {settings.soundEnabled ? (
                <LuVolume2 className="h-3.5 w-3.5" />
              ) : (
                <LuVolumeX className="h-3.5 w-3.5" />
              )}
              Scan Beep
            </span>
            <span className={settings.soundEnabled ? 'text-emerald-600 dark:text-emerald-400' : 'text-muted'}>
              {settings.soundEnabled ? 'On' : 'Off'}
            </span>
          </button>

          <button
            type="button"
            onClick={toggleTheme}
            className="flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-xs font-medium text-muted hover:bg-subtle hover:text-foreground transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-2">
              {settings.theme === 'dark' ? (
                <LuSun className="h-3.5 w-3.5" />
              ) : (
                <LuMoon className="h-3.5 w-3.5" />
              )}
              Appearance
            </span>
            <span>{settings.theme === 'dark' ? 'Dark' : 'Light'}</span>
          </button>

          <div className="mt-2 rounded-md border border-border/70 bg-canvas px-2.5 py-2 text-[11px] text-muted">
            Press <kbd className="rounded border border-border bg-surface px-1 py-0.5 font-sans text-[10px] font-medium text-foreground">F2</kbd> or{' '}
            <kbd className="rounded border border-border bg-surface px-1 py-0.5 font-sans text-[10px] font-medium text-foreground">/</kbd> to focus barcode scan
          </div>
        </div>
      </aside>

      {/* Mobile Top Header */}
      <header className="sticky top-0 z-30 flex h-13 items-center justify-between border-b border-border bg-surface px-4 md:hidden print:hidden">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-md bg-foreground text-surface">
            <LuScanBarcode className="h-4 w-4" />
          </div>
          <span className="text-sm font-semibold tracking-tight text-foreground">
            InvoiceDesk
          </span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={toggleTheme}
            className="rounded-md p-2 text-muted hover:bg-subtle hover:text-foreground cursor-pointer"
            aria-label="Toggle theme"
          >
            {settings.theme === 'dark' ? (
              <LuSun className="h-4 w-4" />
            ) : (
              <LuMoon className="h-4 w-4" />
            )}
          </button>
          <button
            type="button"
            onClick={() => setMobileMenuOpen((v) => !v)}
            className="rounded-md p-2 text-muted hover:bg-subtle hover:text-foreground cursor-pointer"
            aria-label="Toggle menu"
          >
            {mobileMenuOpen ? <LuX className="h-4 w-4" /> : <LuMenu className="h-4 w-4" />}
          </button>
        </div>
      </header>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="border-b border-border bg-surface px-3 py-2 md:hidden print:hidden">
          <nav className="grid grid-cols-2 gap-1.5" aria-label="Mobile navigation">
            {navItems.map(({ to, label, icon: Icon, badge, badgeTone, end }) => (
              <NavLink
                key={to}
                to={to}
                end={end}
                onClick={() => setMobileMenuOpen(false)}
                className={({ isActive }) =>
                  `flex items-center justify-between rounded-md px-3 py-2 text-sm ${
                    isActive
                      ? 'bg-subtle font-medium text-foreground'
                      : 'text-muted hover:bg-subtle/60 hover:text-foreground'
                  }`
                }
              >
                <span className="flex items-center gap-2">
                  <Icon className="h-4 w-4" />
                  {label}
                </span>
                {badge !== null && (
                  <span
                    className={`rounded px-1.5 py-0.5 text-[11px] font-medium tabular-nums ${
                      badgeStyles[badgeTone] || badgeStyles.neutral
                    }`}
                  >
                    {badge}
                  </span>
                )}
              </NavLink>
            ))}
          </nav>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 md:pl-56 min-w-0">
        <div className="mx-auto max-w-[1440px] p-4 sm:p-5 lg:p-6">
          <Outlet />
        </div>
      </main>

      <ToastStack />
    </div>
  );
}
