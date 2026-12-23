import { Suspense, useEffect, useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import { Menu, Shield, X } from 'lucide-react';
import { el } from '../../i18n/el';
import { cn } from '../../lib/cn';
import { Toaster } from '../components/Toaster';
import { NAV } from './nav';
import { ThemeToggle } from './ThemeToggle';
import { InstallButton, OfflineBadge, UpdatePrompt } from './PwaStatus';
import { IS_PACKAGED_APP } from '../../platform';
import { usePlatformNavigation } from '../../platform/startup';

function NavLinks({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <nav className="flex-1 space-y-3 overflow-y-auto px-3 py-3">
      {NAV.map((group, gi) => (
        <div key={gi}>
          {group.label && <div className="mb-1 px-3 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">{group.label}</div>}
          <ul className="space-y-0.5">
            {group.items.map(({ to, label, icon: Icon, end }) => (
              <li key={to}>
                <NavLink
                  to={to}
                  end={end}
                  onClick={onNavigate}
                  className={({ isActive }) =>
                    cn(
                      'flex items-center gap-3 rounded-lg px-3 py-1.5 text-sm font-medium',
                      isActive
                        ? 'bg-brand-700 text-white'
                        : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800',
                    )
                  }
                >
                  <Icon className="h-4 w-4" aria-hidden />
                  {label}
                </NavLink>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}

function Brand() {
  return (
    <div className="flex items-center gap-2 px-5 py-3">
      <div className="rounded-lg bg-brand-700 p-1.5 text-white">
        <Shield className="h-5 w-5" aria-hidden />
      </div>
      <div className="leading-tight">
        <div className="text-sm font-semibold text-slate-900 dark:text-slate-50">{el.appName}</div>
        <div className="text-xs text-slate-500 dark:text-slate-400">{el.appSubtitle}</div>
      </div>
    </div>
  );
}

export function AppLayout() {
  const [open, setOpen] = useState(false);
  usePlatformNavigation();
  // Escape (and Android's back button) closes the side menu.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  return (
    <div className="min-h-dvh bg-slate-50 text-slate-800 dark:bg-slate-950 dark:text-slate-200">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 hidden w-64 flex-col border-r border-slate-200 bg-white lg:flex dark:border-slate-800 dark:bg-slate-900">
        <Brand />
        <NavLinks />
        <div className="space-y-2 border-t border-slate-200 p-3 dark:border-slate-800">
          <OfflineBadge />
          <InstallButton />
          <ThemeToggle compact />
        </div>
      </aside>

      {/* Mobile top bar */}
      <header className="sticky top-0 z-30 flex items-center justify-between border-b border-slate-200 bg-white/95 px-3 py-2 backdrop-blur lg:hidden dark:border-slate-800 dark:bg-slate-900/95">
        <button onClick={() => setOpen(true)} className="rounded-lg p-2 hover:bg-slate-100 dark:hover:bg-slate-800" aria-label={el.nav.menu}>
          <Menu className="h-5 w-5" />
        </button>
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate text-sm font-semibold">{el.appName}</span>
          <OfflineBadge />
        </span>
        <ThemeToggle />
      </header>

      {/* Mobile drawer */}
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden" data-drawer>
          <div className="absolute inset-0 bg-black/40" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col bg-white shadow-xl dark:bg-slate-900">
            <div className="flex items-center justify-between pr-3">
              <Brand />
              <button onClick={() => setOpen(false)} className="rounded-lg p-2 hover:bg-slate-100 dark:hover:bg-slate-800" aria-label={el.nav.close}>
                <X className="h-5 w-5" />
              </button>
            </div>
            <NavLinks onNavigate={() => setOpen(false)} />
            {!IS_PACKAGED_APP && (
              <div className="border-t border-slate-200 p-3 empty:hidden dark:border-slate-800">
                <InstallButton />
              </div>
            )}
          </aside>
        </div>
      )}

      <main className="px-4 py-6 lg:ml-64 lg:px-8">
        <div className="mx-auto max-w-7xl">
          <Suspense fallback={<p className="text-sm text-slate-500">{el.common.loading}</p>}>
            <Outlet />
          </Suspense>
        </div>
      </main>
      <Toaster />
      <UpdatePrompt />
    </div>
  );
}
