import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Link, useSearchParams } from 'react-router-dom';
import { AlertTriangle, ChevronLeft, ChevronRight, Sparkles } from 'lucide-react';
import { DEFAULT_APP_SETTINGS } from '../../db/seed';
import { db } from '../../db/schema';
import { getSetting } from '../../db/settings';
import { el } from '../../i18n/el';
import { cn } from '../../lib/cn';
import { addDaysIso, formatDateEl, isIsoDate, isWeekendDate, startOfWeekIso, todayIso } from '../../lib/dates';
import { cellKey, EXIT_LABEL, exitHistory, loadExitBoard, setExitStatus, type BoardCell, type BoardSoldier, type ExitBoard } from '../../services/exits';
import { toast } from '../../state/toast';
import { Badge } from '../../ui/components/Badge';
import { Button } from '../../ui/components/Button';
import { Card } from '../../ui/components/Card';
import { TextField } from '../../ui/components/form';
import { PageHeader } from '../../ui/components/PageHeader';
import { Tabs } from '../../ui/components/Tabs';
import type { ExitStatus } from '../../validation/schemas';
import { SuggestExitsDialog } from './SuggestExitsDialog';

type View = 'day' | 'week' | 'history';
const VIEWS: { value: View; label: string }[] = [
  { value: 'day', label: 'Ημέρα' },
  { value: 'week', label: 'Εβδομάδα' },
  { value: 'history', label: 'Ιστορικό' },
];
const SHORT: Record<ExitStatus, string> = { exit: 'Ε', stay: 'Α' };
const NEXT: Record<'none' | ExitStatus, ExitStatus | null> = { none: 'exit', exit: 'stay', stay: null };

/** A mark that the duty rules forbid: an Αδειούχος always, an Εξοδούχος while the exit rule is on. */
const conflictOf = (board: ExitBoard, c: BoardCell) => c.duties.length > 0 && (c.status === 'stay' || (board.exitBlocksDuty && c.status === 'exit'));

async function change(soldier: BoardSoldier, date: string, status: ExitStatus | null) {
  try {
    await setExitStatus(db, soldier.id, date, status);
  } catch (e) {
    toast.error((e as Error).message);
  }
}

export function ExitsPage() {
  const [sp, setSp] = useSearchParams();
  const view = (VIEWS.some((v) => v.value === sp.get('view')) ? sp.get('view') : 'day') as View;
  const anchor = isIsoDate(sp.get('date')) ? sp.get('date')! : todayIso();
  const from = view === 'week' ? startOfWeekIso(anchor) : anchor;
  const to = view === 'week' ? addDaysIso(from, 6) : anchor;
  const [suggesting, setSuggesting] = useState(false);
  const go = (patch: Record<string, string>) => setSp((prev) => {
    const next = new URLSearchParams(prev);
    for (const [k, v] of Object.entries(patch)) next.set(k, v);
    return next;
  });
  const board = useLiveQuery(() => (view === 'history' ? null : loadExitBoard(db, from, to)), [view, from, to]);
  const required = useLiveQuery(() => getSetting<number>('staysPerDay', DEFAULT_APP_SETTINGS.staysPerDay), []);
  const step = view === 'week' ? 7 : 1;

  return (
    <>
      <PageHeader
        title={el.nav.exits}
        subtitle={board?.exitBlocksDuty === false ? 'Ποιοι βγαίνουν έξοδο και ποιοι είναι αδειούχοι κάθε ημέρα. Ένας αδειούχος δεν παίρνει υπηρεσία εκείνη την ημέρα.' : 'Ποιοι βγαίνουν έξοδο και ποιοι είναι αδειούχοι κάθε ημέρα. Αδειούχοι και εξοδούχοι δεν παίρνουν υπηρεσία εκείνη την ημέρα.'}
        actions={view !== 'history' && <Button onClick={() => setSuggesting(true)}><Sparkles className="h-4 w-4" aria-hidden /> Πρόταση…</Button>}
      />
      <Tabs label="Προβολή" tabs={VIEWS} value={view} onChange={(v) => go({ view: v })} />
      {view === 'history' ? (
        <HistoryView />
      ) : (
        <>
          <div className="my-4 flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => go({ date: addDaysIso(anchor, -step) })} className="rounded-lg border border-slate-300 p-2 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800" aria-label="Προηγούμενο"><ChevronLeft className="h-4 w-4" /></button>
            <button type="button" onClick={() => go({ date: todayIso() })} className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800">Σήμερα</button>
            <button type="button" onClick={() => go({ date: addDaysIso(anchor, step) })} className="rounded-lg border border-slate-300 p-2 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800" aria-label="Επόμενο"><ChevronRight className="h-4 w-4" /></button>
            <h2 className="ml-1 text-lg font-semibold capitalize">{view === 'day' ? formatDateEl(anchor, 'EEEE dd MMMM yyyy') : `${formatDateEl(from, 'dd/MM')} – ${formatDateEl(to, 'dd/MM/yyyy')}`}</h2>
            <input type="date" className="input ml-auto w-auto" value={anchor} onChange={(e) => isIsoDate(e.target.value) && go({ date: e.target.value })} aria-label="Μετάβαση σε ημερομηνία" />
          </div>
          {!board ? (
            <p className="text-sm text-slate-500">{el.common.loading}</p>
          ) : board.soldiers.length === 0 ? (
            <p className="text-sm text-slate-500">Δεν υπάρχουν ενεργοί στρατιώτες. <Link to="/soldiers" className="text-brand-700 underline">Προσθήκη στρατιωτών</Link></p>
          ) : view === 'day' ? (
            <DayView board={board} date={anchor} required={required ?? 0} />
          ) : (
            <WeekView board={board} required={required ?? 0} />
          )}
        </>
      )}
      {suggesting && <SuggestExitsDialog from={from} to={to} onClose={() => setSuggesting(false)} />}
    </>
  );
}

function StatusButtons({ soldier, date, status }: { soldier: BoardSoldier; date: string; status: ExitStatus | null }) {
  const options: { value: ExitStatus | null; label: string }[] = [
    { value: 'exit', label: 'Εξοδούχος' },
    { value: 'stay', label: 'Αδειούχος' },
    { value: null, label: 'Κανένα' },
  ];
  return (
    <div role="radiogroup" aria-label={`${soldier.name}: χαρακτηρισμός`} className="flex shrink-0 gap-1">
      {options.map((o) => (
        <button
          key={o.label}
          type="button"
          role="radio"
          aria-checked={status === o.value}
          title={o.label}
          onClick={() => status !== o.value && void change(soldier, date, o.value)}
          className={cn(
            'rounded-md border px-2 py-0.5 text-xs font-medium',
            status === o.value ? 'border-brand-600 bg-brand-700 text-white' : 'border-slate-300 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800',
          )}
        >
          {o.value ? SHORT[o.value] : '—'}
        </button>
      ))}
    </div>
  );
}

function DayView({ board, date, required }: { board: ExitBoard; date: string; required: number }) {
  const rows = board.soldiers.map((s) => ({ s, c: board.cells.get(cellKey(s.id, date))! }));
  const absent = rows.filter((r) => r.c.absent && !r.c.status);
  const present = rows.filter((r) => !(r.c.absent && !r.c.status));
  const groups: { title: string; status: ExitStatus | null }[] = [
    { title: 'Εξοδούχοι', status: 'exit' },
    { title: 'Αδειούχοι', status: 'stay' },
    { title: 'Χωρίς χαρακτηρισμό', status: null },
  ];
  const stays = rows.filter((r) => r.c.status === 'stay').length;
  return (
    <div className="space-y-4">
      {required > 0 && (
        <p className={cn('text-sm', stays < required ? 'text-amber-700 dark:text-amber-300' : 'text-slate-500')}>
          Αδειούχοι: {stays} από {required} απαιτούμενους.
        </p>
      )}
      <div className="grid gap-4 lg:grid-cols-3">
        {groups.map((g) => {
          const list = present.filter((r) => r.c.status === g.status);
          return (
            <Card key={g.title} title={`${g.title} (${list.length})`}>
              {list.length === 0 ? (
                <p className="text-sm text-slate-500">Κανένας.</p>
              ) : (
                <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                  {list.map(({ s, c }) => (
                    <li key={s.id} className="flex items-center justify-between gap-2 py-1.5 text-sm">
                      <span className="min-w-0">
                        <Link to={`/soldiers/${s.id}`} className="font-medium hover:underline">{s.name}</Link>
                        {c.duties.length > 0 && <span className="block text-xs text-slate-500">Υπηρεσία: {c.duties.join(', ')}</span>}
                        {conflictOf(board, c) && <span className="flex items-center gap-1 text-xs text-red-700 dark:text-red-300"><AlertTriangle className="h-3 w-3" aria-hidden /> {c.status === 'stay' ? 'Αδειούχος' : 'Εξοδούχος'} με υπηρεσία: χρειάζεται αντικατάσταση</span>}
                        {c.absent && <span className="block text-xs text-amber-700 dark:text-amber-300">{el.availability[c.absent]}</span>}
                      </span>
                      <StatusButtons soldier={s} date={date} status={c.status} />
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          );
        })}
      </div>
      {absent.length > 0 && (
        <Card title={`Σε άδεια ή απουσία (${absent.length})`}>
          <ul className="flex flex-wrap gap-2 text-sm">
            {absent.map(({ s, c }) => <li key={s.id}><Badge>{s.name} · {el.availability[c.absent!]}</Badge></li>)}
          </ul>
        </Card>
      )}
    </div>
  );
}

function WeekView({ board, required }: { board: ExitBoard; required: number }) {
  const today = todayIso();
  const count = (d: string, st: ExitStatus) => board.soldiers.filter((s) => board.cells.get(cellKey(s.id, d))?.status === st).length;
  return (
    <div className="space-y-2">
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <table className="w-full min-w-[640px] border-collapse text-sm">
          <thead>
            <tr className="bg-slate-50 text-xs text-slate-500 dark:bg-slate-800/50">
              <th className="sticky left-0 bg-slate-50 px-3 py-2 text-left font-semibold dark:bg-slate-800">Στρατιώτης</th>
              {board.dates.map((d) => (
                <th key={d} className={cn('px-1 py-2 text-center font-semibold capitalize', isWeekendDate(d) && 'bg-slate-100 dark:bg-slate-800', d === today && 'text-brand-700 dark:text-brand-300')}>
                  {formatDateEl(d, 'EEE dd/MM')}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {board.soldiers.map((s) => (
              <tr key={s.id} className="border-t border-slate-100 dark:border-slate-800">
                <th scope="row" className="sticky left-0 bg-white px-3 py-1 text-left font-medium dark:bg-slate-900">{s.name}</th>
                {board.dates.map((d) => {
                  const c = board.cells.get(cellKey(s.id, d))!;
                  const conflict = conflictOf(board, c);
                  const state = c.status ? EXIT_LABEL[c.status] : c.absent ? el.availability[c.absent] : 'χωρίς χαρακτηρισμό';
                  const label = `${s.name} ${formatDateEl(d, 'dd/MM')}: ${state}${c.duties.length ? `, υπηρεσία ${c.duties.join(', ')}` : ''}${conflict ? ', σύγκρουση' : ''}`;
                  if (c.absent && !c.status) {
                    return (
                      <td key={d} className="px-1 py-1 text-center">
                        <span className="inline-flex h-7 w-full items-center justify-center rounded bg-slate-100 text-xs text-slate-500 dark:text-slate-400 dark:bg-slate-800" title={state} aria-label={label}>άδ.</span>
                      </td>
                    );
                  }
                  return (
                    <td key={d} className="px-1 py-1 text-center">
                      <button
                        type="button"
                        aria-label={label}
                        title={`${state}${c.duties.length ? ` · ${c.duties.join(', ')}` : ''} (πατήστε για αλλαγή)`}
                        onClick={() => void change(s, d, NEXT[c.status ?? 'none'])}
                        className={cn(
                          'relative h-7 w-full rounded border text-xs font-semibold',
                          c.status === 'exit' && 'border-blue-300 bg-blue-100 text-blue-800 dark:border-blue-800 dark:bg-blue-900/40 dark:text-blue-200',
                          c.status === 'stay' && 'border-brand-300 bg-brand-100 text-brand-800 dark:border-brand-800 dark:bg-brand-900/40 dark:text-brand-200',
                          !c.status && 'border-dashed border-slate-300 text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800',
                          conflict && 'ring-2 ring-red-500',
                        )}
                      >
                        {c.status ? SHORT[c.status] : c.duties.length ? '•' : ''}
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-slate-200 text-xs dark:border-slate-700">
              <th scope="row" className="sticky left-0 bg-white px-3 py-2 text-left font-semibold dark:bg-slate-900">Σύνολα</th>
              {board.dates.map((d) => {
                const st = count(d, 'stay');
                return (
                  <td key={d} className="px-1 py-2 text-center tabular-nums">
                    <div>Ε {count(d, 'exit')}</div>
                    <div className={cn(required > 0 && st < required && 'font-semibold text-amber-700 dark:text-amber-300')}>Α {st}{required > 0 && `/${required}`}</div>
                  </td>
                );
              })}
            </tr>
          </tfoot>
        </table>
      </div>
      <p className="text-xs text-slate-500">Ε = Εξοδούχος, Α = Αδειούχος, • = έχει υπηρεσία. Πατήστε ένα κελί για εναλλαγή: κενό → Ε → Α → κενό. Κόκκινο περίγραμμα: εξοδούχος με υπηρεσία.</p>
    </div>
  );
}

function HistoryView() {
  const today = todayIso();
  const [from, setFrom] = useState(addDaysIso(today, -29));
  const [to, setTo] = useState(today);
  const valid = isIsoDate(from) && isIsoDate(to) && from <= to;
  const rows = useLiveQuery(() => (valid ? exitHistory(db, from, to) : []), [from, to, valid]);
  const maxStays = Math.max(0, ...(rows ?? []).map((r) => r.stays));
  const minStays = Math.min(...(rows ?? []).map((r) => r.stays));
  return (
    <div className="mt-4 space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <TextField label="Από" type="date" value={from} onChange={setFrom} />
        <TextField label="Έως" type="date" value={to} onChange={setTo} error={valid ? undefined : 'Μη έγκυρη περίοδος.'} />
      </div>
      {!rows ? (
        <p className="text-sm text-slate-500">{el.common.loading}</p>
      ) : rows.length === 0 ? (
        <p className="text-sm text-slate-500">Δεν υπάρχουν στρατιώτες ή εγγραφές.</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <table className="w-full min-w-[560px] text-sm">
            <thead className="bg-slate-50 text-left text-xs text-slate-500 dark:bg-slate-800/50">
              <tr>
                <th className="px-4 py-2 font-semibold">Στρατιώτης</th>
                <th className="px-4 py-2 font-semibold">Ημέρες εξοδούχος</th>
                <th className="px-4 py-2 font-semibold">Ημέρες αδειούχος</th>
                <th className="px-4 py-2 font-semibold">Τελευταία έξοδος</th>
                <th className="px-4 py-2 font-semibold">Τελευταία ως αδειούχος</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {rows.map((r) => (
                <tr key={r.soldierId}>
                  <td className="px-4 py-2 font-medium"><Link to={`/soldiers/${r.soldierId}`} className="hover:underline">{r.name}</Link></td>
                  <td className="px-4 py-2 tabular-nums">{r.exits}</td>
                  <td className={cn('px-4 py-2 tabular-nums', maxStays - minStays > 1 && r.stays === maxStays && 'font-semibold text-amber-700 dark:text-amber-300')}>{r.stays}</td>
                  <td className="px-4 py-2">{r.lastExit ? formatDateEl(r.lastExit, 'dd/MM/yyyy') : '—'}</td>
                  <td className="px-4 py-2">{r.lastStay ? formatDateEl(r.lastStay, 'dd/MM/yyyy') : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-xs text-slate-500">Με πορτοκαλί: όσοι έχουν τις περισσότερες ημέρες ως αδειούχοι, όταν η διαφορά από τους λιγότερους είναι πάνω από 1.</p>
    </div>
  );
}
