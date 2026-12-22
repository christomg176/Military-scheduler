import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Link, useNavigate } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, ArrowRight, CalendarPlus, Loader2, RefreshCw, Save, Shuffle, X } from 'lucide-react';
import { db } from '../../db/schema';
import { EngineCancelledError, type EngineInput, type EngineProgress, type EngineResult } from '../../engine';
import { useAllDuties, useAllSoldiers } from '../../hooks/useData';
import { el } from '../../i18n/el';
import { cn } from '../../lib/cn';
import { addDaysIso, addMonthsIso, daysBetween, formatDateEl, todayIso } from '../../lib/dates';
import { scoreTone } from '../../lib/score';
import { describeRecurrence } from '../../db/repositories/duties';
import { startScheduler, type SchedulerRun } from '../../services/schedulerClient';
import { buildEngineInput, existingInPeriod, finalizedOverlapping, loadFairnessSettings, loadSchedulingRules, saveGeneratedSchedule, weightsFromSettings, type GenerationMode, type GenerationParams } from '../../services/scheduling';
import { buildGrid, type GridEntry } from '../../services/scheduleView';
import { toast } from '../../state/toast';
import { recordChange } from '../../state/undo';
import { Button } from '../../ui/components/Button';
import { Card } from '../../ui/components/Card';
import { CheckList } from '../../ui/components/CheckList';
import { ConfirmDialog } from '../../ui/components/ConfirmDialog';
import { NumberField, TextField } from '../../ui/components/form';
import { PageHeader } from '../../ui/components/PageHeader';
import { PeriodGrid } from '../../ui/components/PeriodGrid';
import { WeightsEditor } from '../../ui/components/WeightsEditor';
import type { FairnessSetting } from '../../validation/schemas';
import { SoldierReportTable } from './SoldierReportTable';

/** UI limit; the engine itself accepts up to a year. */
const MAX_DAYS = 92;
const STEPS = ['Περίοδος', 'Στρατιώτες', 'Υπηρεσίες', 'Κριτήρια'] as const;
type Kind = 'day' | 'week' | 'month' | 'custom';
const KINDS: { value: Kind; label: string }[] = [
  { value: 'day', label: 'Ημερήσιο' },
  { value: 'week', label: 'Εβδομαδιαίο' },
  { value: 'month', label: 'Μηνιαίο' },
  { value: 'custom', label: 'Προσαρμοσμένο' },
];
const PHASES: Record<EngineProgress['phase'], string> = {
  prepare: 'Προετοιμασία δεδομένων',
  greedy: 'Αρχική κατανομή',
  improve: 'Βελτίωση δικαιοσύνης',
  finalize: 'Ολοκλήρωση',
};

type Stage = { kind: 'config' } | { kind: 'running'; progress: EngineProgress | null } | { kind: 'result'; input: EngineInput; result: EngineResult; params: GenerationParams };

export function NewSchedulePage() {
  const navigate = useNavigate();
  const soldiers = useAllSoldiers();
  const duties = useAllDuties();
  const defaults = useLiveQuery(async () => ({ fairness: await loadFairnessSettings(db), rules: await loadSchedulingRules(db) }), []);

  const [step, setStep] = useState(0);
  const [kind, setKind] = useState<Kind>('week');
  const [start, setStart] = useState(() => addDaysIso(todayIso(), 1));
  const [customEnd, setCustomEnd] = useState(() => addDaysIso(todayIso(), 7));
  const [mode, setMode] = useState<GenerationMode>('replace');
  const [soldierSel, setSoldierSel] = useState<string[] | null>(null);
  const [dutySel, setDutySel] = useState<string[] | null>(null);
  const [weightsSel, setWeightsSel] = useState<FairnessSetting[] | null>(null);
  const [lookbackSel, setLookbackSel] = useState<number | null | undefined>(undefined);
  const [seed, setSeed] = useState<number | null>(1);
  const [stage, setStage] = useState<Stage>({ kind: 'config' });
  const [confirmSave, setConfirmSave] = useState(false);
  const [saving, setSaving] = useState(false);
  const runRef = useRef<SchedulerRun | null>(null);
  useEffect(() => () => runRef.current?.cancel(), []);

  const end = kind === 'day' ? start : kind === 'week' ? addDaysIso(start, 6) : kind === 'month' ? addDaysIso(addMonthsIso(start, 1), -1) : customEnd;
  const days = start && end ? daysBetween(start, end) : 0;

  const activeSoldiers = useMemo(() => (soldiers ?? []).filter((s) => !s.deletedAt && s.status === 'active'), [soldiers]);
  const schedulable = useMemo(() => (duties ?? []).filter((d) => !d.deletedAt && d.isActive && !d.isTemplate), [duties]);
  const soldierIds = soldierSel ?? activeSoldiers.map((s) => s.id);
  const dutyIds = dutySel ?? schedulable.map((d) => d.id);
  const weights = weightsSel ?? defaults?.fairness ?? [];
  const lookback = lookbackSel === undefined ? (defaults?.rules.lookbackDays ?? 30) : lookbackSel;

  const dutyKey = dutyIds.join(',');
  const existing = useLiveQuery(() => (start && end && start <= end ? existingInPeriod(db, start, end, dutyKey ? dutyKey.split(',') : []) : { total: 0, locked: 0 }), [start, end, dutyKey]);

  const finalized = useLiveQuery(() => (start && end && start <= end ? finalizedOverlapping(db, start, end) : []), [start, end]);
  const finalHit = finalized?.[0];
  const periodError = !start || !end
    ? 'Επιλέξτε ημερομηνίες.'
    : start > end
      ? 'Η λήξη πρέπει να είναι μετά την έναρξη.'
      : days > MAX_DAYS
        ? `Έως ${MAX_DAYS} ημέρες ανά πρόγραμμα.`
        : finalHit
          ? `Η περίοδος περιλαμβάνει οριστικοποιημένο πρόγραμμα (${formatDateEl(finalHit.startDate, 'dd/MM')}–${formatDateEl(finalHit.endDate, 'dd/MM/yyyy')}). Επιλέξτε άλλη περίοδο ή άρετε την οριστικοποίηση από το Πρόγραμμα.`
          : null;
  const lookbackError = lookback == null || lookback < 0 || lookback > 365 ? 'Ακέραιος από 0 έως 365.' : null;
  const seedError = seed == null || !Number.isInteger(seed) ? 'Ακέραιος αριθμός.' : null;
  const stepErrors = [periodError, soldierIds.length ? null : 'Επιλέξτε τουλάχιστον έναν στρατιώτη.', dutyIds.length ? null : 'Επιλέξτε τουλάχιστον μία υπηρεσία.', lookbackError ?? seedError];

  const params = (): GenerationParams => ({ startDate: start, endDate: end, soldierIds, dutyIds, lookbackDays: lookback ?? 0, seed: seed ?? 1, mode, weights: weightsFromSettings(weights) });

  const generate = async (p: GenerationParams) => {
    setStage({ kind: 'running', progress: null });
    try {
      const input = await buildEngineInput(db, p);
      const run = startScheduler(input, (progress) => setStage((s) => (s.kind === 'running' ? { kind: 'running', progress } : s)));
      runRef.current = run;
      const result = await run.promise;
      setStage({ kind: 'result', input, result, params: p });
    } catch (e) {
      setStage({ kind: 'config' });
      if (e instanceof EngineCancelledError) toast.info('Η δημιουργία ακυρώθηκε.');
      else toast.error((e as Error).message);
    } finally {
      runRef.current = null;
    }
  };

  const save = async () => {
    if (stage.kind !== 'result') return;
    setConfirmSave(false);
    setSaving(true);
    try {
      const out = await saveGeneratedSchedule(db, stage.params, stage.result);
      recordChange(out.change);
      toast.success(`Το πρόγραμμα αποθηκεύτηκε: ${out.added} αναθέσεις${out.removed ? `, ${out.removed} αντικαταστάθηκαν` : ''}. Αναίρεση από το Πρόγραμμα αν χρειαστεί.`);
      const view = daysBetween(stage.params.startDate, stage.params.endDate) > 7 ? 'month' : stage.params.startDate === stage.params.endDate ? 'day' : 'week';
      navigate(`/schedule?view=${view}&date=${stage.params.startDate}`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  if (!soldiers || !duties || !defaults) return <p className="text-sm text-slate-500">{el.common.loading}</p>;

  if (stage.kind === 'running') {
    const p = stage.progress;
    return (
      <>
        <PageHeader title={el.nav.newSchedule} />
        <Card className="mx-auto max-w-lg text-center">
          <Loader2 className="mx-auto mb-3 h-8 w-8 animate-spin text-brand-600" aria-hidden />
          <p className="font-medium">{p ? PHASES[p.phase] : 'Έναρξη…'}</p>
          <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={p?.percent ?? 0} aria-label="Πρόοδος δημιουργίας">
            <div className="h-full bg-brand-600 transition-all" style={{ width: `${p?.percent ?? 0}%` }} />
          </div>
          <Button variant="secondary" className="mt-4" onClick={() => runRef.current?.cancel()}>
            <X className="h-4 w-4" aria-hidden /> Ακύρωση
          </Button>
        </Card>
      </>
    );
  }

  if (stage.kind === 'result') {
    return (
      <ResultView
        stage={stage}
        soldiers={soldiers}
        duties={duties}
        saving={saving}
        onSave={() => (stage.params.mode === 'replace' && (existing?.total ?? 0) - (existing?.locked ?? 0) > 0 ? setConfirmSave(true) : save())}
        onVariant={() => {
          const next = (stage.params.seed ?? 1) + 1;
          setSeed(next);
          void generate({ ...stage.params, seed: next });
        }}
        onBack={() => setStage({ kind: 'config' })}
        confirm={
          <ConfirmDialog open={confirmSave} title="Αντικατάσταση υπαρχουσών αναθέσεων" confirmLabel="Αποθήκευση" onCancel={() => setConfirmSave(false)} onConfirm={save}>
            <p>
              Θα διαγραφούν <strong>{(existing?.total ?? 0) - (existing?.locked ?? 0)}</strong> υπάρχουσες αναθέσεις των επιλεγμένων υπηρεσιών στην περίοδο και θα αντικατασταθούν από το νέο πρόγραμμα.
            </p>
          </ConfirmDialog>
        }
      />
    );
  }

  const canNext = !stepErrors[step];
  const dutyOptions = schedulable.map((d) => ({ value: d.id, label: d.name, hint: `${d.startTime}–${d.endTime} · ${d.requiredPersonnel} άτ. · ${describeRecurrence(d.recurrence)}` }));
  const soldierOptions = activeSoldiers.map((s) => ({ value: s.id, label: s.fullName, hint: [s.rank, s.department].filter(Boolean).join(' · ') }));

  return (
    <>
      <PageHeader title={el.nav.newSchedule} subtitle="Αυτόματη, δίκαιη κατανομή υπηρεσιών. Θα δείτε το αποτέλεσμα πριν το αποθηκεύσετε." />

      <ol className="mb-6 flex flex-wrap gap-2" aria-label="Βήματα">
        {STEPS.map((label, i) => (
          <li key={label}>
            <button
              type="button"
              disabled={i > step && stepErrors.slice(0, i).some(Boolean)}
              onClick={() => setStep(i)}
              aria-current={i === step ? 'step' : undefined}
              className={cn('flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm font-medium disabled:opacity-50', i === step ? 'border-brand-600 bg-brand-700 text-white' : 'border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800')}
            >
              <span className="tabular-nums">{i + 1}.</span> {label}
            </button>
          </li>
        ))}
      </ol>

      <Card>
        {step === 0 && (
          <div className="space-y-4">
            <div role="radiogroup" aria-label="Είδος προγράμματος" className="flex flex-wrap gap-2">
              {KINDS.map((k) => (
                <button key={k.value} type="button" role="radio" aria-checked={kind === k.value} onClick={() => setKind(k.value)} className={cn('rounded-lg border px-3 py-1.5 text-sm font-medium', kind === k.value ? 'border-brand-600 bg-brand-50 text-brand-800 dark:bg-brand-950/50 dark:text-brand-200' : 'border-slate-300 dark:border-slate-700')}>
                  {k.label}
                </button>
              ))}
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField label="Έναρξη" type="date" value={start} onChange={setStart} required />
              {kind === 'custom' ? (
                <TextField label="Λήξη" type="date" value={customEnd} onChange={setCustomEnd} required error={periodError ?? undefined} />
              ) : (
                <div>
                  <div className="mb-1 text-sm font-medium text-slate-700 dark:text-slate-300">Λήξη</div>
                  <div className="input bg-slate-50 dark:bg-slate-900">{end ? formatDateEl(end, 'EEEE dd/MM/yyyy') : '—'}</div>
                </div>
              )}
            </div>
            {!periodError && (
              <p className="text-sm text-slate-600 dark:text-slate-300">
                {formatDateEl(start, 'EEE dd/MM/yyyy')} – {formatDateEl(end, 'EEE dd/MM/yyyy')} · <strong>{days}</strong> {days === 1 ? 'ημέρα' : 'ημέρες'}
              </p>
            )}
            {periodError && kind !== 'custom' && <p className="text-sm text-red-600" role="alert">{periodError}</p>}
            {!periodError && start < todayIso() && (
              <p className="flex items-center gap-2 text-sm text-amber-700 dark:text-amber-300">
                <AlertTriangle className="h-4 w-4" aria-hidden /> Η περίοδος περιλαμβάνει παρελθοντικές ημερομηνίες.
              </p>
            )}
            {!periodError && (existing?.total ?? 0) > 0 && (
              <fieldset className="rounded-xl border border-amber-300 bg-amber-50 p-3 dark:border-amber-800 dark:bg-amber-950/30">
                <legend className="px-1 text-sm font-semibold text-amber-900 dark:text-amber-200">Υπάρχουν ήδη {existing?.total} αναθέσεις σε αυτή την περίοδο</legend>
                <div className="space-y-2 text-sm">
                  <label className="flex items-start gap-2">
                    <input type="radio" name="mode" className="mt-1 accent-brand-700" checked={mode === 'replace'} onChange={() => setMode('replace')} />
                    <span><strong>Αντικατάσταση</strong>: οι υπάρχουσες αναθέσεις των επιλεγμένων υπηρεσιών θα δημιουργηθούν από την αρχή.</span>
                  </label>
                  <label className="flex items-start gap-2">
                    <input type="radio" name="mode" className="mt-1 accent-brand-700" checked={mode === 'keep'} onChange={() => setMode('keep')} />
                    <span><strong>Συμπλήρωση κενών</strong>: οι υπάρχουσες αναθέσεις μένουν ως έχουν· καλύπτονται μόνο οι κενές θέσεις.</span>
                  </label>
                </div>
              </fieldset>
            )}
          </div>
        )}

        {step === 1 && (
          <div className="space-y-3">
            <p className="text-sm text-slate-500 dark:text-slate-400">Ποιοι στρατιώτες μπορούν να πάρουν υπηρεσία. Άδειες και περιορισμοί του καθενός λαμβάνονται υπόψη αυτόματα.</p>
            <CheckList label="Στρατιώτες" options={soldierOptions} value={soldierIds} onChange={setSoldierSel} emptyText="Δεν υπάρχουν ενεργοί στρατιώτες." />
            {activeSoldiers.length === 0 && <Link to="/soldiers?new=1" className="text-sm font-medium text-brand-700 hover:underline dark:text-brand-300">Προσθήκη στρατιώτη</Link>}
          </div>
        )}

        {step === 2 && (
          <div className="space-y-3">
            <p className="text-sm text-slate-500 dark:text-slate-400">Ποιες ενεργές υπηρεσίες θα προγραμματιστούν. Ανενεργές υπηρεσίες και πρότυπα δεν εμφανίζονται.</p>
            <CheckList label="Υπηρεσίες" options={dutyOptions} value={dutyIds} onChange={setDutySel} emptyText="Δεν υπάρχουν ενεργές υπηρεσίες." />
            {schedulable.length === 0 && <Link to="/duties" className="text-sm font-medium text-brand-700 hover:underline dark:text-brand-300">Ενεργοποίηση υπηρεσιών</Link>}
          </div>
        )}

        {step === 3 && (
          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <NumberField label="Ημέρες ιστορικού" value={lookback} onChange={(v) => setLookbackSel(v)} min={0} max={365} nullable error={lookbackError ?? undefined} hint="Πόσες προηγούμενες ημέρες μετράνε στο ιστορικό φορτίο. 0 = χωρίς ιστορικό." />
              <NumberField label="Παραλλαγή" value={seed} onChange={setSeed} nullable error={seedError ?? undefined} hint="Ίδια παραλλαγή = ίδιο αποτέλεσμα. Άλλος αριθμός δίνει εναλλακτικό, εξίσου έγκυρο πρόγραμμα." />
            </div>
            <div>
              <h3 className="mb-1 text-sm font-semibold">Βάρη δικαιοσύνης</h3>
              <p className="mb-3 text-xs text-slate-500 dark:text-slate-400">
                Οι αλλαγές εδώ ισχύουν μόνο για αυτό το πρόγραμμα. Μόνιμες αλλαγές και επεξηγήσεις: <Link to="/fairness" className="text-brand-700 hover:underline dark:text-brand-300">{el.nav.fairness}</Link>.
              </p>
              <WeightsEditor value={weights} onChange={setWeightsSel} compact />
            </div>
          </div>
        )}

        <div className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-4 dark:border-slate-800">
          <Button variant="secondary" onClick={() => setStep((s) => s - 1)} disabled={step === 0}>
            <ArrowLeft className="h-4 w-4" aria-hidden /> Πίσω
          </Button>
          {stepErrors[step] && step !== 0 && <span className="text-sm text-red-600" role="alert">{stepErrors[step]}</span>}
          {step < STEPS.length - 1 ? (
            <Button onClick={() => setStep((s) => s + 1)} disabled={!canNext}>
              Επόμενο <ArrowRight className="h-4 w-4" aria-hidden />
            </Button>
          ) : (
            <Button onClick={() => void generate(params())} disabled={stepErrors.some(Boolean)}>
              <CalendarPlus className="h-4 w-4" aria-hidden /> Δημιουργία προγράμματος
            </Button>
          )}
        </div>
      </Card>
    </>
  );
}

function ResultView({
  stage,
  soldiers,
  duties,
  saving,
  onSave,
  onVariant,
  onBack,
  confirm,
}: {
  stage: Extract<Stage, { kind: 'result' }>;
  soldiers: NonNullable<ReturnType<typeof useAllSoldiers>>;
  duties: NonNullable<ReturnType<typeof useAllDuties>>;
  saving: boolean;
  onSave: () => void;
  onVariant: () => void;
  onBack: () => void;
  confirm: ReactNode;
}) {
  const { result, input, params } = stage;
  const grid = useMemo(() => {
    const names = new Map(soldiers.map((s) => [s.id, s.fullName]));
    const entries: GridEntry[] = [
      ...input.existing
        .filter((a) => a.date >= params.startDate && a.date <= params.endDate)
        .map((a) => ({ key: `x${a.id}`, dutyId: a.dutyId, date: a.date, soldierId: a.soldierId, label: names.get(a.soldierId) ?? '—', start: a.start, end: a.end })),
      ...result.assignments.map((a, i) => ({ key: `n${i}`, dutyId: a.dutyId, date: a.date, soldierId: a.soldierId, label: names.get(a.soldierId) ?? '—', start: a.start, end: a.end })),
    ];
    return buildGrid(duties.filter((d) => params.dutyIds.includes(d.id)), entries, params.startDate, params.endDate);
  }, [soldiers, duties, input, result, params]);
  const pct = result.coverage.required ? Math.round((100 * result.coverage.filled) / result.coverage.required) : 100;

  return (
    <>
      <PageHeader
        title="Προεπισκόπηση προγράμματος"
        subtitle={`${formatDateEl(params.startDate, 'EEE dd/MM/yyyy')} – ${formatDateEl(params.endDate, 'EEE dd/MM/yyyy')} · δεν έχει αποθηκευτεί ακόμα`}
        actions={
          <>
            <Button variant="secondary" onClick={onBack}>
              <ArrowLeft className="h-4 w-4" aria-hidden /> Ρυθμίσεις
            </Button>
            <Button variant="secondary" onClick={onVariant}>
              <Shuffle className="h-4 w-4" aria-hidden /> Άλλη παραλλαγή
            </Button>
            <Button onClick={onSave} disabled={saving}>
              {saving ? <RefreshCw className="h-4 w-4 animate-spin" aria-hidden /> : <Save className="h-4 w-4" aria-hidden />} Αποθήκευση προγράμματος
            </Button>
          </>
        }
      />

      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Summary label="Νέες αναθέσεις" value={result.assignments.length} />
        <Summary label="Κάλυψη θέσεων" value={`${result.coverage.filled}/${result.coverage.required}`} hint={`${pct}%`} tone={pct === 100 ? 'good' : 'bad'} />
        <Summary label="Δικαιοσύνη" value={result.fairnessScore != null ? `${result.fairnessScore}/100` : '—'} tone={result.fairnessScore == null ? undefined : scoreTone(result.fairnessScore) === 'green' ? 'good' : 'warn'} />
        <Summary label="Ακάλυπτες θέσεις" value={result.unfilled.reduce((s, u) => s + u.required - u.filled, 0)} tone={result.unfilled.length ? 'bad' : 'good'} hint={`χρόνος ${(result.stats.durationMs / 1000).toLocaleString('el-GR', { maximumFractionDigits: 1 })} δλ.`} />
      </div>

      {result.warnings.length > 0 && (
        <Card title="Προειδοποιήσεις" className="mb-6 border-amber-300 dark:border-amber-800">
          <ul className="list-disc space-y-1 pl-5 text-sm text-amber-800 dark:text-amber-200">
            {result.warnings.map((w) => <li key={w}>{w}</li>)}
          </ul>
        </Card>
      )}

      {result.unfilled.length > 0 && (
        <Card title={`Θέσεις που δεν καλύφθηκαν (${result.unfilled.length})`} className="mb-6 border-red-300 dark:border-red-900">
          <ul className="max-h-64 space-y-1 overflow-y-auto text-sm text-red-800 dark:text-red-200">
            {result.unfilled.map((u) => <li key={u.slotKey}>{u.message}</li>)}
          </ul>
        </Card>
      )}

      <section className="mb-6">
        <h2 className="mb-2 text-base font-semibold">Πρόγραμμα</h2>
        <PeriodGrid grid={grid} caption="Προεπισκόπηση προγράμματος" />
      </section>

      <section>
        <h2 className="mb-2 text-base font-semibold">Κατανομή ανά στρατιώτη</h2>
        <p className="mb-2 text-xs text-slate-500 dark:text-slate-400">Πατήστε ένα όνομα για να δείτε γιατί πήρε αυτές τις υπηρεσίες.</p>
        <SoldierReportTable reports={result.soldierReports} />
      </section>
      {confirm}
    </>
  );
}

function Summary({ label, value, hint, tone }: { label: string; value: string | number; hint?: string; tone?: 'good' | 'warn' | 'bad' }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
      <div className={cn('text-2xl font-semibold tabular-nums', tone === 'good' && 'text-brand-700 dark:text-brand-300', tone === 'warn' && 'text-amber-700 dark:text-amber-300', tone === 'bad' && 'text-red-700 dark:text-red-300')}>{value}</div>
      <div className="text-sm text-slate-500 dark:text-slate-400">{label}</div>
      {hint && <div className="text-xs text-slate-500 dark:text-slate-400">{hint}</div>}
    </div>
  );
}
