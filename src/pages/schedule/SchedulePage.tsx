import { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Link, useSearchParams } from 'react-router-dom';
import { AlertTriangle, BadgeCheck, CalendarPlus, ChevronLeft, FileDown, ChevronRight, ListChecks, Lock, LockOpen, Redo2, RefreshCw, Trash2, Undo2, Unlock } from 'lucide-react';
import { db } from '../../db/schema';
import { useAllDuties, useAllSoldiers } from '../../hooks/useData';
import { el } from '../../i18n/el';
import { cn } from '../../lib/cn';
import { conflictTitle } from '../../lib/conflicts';
import { addDaysIso, addMonthsIso, dateRange, endOfMonthIso, formatDateEl, formatDateTimeEl, isIsoDate, isWeekendDate, startOfMonthIso, startOfWeekIso, todayIso } from '../../lib/dates';
import { scoreTone } from '../../lib/score';
import { auditPeriod, ConflictError, finalizePeriod, previewMove, previewSwap, removeAssignments, setLocked, unfinalizePeriods, type ChangeConflict } from '../../services/editing';
import type { RegenScope } from '../../services/regeneration';
import { assignmentsBetween, buildFairnessReport, finalizedOverlapping } from '../../services/scheduling';
import { assignmentEntries, buildGrid, dayTotals, type Grid } from '../../services/scheduleView';
import { toast } from '../../state/toast';
import { recordChange, redo, undo, useUndo } from '../../state/undo';
import { Badge } from '../../ui/components/Badge';
import { Button } from '../../ui/components/Button';
import { Card } from '../../ui/components/Card';
import { TextField } from '../../ui/components/form';
import { PageHeader } from '../../ui/components/PageHeader';
import { CellFooter, DropCell, EntryChip, PeriodGrid, type DropTarget, type GridInteraction } from '../../ui/components/PeriodGrid';
import { Tabs } from '../../ui/components/Tabs';
import { ConfirmDialog } from '../../ui/components/ConfirmDialog';
import type { Assignment } from '../../validation/schemas';
import { AddAssignmentDialog, type AddTarget } from './edit/AddAssignmentDialog';
import { AssignmentDialog } from './edit/AssignmentDialog';
import { DropDialog } from './edit/DropDialog';
import { applyDrop, DROP_SUCCESS, type DropPlan } from './edit/drop';
import { LockDialog } from './edit/LockDialog';
import { RegenerateDialog } from './edit/RegenerateDialog';
import { SoldierReportTable } from './SoldierReportTable';

type View = 'day' | 'week' | 'month' | 'fairness';
const VIEWS: { value: View; label: string }[] = [
  { value: 'day', label: 'Ημέρα' },
  { value: 'week', label: 'Εβδομάδα' },
  { value: 'month', label: 'Μήνας' },
  { value: 'fairness', label: 'Δικαιοσύνη' },
];
const WEEK_HEAD = ['Δευ', 'Τρι', 'Τετ', 'Πεμ', 'Παρ', 'Σαβ', 'Κυρ'];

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

  const title = view === 'day' ? formatDateEl(anchor, 'EEEE dd MMMM yyyy') : view === 'week' ? `${formatDateEl(start, 'dd/MM')} – ${formatDateEl(end, 'dd/MM/yyyy')}` : formatDateEl(anchor, 'LLLL yyyy');

  return (
    <>
      <PageHeader
        title={el.nav.schedule}
        subtitle={
          <>
            Οι αποθηκευμένες υπηρεσίες ανά ημέρα, εβδομάδα ή μήνα. Πατήστε ένα όνομα για αλλαγές ή μια κενή θέση για προσθήκη.
            <span className="hidden pointer-fine:inline"> Με το ποντίκι: σύρετε ένα όνομα σε άλλη θέση για μετακίνηση ή πάνω σε άλλο όνομα για ανταλλαγή.</span>
          </>
        }
        actions={
          <>
            <Link to={`/export?from=${start}&to=${end}`} className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800">
              <FileDown className="h-4 w-4" aria-hidden /> Εξαγωγή
            </Link>
            <Link to="/schedule/new" className="inline-flex items-center gap-2 rounded-lg bg-brand-700 px-4 py-2 text-sm font-medium text-white hover:bg-brand-800 dark:bg-brand-600 dark:hover:bg-brand-500">
              <CalendarPlus className="h-4 w-4" aria-hidden /> {el.nav.newSchedule}
            </Link>
          </>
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
          <ScheduleEditor key={`${view}|${start}`} view={view} anchor={anchor} start={start} end={end} title={title} onDay={(d) => go({ view: 'day', date: d })} />
        </>
      )}
    </>
  );
}

type EditDialog =
  | { kind: 'entry'; id: string }
  | { kind: 'add'; target: AddTarget }
  | { kind: 'lock' }
  | { kind: 'regen'; scope: RegenScope['kind']; date?: string }
  | { kind: 'finalize' }
  | { kind: 'unfinalize' }
  | { kind: 'deleteSelected' }
  | { kind: 'drop'; plan: DropPlan; conflicts: ChangeConflict[] }
  | null;

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return !!el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName));
}

/** Schedule views plus every editing tool: dialogs, selection, locks, regeneration, undo/redo, finalization. */
function ScheduleEditor({ view, anchor, start, end, title, onDay }: { view: Exclude<View, 'fairness'>; anchor: string; start: string; end: string; title: string; onDay: (d: string) => void }) {
  const soldiers = useAllSoldiers();
  const duties = useAllDuties();
  const assignments = useLiveQuery(() => assignmentsBetween(db, start, end), [start, end]);
  const audit = useLiveQuery(() => auditPeriod(db, start, end), [start, end]);
  const finalized = useLiveQuery(() => finalizedOverlapping(db, start, end), [start, end]);
  const { past, future, busy } = useUndo();
  const [dialog, setDialog] = useState<EditDialog>(null);
  const [selecting, setSelecting] = useState(false);
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(new Set());
  const [working, setWorking] = useState(false);

  // Fairness of a single day is judged against its week.
  const fairRange = view === 'day' ? { from: startOfWeekIso(anchor), to: addDaysIso(startOfWeekIso(anchor), 6) } : { from: start, to: end };

  const readOnlyDates = new Set<string>();
  for (const p of finalized ?? []) for (const d of dateRange(p.startDate < start ? start : p.startDate, p.endDate > end ? end : p.endDate)) readOnlyDates.add(d);
  const allFinal = readOnlyDates.size === dateRange(start, end).length;

  const step = async (dir: 'undo' | 'redo') => {
    const r = dir === 'undo' ? await undo() : await redo();
    if (r.ok) toast.info(`${dir === 'undo' ? 'Αναιρέθηκε' : 'Επαναλήφθηκε'}: ${r.label}.`);
    else toast.error(r.message);
  };
  const stepRef = useRef(step);
  useEffect(() => {
    stepRef.current = step;
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || isTyping(e.target) || document.querySelector('[role="dialog"]')) return;
      const key = e.key.toLowerCase();
      if (key === 'z' && !e.shiftKey) {
        e.preventDefault();
        void stepRef.current('undo');
      } else if (key === 'y' || (key === 'z' && e.shiftKey)) {
        e.preventDefault();
        void stepRef.current('redo');
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  if (!soldiers || !duties || !assignments || !audit || !finalized) return <p className="text-sm text-slate-500">{el.common.loading}</p>;

  const byId = new Map(soldiers.map((s) => [s.id, s]));
  const grid = buildGrid(duties, assignmentEntries(assignments, byId), start, end);
  const selected = new Set([...selectedIds].filter((id) => assignments.some((a) => a.id === id)));
  const selectedRows = assignments.filter((a) => selected.has(a.id));
  const deletable = selectedRows.filter((a) => !a.isLocked && !readOnlyDates.has(a.date));
  const totals = dayTotals(grid);
  const unfilled = [...totals.values()].reduce((s, t) => s + t.unfilled, 0);
  const active = dialog?.kind === 'entry' ? assignments.find((a) => a.id === dialog.id) : undefined;

  const interaction: GridInteraction = {
    conflicts: audit,
    readOnlyDates,
    selected: selecting ? selected : undefined,
    onEntry: (e) => {
      if (!selecting) return setDialog({ kind: 'entry', id: e.key });
      const next = new Set(selected);
      if (next.has(e.key)) next.delete(e.key);
      else next.add(e.key);
      setSelectedIds(next);
    },
    onAdd: (dutyId, date) => setDialog({ kind: 'add', target: { dutyId, date, dutyName: duties.find((d) => d.id === dutyId)?.name ?? '—' } }),
    onDrop: (id, target) => void drop(id, target),
  };

  /** Drag and drop: saved at once when no rule is broken, otherwise the user confirms an override. */
  const drop = async (id: string, target: DropTarget) => {
    const a = assignments.find((x) => x.id === id);
    if (!a) return;
    const who = (x: Assignment) => byId.get(x.soldierId)?.fullName ?? x.soldierNameSnapshot;
    let plan: DropPlan;
    if (target.kind === 'entry') {
      const b = assignments.find((x) => x.id === target.id);
      if (!b || b.id === a.id || b.soldierId === a.soldierId) return;
      const where = (x: Assignment) => `${duties.find((d) => d.id === x.dutyId)?.name ?? x.dutyNameSnapshot} ${formatDateEl(x.date, 'EEE dd/MM')}`;
      plan = { kind: 'swap', a: a.id, b: b.id, label: `Ανταλλαγή: ${who(a)} (${where(a)}) ↔ ${who(b)} (${where(b)})` };
    } else {
      if (target.dutyId === a.dutyId && target.date === a.date) return;
      plan = { kind: 'move', id: a.id, to: { dutyId: target.dutyId, date: target.date }, label: `${who(a)} → ${duties.find((d) => d.id === target.dutyId)?.name ?? '—'} ${formatDateEl(target.date, 'EEE dd/MM')}` };
    }
    try {
      const check = plan.kind === 'move' ? await previewMove(db, plan.id, plan.to) : await previewSwap(db, plan.a, plan.b);
      if (!check.ok) return toast.error(check.error);
      if (check.conflicts.length) return setDialog({ kind: 'drop', plan, conflicts: check.conflicts });
      recordChange(await applyDrop(plan));
      toast.success(DROP_SUCCESS[plan.kind]);
    } catch (e) {
      if (e instanceof ConflictError) setDialog({ kind: 'drop', plan, conflicts: e.conflicts });
      else toast.error((e as Error).message);
    }
  };

  const bulkLock = async (lock: boolean) => {
    setWorking(true);
    try {
      const change = await setLocked(db, selectedRows.filter((a) => !readOnlyDates.has(a.date)).map((a) => a.id), lock);
      recordChange(change);
      toast.success(change ? `${lock ? 'Κλειδώθηκαν' : 'Ξεκλειδώθηκαν'} ${change.after.length} αναθέσεις.` : 'Καμία αλλαγή.');
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setWorking(false);
    }
  };
  const deleteSelected = async () => {
    setDialog(null);
    setWorking(true);
    try {
      recordChange(await removeAssignments(db, deletable.map((a) => a.id)));
      setSelectedIds(new Set());
      toast.success(`Διαγράφηκαν ${deletable.length} αναθέσεις.`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setWorking(false);
    }
  };
  const finalize = async () => {
    setDialog(null);
    setWorking(true);
    try {
      await finalizePeriod(db, start, end);
      setSelecting(false);
      toast.success(`Το πρόγραμμα ${formatDateEl(start, 'dd/MM')}–${formatDateEl(end, 'dd/MM/yyyy')} οριστικοποιήθηκε.`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setWorking(false);
    }
  };
  const unfinalize = async () => {
    setDialog(null);
    setWorking(true);
    try {
      const n = await unfinalizePeriods(db, start, end);
      toast.success(n ? 'Η οριστικοποίηση άρθηκε.' : 'Δεν υπήρχε οριστικοποίηση.');
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setWorking(false);
    }
  };

  const lastPast = past[past.length - 1];
  const lastFuture = future[future.length - 1];

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2" role="toolbar" aria-label="Επεξεργασία προγράμματος">
        <Button variant="secondary" size="sm" disabled={!lastPast || busy} onClick={() => void step('undo')} title={lastPast ? `Αναίρεση: ${lastPast.label} (Ctrl+Z)` : 'Αναίρεση'}>
          <Undo2 className="h-4 w-4" aria-hidden /> Αναίρεση
        </Button>
        <Button variant="secondary" size="sm" disabled={!lastFuture || busy} onClick={() => void step('redo')} title={lastFuture ? `Επανάληψη: ${lastFuture.label} (Ctrl+Y)` : 'Επανάληψη'}>
          <Redo2 className="h-4 w-4" aria-hidden /> Επανάληψη
        </Button>
        <span className="mx-1 hidden h-6 w-px bg-slate-200 sm:block dark:bg-slate-700" aria-hidden />
        {view !== 'month' && (
          <Button variant={selecting ? 'primary' : 'secondary'} size="sm" aria-pressed={selecting} disabled={allFinal} onClick={() => { setSelecting(!selecting); setSelectedIds(new Set()); }}>
            <ListChecks className="h-4 w-4" aria-hidden /> Επιλογή
          </Button>
        )}
        <Button variant="secondary" size="sm" disabled={allFinal || assignments.length === 0} onClick={() => setDialog({ kind: 'lock' })}>
          <Lock className="h-4 w-4" aria-hidden /> Κλείδωμα…
        </Button>
        <Button variant="secondary" size="sm" disabled={allFinal} onClick={() => setDialog({ kind: 'regen', scope: view === 'day' ? 'day' : 'all', date: view === 'day' ? anchor : undefined })}>
          <RefreshCw className="h-4 w-4" aria-hidden /> Αναδημιουργία…
        </Button>
        {!allFinal && (
          <Button variant="secondary" size="sm" disabled={working} onClick={() => setDialog({ kind: 'finalize' })}>
            <BadgeCheck className="h-4 w-4" aria-hidden /> Οριστικοποίηση
          </Button>
        )}
        {finalized.length > 0 && (
          <Button variant="secondary" size="sm" disabled={working} onClick={() => setDialog({ kind: 'unfinalize' })}>
            <LockOpen className="h-4 w-4" aria-hidden /> Άρση οριστικοποίησης
          </Button>
        )}
      </div>

      {finalized.length > 0 && (
        <div className="mb-3 flex items-start gap-2 rounded-xl border border-brand-300 bg-brand-50 px-4 py-2 text-sm text-brand-900 dark:border-brand-800 dark:bg-brand-950/40 dark:text-brand-100">
          <BadgeCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span>
            {finalized.map((p) => `Οριστικοποιημένο πρόγραμμα ${formatDateEl(p.startDate, 'dd/MM')}–${formatDateEl(p.endDate, 'dd/MM/yyyy')} (${formatDateTimeEl(p.finalizedAt)})`).join(' · ')}. Οι ημέρες αυτές είναι μόνο για ανάγνωση.
          </span>
        </div>
      )}

      {audit.size > 0 && (
        <details className="mb-3 rounded-xl border border-red-300 bg-white px-4 py-2 text-sm dark:border-red-900 dark:bg-slate-900">
          <summary className="cursor-pointer font-semibold text-red-800 dark:text-red-200">
            <AlertTriangle className="mr-1 inline h-4 w-4" aria-hidden /> {audit.size} {audit.size === 1 ? 'ανάθεση παραβιάζει' : 'αναθέσεις παραβιάζουν'} κανόνες
          </summary>
          <ul className="mt-2 space-y-1">
            {assignments
              .filter((a) => audit.has(a.id))
              .sort((x, y) => x.start.localeCompare(y.start))
              .map((a) => (
                <li key={a.id}>
                  <button type="button" className="text-left hover:underline" onClick={() => setDialog({ kind: 'entry', id: a.id })}>
                    {formatDateEl(a.date, 'EEE dd/MM')} · {duties.find((d) => d.id === a.dutyId)?.name ?? a.dutyNameSnapshot} · {byId.get(a.soldierId)?.fullName ?? a.soldierNameSnapshot}: {conflictTitle(audit.get(a.id)).replace('Σύγκρουση: ', '')}
                  </button>
                </li>
              ))}
          </ul>
        </details>
      )}

      {selecting && (
        <div className="sticky top-0 z-20 mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-brand-300 bg-white px-4 py-2 text-sm shadow-sm dark:border-brand-800 dark:bg-slate-900" aria-live="polite">
          <span className="font-medium">{selected.size} επιλεγμένες</span>
          <span className="text-slate-500">· πατήστε ονόματα για επιλογή</span>
          <span className="ml-auto flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" disabled={!selected.size || working} onClick={() => void bulkLock(true)}>
              <Lock className="h-4 w-4" aria-hidden /> Κλείδωμα
            </Button>
            <Button size="sm" variant="secondary" disabled={!selected.size || working} onClick={() => void bulkLock(false)}>
              <Unlock className="h-4 w-4" aria-hidden /> Ξεκλείδωμα
            </Button>
            <Button size="sm" variant="secondary" disabled={!selected.size} onClick={() => setDialog({ kind: 'regen', scope: 'selection' })}>
              <RefreshCw className="h-4 w-4" aria-hidden /> Αναδημιουργία
            </Button>
            <Button size="sm" variant="secondary" disabled={!deletable.length || working} onClick={() => setDialog({ kind: 'deleteSelected' })} className="text-red-700 dark:text-red-300">
              <Trash2 className="h-4 w-4" aria-hidden /> Διαγραφή
            </Button>
            <Button size="sm" variant="ghost" onClick={() => { setSelecting(false); setSelectedIds(new Set()); }}>
              Τέλος επιλογής
            </Button>
          </span>
        </div>
      )}

      {view === 'week' ? (
        <PeriodGrid grid={grid} caption={`Πρόγραμμα εβδομάδας ${title}`} onDateClick={onDay} interaction={interaction} />
      ) : view === 'day' ? (
        <DayView grid={grid} interaction={interaction} />
      ) : (
        <MonthView grid={grid} anchor={anchor} onDay={onDay} conflicts={audit} assignments={assignments} readOnlyDates={readOnlyDates} />
      )}

      {dialog?.kind === 'entry' && active && (
        <AssignmentDialog assignment={active} range={fairRange} assignments={assignments} soldiers={soldiers} duties={duties} conflicts={audit.get(active.id) ?? []} readOnlyDates={readOnlyDates} onClose={() => setDialog(null)} />
      )}
      {dialog?.kind === 'drop' && <DropDialog plan={dialog.plan} conflicts={dialog.conflicts} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'add' && <AddAssignmentDialog target={dialog.target} range={fairRange} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'lock' && <LockDialog range={{ from: start, to: end }} assignments={assignments} duties={duties} readOnlyDates={readOnlyDates} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'regen' && (
        <RegenerateDialog
          range={fairRange.from <= start && fairRange.to >= end ? fairRange : { from: start, to: end }}
          duties={duties}
          soldiers={soldiers}
          selection={[...selected]}
          initialScope={dialog.scope}
          initialDate={dialog.date}
          onClose={() => setDialog(null)}
          onApplied={() => setSelectedIds(new Set())}
        />
      )}
      <ConfirmDialog open={dialog?.kind === 'deleteSelected'} title="Διαγραφή αναθέσεων" danger confirmLabel="Διαγραφή" onCancel={() => setDialog(null)} onConfirm={() => void deleteSelected()}>
        <p>
          Θα διαγραφούν <strong>{deletable.length}</strong> αναθέσεις.{selectedRows.length > deletable.length && ` ${selectedRows.length - deletable.length} κλειδωμένες ή οριστικοποιημένες δεν θα διαγραφούν.`} Μπορείτε να το αναιρέσετε.
        </p>
      </ConfirmDialog>
      <ConfirmDialog open={dialog?.kind === 'finalize'} title="Οριστικοποίηση προγράμματος" confirmLabel="Οριστικοποίηση" onCancel={() => setDialog(null)} onConfirm={() => void finalize()}>
        <p>
          Το πρόγραμμα <strong>{formatDateEl(start, 'dd/MM')}–{formatDateEl(end, 'dd/MM/yyyy')}</strong> ({assignments.length} αναθέσεις) θα κλειδωθεί και οι ημέρες του θα γίνουν μόνο για ανάγνωση. Μπορείτε να άρετε την οριστικοποίηση αργότερα.
        </p>
        {(unfilled > 0 || audit.size > 0) && (
          <p className="rounded-lg bg-amber-50 p-2 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
            Προσοχή:{unfilled > 0 && ` ${unfilled} ακάλυπτες θέσεις.`}{audit.size > 0 && ` ${audit.size} αναθέσεις με συγκρούσεις.`}
          </p>
        )}
      </ConfirmDialog>
      <ConfirmDialog open={dialog?.kind === 'unfinalize'} title="Άρση οριστικοποίησης" confirmLabel="Άρση" onCancel={() => setDialog(null)} onConfirm={() => void unfinalize()}>
        <p>Οι ημέρες θα ξαναγίνουν επεξεργάσιμες. Ξεκλειδώνονται μόνο οι αναθέσεις που κλείδωσε η οριστικοποίηση· όσες είχατε κλειδώσει εσείς μένουν κλειδωμένες.</p>
      </ConfirmDialog>
    </>
  );
}

function DayView({ grid, interaction }: { grid: Grid; interaction: GridInteraction }) {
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
          <DropCell as="article" key={r.dutyId} row={r} date={date} interaction={interaction} className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900" style={{ borderLeft: `4px solid ${r.color}` }}>
            <header className="mb-2 flex items-start justify-between gap-2">
              <div>
                <h3 className={cn('font-semibold', r.inactive && 'text-slate-500 dark:text-slate-400 line-through')}>{r.name}</h3>
                {r.time && <p className="text-xs text-slate-500">{r.time}</p>}
              </div>
              <Badge tone={missing ? 'red' : 'green'}>
                {c.entries.length}/{c.required || c.entries.length}
              </Badge>
            </header>
            <ul className="space-y-1 text-sm">
              {c.entries.map((e) => (
                <li key={e.key}>
                  <EntryChip entry={e} color={r.color} interaction={interaction} className="text-sm" />
                </li>
              ))}
              {c.entries.length === 0 && missing === 0 && <li className="text-slate-500 dark:text-slate-400">—</li>}
              <li>
                <CellFooter row={r} cell={c} interaction={interaction} />
              </li>
            </ul>
          </DropCell>
        );
      })}
    </div>
  );
}

function MonthView({ grid, anchor, onDay, conflicts, assignments, readOnlyDates }: { grid: Grid; anchor: string; onDay: (d: string) => void; conflicts: ReadonlyMap<string, unknown>; assignments: Assignment[]; readOnlyDates: ReadonlySet<string> }) {
  const totals = dayTotals(grid);
  const first = startOfWeekIso(startOfMonthIso(anchor));
  const last = addDaysIso(startOfWeekIso(endOfMonthIso(anchor)), 6);
  const month = anchor.slice(0, 7);
  const today = todayIso();
  const conflictDays = new Map<string, number>();
  for (const a of assignments) if (conflicts.has(a.id)) conflictDays.set(a.date, (conflictDays.get(a.date) ?? 0) + 1);
  return (
    <div className="overflow-x-auto">
      <div className="grid grid-cols-7 overflow-hidden sm:min-w-[700px] rounded-xl border border-slate-200 bg-slate-200 gap-px dark:border-slate-800 dark:bg-slate-800">
        {WEEK_HEAD.map((d) => (
          <div key={d} className="bg-slate-50 px-1 py-1.5 text-xs font-semibold text-slate-500 sm:px-2 dark:bg-slate-900">{d}</div>
        ))}
        {dateRange(first, last).map((d) => {
          const inMonth = d.startsWith(month);
          const t = totals.get(d);
          const k = conflictDays.get(d) ?? 0;
          const rows = grid.rows.filter((r) => r.cells[d] && (r.cells[d].entries.length || r.cells[d].required));
          return (
            <button
              key={d}
              type="button"
              disabled={!inMonth}
              onClick={() => onDay(d)}
              aria-label={`${formatDateEl(d, 'EEEE dd/MM')}${t ? `: ${t.assigned} αναθέσεις, ${t.unfilled} ακάλυπτες` : ''}${k ? `, ${k} συγκρούσεις` : ''}${readOnlyDates.has(d) ? ', οριστικοποιημένη' : ''}`}
              className={cn('min-h-16 min-w-0 bg-white p-1 text-left sm:min-h-28 sm:p-1.5 align-top hover:bg-brand-50 disabled:cursor-default disabled:bg-slate-50 dark:bg-slate-900 dark:hover:bg-slate-800 dark:disabled:bg-slate-950', d === today && 'ring-2 ring-inset ring-brand-500')}
            >
              <div className="mb-1 flex flex-col items-start gap-0.5 sm:flex-row sm:items-center sm:justify-between sm:gap-1">
                <span className={cn('flex items-center gap-1 text-sm font-semibold', !inMonth && 'text-slate-300 dark:text-slate-700', isWeekendDate(d) && inMonth && 'text-brand-700 dark:text-brand-300')}>
                  {Number(d.slice(8))}
                  {inMonth && readOnlyDates.has(d) && <Lock className="h-3 w-3 text-slate-400" aria-hidden />}
                </span>
                <span className="flex gap-1">
                  {inMonth && k > 0 && <span className="rounded-full bg-red-600 px-1.5 text-xs font-medium text-white" aria-hidden>⚠{k}</span>}
                  {inMonth && t && t.unfilled > 0 && <span className="rounded-full bg-red-100 px-1.5 text-xs font-medium text-red-700 dark:bg-red-900/40 dark:text-red-300">−{t.unfilled}</span>}
                </span>
              </div>
              {inMonth && (
                <ul className="hidden space-y-0.5 sm:block">
                  {rows.slice(0, 4).map((r) => (
                    <li key={r.dutyId} className="flex items-center gap-1 truncate text-[11px] leading-tight">
                      <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: r.color }} aria-hidden />
                      <span className="truncate">{r.cells[d].entries.map((e) => e.label.split(' ').slice(-1)[0]).join(', ') || <em className="text-red-600">{r.name}</em>}</span>
                    </li>
                  ))}
                  {rows.length > 4 && <li className="text-[11px] text-slate-500 dark:text-slate-400">+{rows.length - 4} ακόμα</li>}
                </ul>
              )}
              {/* Phones: just the count; the day view has the names. */}
              {inMonth && t && t.assigned > 0 && <div className="text-[11px] tabular-nums text-slate-500 sm:hidden" aria-hidden>{t.assigned} υπ.</div>}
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
