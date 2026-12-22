import type { LucideIcon } from 'lucide-react';
import { cn } from '../../lib/cn';

export type StatTone = 'neutral' | 'good' | 'warn' | 'bad';

const tones: Record<StatTone, string> = {
  neutral: 'text-slate-500 bg-slate-100 dark:bg-slate-800 dark:text-slate-300',
  good: 'text-brand-700 bg-brand-100 dark:bg-brand-900/50 dark:text-brand-300',
  warn: 'text-amber-700 bg-amber-100 dark:bg-amber-900/40 dark:text-amber-300',
  bad: 'text-red-700 bg-red-100 dark:bg-red-900/40 dark:text-red-300',
};

export function StatCard({ label, value, icon: Icon, tone = 'neutral', hint }: { label: string; value: number | string | undefined; icon: LucideIcon; tone?: StatTone; hint?: string }) {
  return (
    <div className="flex min-w-0 items-center gap-3 rounded-xl border border-slate-200 bg-white p-3 shadow-sm sm:p-4 dark:border-slate-800 dark:bg-slate-900">
      <div className={cn('hidden rounded-lg p-2.5 sm:block', tones[tone])}>
        <Icon className="h-5 w-5" aria-hidden />
      </div>
      <div className="min-w-0">
        <div className="text-xl font-semibold tabular-nums text-slate-900 sm:text-2xl dark:text-slate-50">{value ?? '–'}</div>
        <div className="text-sm leading-snug text-slate-500 dark:text-slate-400">{label}</div>
        {hint && <div className="text-xs text-slate-400 dark:text-slate-500">{hint}</div>}
      </div>
    </div>
  );
}
