import { Monitor, Moon, Sun } from 'lucide-react';
import { el } from '../../i18n/el';
import { cn } from '../../lib/cn';
import { useTheme, type ThemeMode } from '../../state/theme';

const options: { mode: ThemeMode; label: string; icon: typeof Sun }[] = [
  { mode: 'light', label: el.theme.light, icon: Sun },
  { mode: 'dark', label: el.theme.dark, icon: Moon },
  { mode: 'system', label: el.theme.system, icon: Monitor },
];

/** `compact`: icons only, stretched to the container (sidebar). */
export function ThemeToggle({ className, compact }: { className?: string; compact?: boolean }) {
  const { mode, setMode } = useTheme();
  return (
    <div role="radiogroup" aria-label={el.theme.label} className={cn(compact ? 'flex w-full' : 'inline-flex', 'rounded-lg border border-slate-200 p-0.5 dark:border-slate-700', className)}>
      {options.map(({ mode: m, label, icon: Icon }) => (
        <button
          key={m}
          role="radio"
          aria-checked={mode === m}
          title={label}
          onClick={() => setMode(m)}
          className={cn(
            'flex items-center justify-center gap-1 rounded-md px-2 py-1 text-xs',
            compact && 'flex-1 py-1.5',
            mode === m ? 'bg-brand-700 text-white' : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800',
          )}
        >
          <Icon className="h-3.5 w-3.5" aria-hidden />
          <span className={compact ? 'sr-only' : 'sr-only sm:not-sr-only'}>{label}</span>
        </button>
      ))}
    </div>
  );
}
