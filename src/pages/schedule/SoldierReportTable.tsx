import { Fragment, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import type { SoldierReport } from '../../engine';
import { nextSort, type SortDir } from '../../lib/sort';
import { scoreTone } from '../../lib/score';
import { Badge } from '../../ui/components/Badge';
import { SortHeader } from '../../ui/components/SortHeader';

type Key = 'name' | 'total' | 'expectedTotal' | 'difficult' | 'easy' | 'night' | 'weekend' | 'hours' | 'availableDays' | 'historyCount' | 'score';

const COLUMNS: { key: Exclude<Key, 'name'>; label: string; title?: string }[] = [
  { key: 'total', label: 'Σύνολο' },
  { key: 'expectedTotal', label: 'Δίκαιο', title: 'Δίκαιο μερίδιο με βάση τη διαθεσιμότητα' },
  { key: 'difficult', label: 'Δύσκολες' },
  { key: 'easy', label: 'Εύκολες' },
  { key: 'night', label: 'Νυχτ.' },
  { key: 'weekend', label: 'ΣΚ' },
  { key: 'hours', label: 'Ώρες' },
  { key: 'availableDays', label: 'Διαθέσιμος', title: 'Ημέρες διαθεσιμότητας στην περίοδο' },
  { key: 'historyCount', label: 'Ιστορικό', title: 'Υπηρεσίες στις ημέρες ιστορικού πριν από την περίοδο' },
  { key: 'score', label: 'Βαθμός' },
];

export function SoldierReportTable({ reports }: { reports: SoldierReport[] }) {
  const [sort, setSort] = useState<{ key: Key; dir: SortDir }>({ key: 'name', dir: 'asc' });
  const [open, setOpen] = useState<Set<string>>(new Set());
  const rows = useMemo(() => {
    const out = [...reports];
    out.sort((a, b) => {
      const v = sort.key === 'name' ? a.name.localeCompare(b.name, 'el') : a[sort.key] - b[sort.key];
      return sort.dir === 'asc' ? v : -v;
    });
    return out;
  }, [reports, sort]);
  const onSort = (k: Key) => setSort((s) => nextSort(s, k));
  const toggle = (id: string) => setOpen((o) => {
    const n = new Set(o);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    return n;
  });

  if (reports.length === 0) return <p className="text-sm text-slate-500">Δεν υπάρχουν στρατιώτες στην αναφορά.</p>;

  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
      <table className="w-full min-w-[860px] text-sm">
        <thead className="bg-slate-50 text-left text-xs text-slate-500 dark:bg-slate-800/50">
          <tr>
            <SortHeader label="Στρατιώτης" column="name" sortKey={sort.key} dir={sort.dir} onSort={onSort} className="px-3 py-2" />
            {COLUMNS.map((c) => (
              <SortHeader key={c.key} label={c.label} column={c.key} sortKey={sort.key} dir={sort.dir} onSort={onSort} className="px-2 py-2 text-right" />
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
          {rows.map((r) => {
            const expanded = open.has(r.soldierId);
            return (
              <Fragment key={r.soldierId}>
                <tr>
                  <td className="px-3 py-2">
                    <button type="button" onClick={() => toggle(r.soldierId)} className="flex items-center gap-1 text-left font-medium hover:underline" aria-expanded={expanded}>
                      {expanded ? <ChevronDown className="h-4 w-4" aria-hidden /> : <ChevronRight className="h-4 w-4" aria-hidden />}
                      {r.name}
                    </button>
                  </td>
                  {COLUMNS.map((c) => (
                    <td key={c.key} className="px-2 py-2 text-right tabular-nums">
                      {c.key === 'score' ? (
                        <Badge tone={scoreTone(r.score)}>{r.score}</Badge>
                      ) : c.key === 'availableDays' ? (
                        `${r.availableDays}/${r.periodDays}`
                      ) : c.key === 'expectedTotal' ? (
                        <span className="text-slate-500">~{r.expectedTotal.toLocaleString('el-GR')}</span>
                      ) : (
                        r[c.key].toLocaleString('el-GR')
                      )}
                    </td>
                  ))}
                </tr>
                {expanded && (
                  <tr className="bg-slate-50/70 dark:bg-slate-800/30">
                    <td colSpan={COLUMNS.length + 1} className="px-9 py-2">
                      <ul className="list-disc space-y-0.5 pl-4 text-xs text-slate-600 dark:text-slate-300">
                        {r.explanations.length ? r.explanations.map((e) => <li key={e}>{e}</li>) : <li>Χωρίς ιδιαίτερες παρατηρήσεις.</li>}
                      </ul>
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
