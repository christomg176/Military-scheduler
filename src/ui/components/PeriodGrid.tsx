import { cn } from '../../lib/cn';
import { formatDateEl, isWeekendDate, todayIso } from '../../lib/dates';
import type { Grid } from '../../services/scheduleView';

/** Duties × dates table. Unfilled positions are marked in red. */
export function PeriodGrid({ grid, onDateClick, caption }: { grid: Grid; onDateClick?: (date: string) => void; caption: string }) {
  const today = todayIso();
  if (grid.rows.length === 0) {
    return <p className="rounded-xl border border-dashed border-slate-300 px-4 py-8 text-center text-sm text-slate-500 dark:border-slate-700">Δεν υπάρχουν υπηρεσίες σε αυτή την περίοδο.</p>;
  }
  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
      <table className="w-full border-collapse text-sm" style={{ minWidth: 180 + grid.dates.length * 120 }}>
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="bg-slate-50 text-xs text-slate-500 dark:bg-slate-800/50">
            <th scope="col" className="sticky left-0 z-10 w-44 bg-slate-50 px-3 py-2 text-left font-semibold dark:bg-slate-800">Υπηρεσία</th>
            {grid.dates.map((d) => (
              <th key={d} scope="col" className={cn('px-2 py-2 text-left font-semibold', isWeekendDate(d) && 'text-brand-700 dark:text-brand-300', d === today && 'bg-brand-50 dark:bg-brand-950/40')}>
                {onDateClick ? (
                  <button type="button" className="hover:underline" onClick={() => onDateClick(d)}>
                    {formatDateEl(d, 'EEE dd/MM')}
                  </button>
                ) : (
                  formatDateEl(d, 'EEE dd/MM')
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
          {grid.rows.map((r) => (
            <tr key={r.dutyId} className="align-top">
              <th scope="row" className="sticky left-0 z-10 bg-white px-3 py-2 text-left font-normal dark:bg-slate-900">
                <div className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: r.color }} aria-hidden />
                  <span className={cn('font-medium', r.inactive && 'text-slate-400 line-through')}>{r.name}</span>
                </div>
                {r.time && <div className="pl-4.5 text-xs text-slate-400">{r.time}</div>}
              </th>
              {grid.dates.map((d) => {
                const c = r.cells[d];
                const missing = Math.max(0, c.required - c.entries.length);
                return (
                  <td key={d} className={cn('px-2 py-1.5', d === today && 'bg-brand-50/60 dark:bg-brand-950/20', c.required === 0 && c.entries.length === 0 && 'bg-slate-50/60 dark:bg-slate-800/20')}>
                    <ul className="space-y-0.5">
                      {c.entries.map((e) => (
                        <li key={e.key} className="truncate rounded px-1.5 py-0.5 text-xs" style={{ backgroundColor: `${r.color}1f` }} title={`${e.label} · ${e.start.slice(11)}–${e.end.slice(11)}`}>
                          {e.label}
                        </li>
                      ))}
                      {missing > 0 && (
                        <li className="rounded border border-dashed border-red-400 px-1.5 py-0.5 text-xs font-medium text-red-700 dark:text-red-300">
                          Ακάλυπτη{missing > 1 ? ` ×${missing}` : ''}
                        </li>
                      )}
                    </ul>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
