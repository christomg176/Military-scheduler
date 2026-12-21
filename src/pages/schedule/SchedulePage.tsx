import { useLiveQuery } from 'dexie-react-hooks';
import { Link, useSearchParams } from 'react-router-dom';
import { CalendarPlus, ChevronLeft, ChevronRight } from 'lucide-react';
import { db } from '../../db/schema';
import { useAllDuties, useAllSoldiers } from '../../hooks/useData';
import { el } from '../../i18n/el';
import { cn } from '../../lib/cn';
import { addDaysIso, addMonthsIso, dateRange, endOfMonthIso, formatDateEl, isWeekendDate, startOfMonthIso, startOfWeekIso, todayIso } from '../../lib/dates';
import { scoreTone } from '../../lib/score';
import { assignmentsBetween, buildFairnessReport } from '../../services/scheduling';
import { assignmentEntries, buildGrid, dayTotals, type Grid } from '../../services/scheduleView';
import { Badge } from '../../ui/components/Badge';
import { Card } from '../../ui/components/Card';
import { TextField } from '../../ui/components/form';
import { PageHeader } from '../../ui/components/PageHeader';
import { PeriodGrid } from '../../ui/components/PeriodGrid';
import { Tabs } from '../../ui/components/Tabs';
import { SoldierReportTable } from './SoldierReportTable';

type View = 'day' | 'week' | 'month' | 'fairness';
const VIEWS: { value: View; label: string }[] = [
  { value: 'day', label: 'Ημέρα' },
  { value: 'week', label: 'Εβδομάδα' },
  { value: 'month', label: 'Μήνας' },
  { value: 'fairness', label: 'Δικαιοσύνη' },
];
const WEEK_HEAD = ['Δευ', 'Τρι', 'Τετ', 'Πεμ', 'Παρ', 'Σαβ', 'Κυρ'];
const isIsoDate = (v: string | null): v is string => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));

function rangeFor(view: View, anchor: string): [string, string] {
  if (view === 'day') return [anchor, anchor];
  if (view === 'week') {
    const s = startOfWeekIso(anchor);
    return [s, addDaysIso(s, 6)];
  }
  return [startOfMonthIso(anchor), endOfMonthIso(anchor)];
}

function shift(view: View, anchor: string, dir: 1 | -1): string {
  if (view === 'day') return addDaysIso(anchor, dir);
  if (view === 'week') return addDaysIso(anchor, 7 * dir);
  return addMonthsIso(anchor, dir);
}

export function SchedulePage() {
  const [sp, setSp] = useSearchParams();
  const view = (VIEWS.some((v) => v.value === sp.get('view')) ? sp.get('view') : 'week') as View;
  const rawDate = sp.get('date');
  const anchor = isIsoDate(rawDate) ? rawDate : todayIso();
  const [start, end] = rangeFor(view, anchor);
  const go = (patch: Record<string, string>) => setSp((prev) => {
    const next = new URLSearchParams(prev);
    for (const [k, v] of Object.entries(patch)) next.set(k, v);
    return next;
  });

  const soldiers = useAllSoldiers();
  const duties = useAllDuties();
  const assignments = useLiveQuery(() => assignmentsBetween(db, start, end), [start, end]);
  const grid = soldiers && duties && assignments ? buildGrid(duties, assignmentEntries(assignments, new Map(soldiers.map((s) => [s.id, s]))), start, end) : null;

  const title = view === 'day' ? formatDateEl(anchor, 'EEEE dd MMMM yyyy') : view === 'week' ? `${formatDateEl(start, 'dd/MM')} – ${formatDateEl(end, 'dd/MM/yyyy')}` : formatDateEl(anchor, 'LLLL yyyy');

  return (
    <>
      <PageHeader
        title={el.nav.schedule}
        subtitle="Οι αποθηκευμένες υπηρεσίες ανά ημέρα, εβδομάδα ή μήνα. Οι ακάλυπτες θέσεις φαίνονται με κόκκινο."
        actions={
          <Link to="/schedule/new" className="inline-flex items-center gap-2 rounded-lg bg-brand-700 px-4 py-2 text-sm font-medium text-white hover:bg-brand-800 dark:bg-brand-600 dark:hover:bg-brand-500">
            <CalendarPlus className="h-4 w-4" aria-hidden /> {el.nav.newSchedule}
          </Link>
        }
      />
      <Tabs label="Προβολή" tabs={VIEWS} value={view} onChange={(v) => go({ view: v })} />

      {view === 'fairness' ? (
        <FairnessView key={`${start}|${end}`} defaultFrom={start} defaultTo={end} />
      ) : (
        <>
          <div className="my-4 flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => go({ date: shift(view, anchor, -1) })} className="rounded-lg border border-slate-300 p-2 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800" aria-label="Προηγούμενο">
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button type="button" onClick={() => go({ date: todayIso() })} className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800">
              Σήμερα
            </button>
            <button type="button" onClick={() => go({ date: shift(view, anchor, 1) })} className="rounded-lg border border-slate-300 p-2 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800" aria-label="Επόμενο">
              <ChevronRight className="h-4 w-4" />
            </button>
            <h2 className="ml-1 text-lg font-semibold capitalize">{title}</h2>
            <input type="date" className="input ml-auto w-auto" value={anchor} onChange={(e) => isIsoDate(e.target.value) && go({ date: e.target.value })} aria-label="Μετάβαση σε ημερομηνία" />
          </div>
          {!grid ? (
            <p className="text-sm text-slate-500">{el.common.loading}</p>
          ) : view === 'week' ? (
            <PeriodGrid grid={grid} caption={`Πρόγραμμα εβδομάδας ${title}`} onDateClick={(d) => go({ view: 'day', date: d })} />
          ) : view === 'day' ? (
            <DayView grid={grid} />
          ) : (
            <MonthView grid={grid} anchor={anchor} onDay={(d) => go({ view: 'day', date: d })} />
          )}
        </>
      )}
    </>
  );
}

function DayView({ grid }: { grid: Grid }) {
  const date = grid.dates[0];
  if (grid.rows.length === 0) {
    return <p className="rounded-xl border border-dashed border-slate-300 px-4 py-8 text-center text-sm text-slate-500 dark:border-slate-700">Δεν υπάρχουν υπηρεσίες αυτή την ημέρα.</p>;
  }
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {grid.rows.map((r) => {
        const c = r.cells[date];
        const missing = Math.max(0, c.required - c.entries.length);
        return (
          <article key={r.dutyId} className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900" style={{ borderLeft: `4px solid ${r.color}` }}>
            <header className="mb-2 flex items-start justify-between gap-2">
              <div>
                <h3 className={cn('font-semibold', r.inactive && 'text-slate-400 line-through')}>{r.name}</h3>
                {r.time && <p className="text-xs text-slate-500">{r.time}</p>}
              </div>
              <Badge tone={missing ? 'red' : 'green'}>
                {c.entries.length}/{c.required || c.entries.length}
              </Badge>
            </header>
            <ul className="space-y-1 text-sm">
              {c.entries.map((e) => (
                <li key={e.key}>
                  <Link to={`/soldiers/${e.soldierId}`} className="hover:underline">{e.label}</Link>
                </li>
              ))}
              {missing > 0 && <li className="font-medium text-red-700 dark:text-red-300">Ακάλυπτες θέσεις: {missing}</li>}
              {c.entries.length === 0 && missing === 0 && <li className="text-slate-400">—</li>}
            </ul>
          </article>
        );
      })}
    </div>
  );
}

function MonthView({ grid, anchor, onDay }: { grid: Grid; anchor: string; onDay: (d: string) => void }) {
  const totals = dayTotals(grid);
  const first = startOfWeekIso(startOfMonthIso(anchor));
  const last = addDaysIso(startOfWeekIso(endOfMonthIso(anchor)), 6);
  const month = anchor.slice(0, 7);
  const today = todayIso();
  return (
    <div className="overflow-x-auto">
      <div className="grid min-w-[700px] grid-cols-7 overflow-hidden rounded-xl border border-slate-200 bg-slate-200 gap-px dark:border-slate-800 dark:bg-slate-800">
        {WEEK_HEAD.map((d) => (
          <div key={d} className="bg-slate-50 px-2 py-1.5 text-xs font-semibold text-slate-500 dark:bg-slate-900">{d}</div>
        ))}
        {dateRange(first, last).map((d) => {
          const inMonth = d.startsWith(month);
          const t = totals.get(d);
          const rows = grid.rows.filter((r) => r.cells[d] && (r.cells[d].entries.length || r.cells[d].required));
          return (
            <button
              key={d}
              type="button"
              disabled={!inMonth}
              onClick={() => onDay(d)}
              aria-label={`${formatDateEl(d, 'EEEE dd/MM')}${t ? `: ${t.assigned} αναθέσεις, ${t.unfilled} ακάλυπτες` : ''}`}
              className={cn('min-h-28 bg-white p-1.5 text-left align-top hover:bg-brand-50 disabled:cursor-default disabled:bg-slate-50 dark:bg-slate-900 dark:hover:bg-slate-800 dark:disabled:bg-slate-950', d === today && 'ring-2 ring-inset ring-brand-500')}
            >
              <div className="mb-1 flex items-center justify-between">
                <span className={cn('text-sm font-semibold', !inMonth && 'text-slate-300 dark:text-slate-700', isWeekendDate(d) && inMonth && 'text-brand-700 dark:text-brand-300')}>{Number(d.slice(8))}</span>
                {inMonth && t && t.unfilled > 0 && <span className="rounded-full bg-red-100 px-1.5 text-xs font-medium text-red-700 dark:bg-red-900/40 dark:text-red-300">−{t.unfilled}</span>}
              </div>
              {inMonth && (
                <ul className="space-y-0.5">
                  {rows.slice(0, 4).map((r) => (
                    <li key={r.dutyId} className="flex items-center gap-1 truncate text-[11px] leading-tight">
                      <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: r.color }} aria-hidden />
                      <span className="truncate">{r.cells[d].entries.map((e) => e.label.split(' ').slice(-1)[0]).join(', ') || <em className="text-red-600">{r.name}</em>}</span>
                    </li>
                  ))}
                  {rows.length > 4 && <li className="text-[11px] text-slate-400">+{rows.length - 4} ακόμα</li>}
                </ul>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function FairnessView({ defaultFrom, defaultTo }: { defaultFrom: string; defaultTo: string }) {
  const [sp, setSp] = useSearchParams();
  const from = isIsoDate(sp.get('from')) ? sp.get('from')! : defaultFrom;
  const to = isIsoDate(sp.get('to')) ? sp.get('to')! : defaultTo;
  const valid = from <= to;
  const report = useLiveQuery(() => (valid ? buildFairnessReport(db, from, to) : null), [from, to, valid]);
  const set = (k: 'from' | 'to', v: string) => setSp((prev) => {
    const next = new URLSearchParams(prev);
    next.set(k, v);
    return next;
  });

  return (
    <div className="mt-4 space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <TextField label="Από" type="date" value={from} onChange={(v) => isIsoDate(v) && set('from', v)} />
        <TextField label="Έως" type="date" value={to} onChange={(v) => isIsoDate(v) && set('to', v)} error={valid ? undefined : 'Η λήξη πρέπει να είναι μετά την έναρξη.'} />
      </div>
      {!valid ? null : !report ? (
        <p className="text-sm text-slate-500">{el.common.loading}</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Card>
              <div className="text-2xl font-semibold tabular-nums">{report.fairnessScore != null ? <Badge tone={scoreTone(report.fairnessScore)} className="text-lg">{report.fairnessScore}/100</Badge> : '—'}</div>
              <div className="text-sm text-slate-500">Συνολική δικαιοσύνη</div>
            </Card>
            <Card>
              <div className="text-2xl font-semibold tabular-nums">{report.soldierReports.reduce((s, r) => s + r.total, 0)}</div>
              <div className="text-sm text-slate-500">Αναθέσεις στην περίοδο</div>
            </Card>
            <Card>
              <div className="text-2xl font-semibold tabular-nums">{report.coverage.filled}/{report.coverage.required}</div>
              <div className="text-sm text-slate-500">Καλυμμένες θέσεις ενεργών υπηρεσιών</div>
            </Card>
            <Card>
              <div className={cn('text-2xl font-semibold tabular-nums', report.unfilled.length > 0 && 'text-red-700 dark:text-red-300')}>{report.unfilled.reduce((s, u) => s + u.required - u.filled, 0)}</div>
              <div className="text-sm text-slate-500">Ακάλυπτες θέσεις</div>
            </Card>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Ο βαθμός (0–100) δείχνει πόσο κοντά είναι κάθε στρατιώτης στο δίκαιο μερίδιό του, με βάση τις ημέρες που ήταν διαθέσιμος και τα ενεργά κριτήρια δικαιοσύνης.
          </p>
          <SoldierReportTable reports={report.soldierReports} />
          {report.unfilled.length > 0 && (
            <details className="rounded-xl border border-red-200 bg-white p-4 dark:border-red-900 dark:bg-slate-900">
              <summary className="cursor-pointer text-sm font-semibold text-red-800 dark:text-red-200">Ακάλυπτες θέσεις ({report.unfilled.length})</summary>
              <ul className="mt-2 space-y-1 text-sm">
                {report.unfilled.map((u) => <li key={u.slotKey}>{u.message}</li>)}
              </ul>
            </details>
          )}
        </>
      )}
    </div>
  );
}
