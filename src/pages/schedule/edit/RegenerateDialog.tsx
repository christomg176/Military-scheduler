import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Loader2, Shuffle } from 'lucide-react';
import { db } from '../../../db/schema';
import { EngineCancelledError, type EngineResult } from '../../../engine';
import { el } from '../../../i18n/el';
import { cn } from '../../../lib/cn';
import { dateRange, formatDateEl } from '../../../lib/dates';
import { startScheduler, type SchedulerRun } from '../../../services/schedulerClient';
import { applyRegeneration, diffRegeneration, prepareRegeneration, type RegenDiff, type RegenPrepared, type RegenScope } from '../../../services/regeneration';
import { toast } from '../../../state/toast';
import { recordChange } from '../../../state/undo';
import { Button } from '../../../ui/components/Button';
import { NumberField, SelectField } from '../../../ui/components/form';
import { Modal } from '../../../ui/components/Modal';
import type { Duty, Soldier } from '../../../validation/schemas';

type ScopeKind = RegenScope['kind'];
type Stage =
  | { kind: 'config'; error: string | null }
  | { kind: 'running'; percent: number }
  | { kind: 'preview'; prepared: RegenPrepared; result: EngineResult; diff: RegenDiff };

interface Props {
  range: { from: string; to: string };
  duties: Duty[];
  soldiers: Soldier[];
  /** Selected assignment ids, when the user came from selection mode. */
  selection: string[];
  initialScope: ScopeKind;
  initialDate?: string;
  onClose: () => void;
  onApplied: () => void;
}

/** Regenerates part of the schedule, shows a before/after diff, and applies it only on confirmation. */
export function RegenerateDialog({ range, duties, soldiers, selection, initialScope, initialDate, onClose, onApplied }: Props) {
  const dates = dateRange(range.from, range.to);
  const schedulable = duties.filter((d) => d.isActive && !d.deletedAt && !d.isTemplate);
  const [scope, setScope] = useState<ScopeKind>(initialScope);
  const [date, setDate] = useState(initialDate && dates.includes(initialDate) ? initialDate : dates[0]);
  const [dutyId, setDutyId] = useState(schedulable[0]?.id ?? '');
  const [seed, setSeed] = useState<number | null>(1);
  const [stage, setStage] = useState<Stage>({ kind: 'config', error: null });
  const [applying, setApplying] = useState(false);
  const runRef = useRef<SchedulerRun | null>(null);
  useEffect(() => () => runRef.current?.cancel(), []);

  const scopes: { value: ScopeKind; label: string }[] = [
    ...(selection.length ? [{ value: 'selection' as const, label: `Επιλεγμένες (${selection.length})` }] : []),
    { value: 'day', label: 'Μία ημέρα' },
    { value: 'duty', label: 'Μία υπηρεσία' },
    { value: 'all', label: 'Όλη η περίοδος' },
  ];
  const toScope = (): RegenScope => (scope === 'selection' ? { kind: 'selection', assignmentIds: selection } : scope === 'day' ? { kind: 'day', date } : scope === 'duty' ? { kind: 'duty', dutyId } : { kind: 'all' });

  const generate = async (useSeed: number) => {
    setStage({ kind: 'running', percent: 0 });
    try {
      const prepared = await prepareRegeneration(db, { from: range.from, to: range.to, scope: toScope(), seed: useSeed });
      const run = startScheduler(prepared.input, (p) => setStage((s) => (s.kind === 'running' ? { kind: 'running', percent: p.percent } : s)));
      runRef.current = run;
      const result = await run.promise;
      setStage({ kind: 'preview', prepared, result, diff: diffRegeneration(prepared, result, soldiers, duties) });
    } catch (e) {
      if (e instanceof EngineCancelledError) setStage({ kind: 'config', error: null });
      else setStage({ kind: 'config', error: (e as Error).message });
    } finally {
      runRef.current = null;
    }
  };

  const apply = async () => {
    if (stage.kind !== 'preview') return;
    setApplying(true);
    try {
      recordChange(await applyRegeneration(db, stage.prepared, stage.result, stage.diff));
      toast.success(`Η αναδημιουργία εφαρμόστηκε: ${stage.diff.changed.length} ${stage.diff.changed.length === 1 ? 'θέση άλλαξε' : 'θέσεις άλλαξαν'}.`);
      onApplied();
      onClose();
    } catch (e) {
      toast.error((e as Error).message);
      setApplying(false);
    }
  };

  const seedError = seed == null || !Number.isInteger(seed) ? 'Ακέραιος αριθμός.' : null;
  let footer;
  if (stage.kind === 'config') {
    footer = (
      <>
        <Button variant="secondary" onClick={onClose}>{el.common.cancel}</Button>
        <Button disabled={!!seedError || (scope === 'duty' && !dutyId)} onClick={() => void generate(seed ?? 1)}>
          Προεπισκόπηση <ArrowRight className="h-4 w-4" aria-hidden />
        </Button>
      </>
    );
  } else if (stage.kind === 'running') {
    footer = <Button variant="secondary" onClick={() => runRef.current?.cancel()}>{el.common.cancel}</Button>;
  } else {
    const next = (stage.prepared.request.seed ?? 1) + 1;
    footer = (
      <>
        <Button variant="secondary" onClick={() => setStage({ kind: 'config', error: null })}>Ρυθμίσεις</Button>
        <Button
          variant="secondary"
          onClick={() => {
            setSeed(next);
            void generate(next);
          }}
        >
          <Shuffle className="h-4 w-4" aria-hidden /> Άλλη παραλλαγή
        </Button>
        <Button disabled={applying || stage.diff.changed.length === 0} onClick={() => void apply()}>
          Εφαρμογή αλλαγών
        </Button>
      </>
    );
  }

  return (
    <Modal open onClose={onClose} title="Αναδημιουργία προγράμματος" size="xl" footer={footer}>
      {stage.kind === 'config' && (
        <div className="space-y-4">
          <p className="text-slate-500 dark:text-slate-400">
            Οι ελεύθερες αναθέσεις του εύρους δημιουργούνται ξανά, δίκαια σε σχέση με όλη την περίοδο {formatDateEl(range.from, 'dd/MM')}–{formatDateEl(range.to, 'dd/MM/yyyy')}. Οι κλειδωμένες μένουν ως έχουν. Θα δείτε τις αλλαγές πριν εφαρμοστούν.
          </p>
          <div role="radiogroup" aria-label="Εύρος αναδημιουργίας" className="flex flex-wrap gap-2">
            {scopes.map((s) => (
              <button key={s.value} type="button" role="radio" aria-checked={scope === s.value} onClick={() => setScope(s.value)} className={cn('rounded-lg border px-3 py-1.5 text-sm font-medium', scope === s.value ? 'border-brand-600 bg-brand-50 text-brand-800 dark:bg-brand-950/50 dark:text-brand-200' : 'border-slate-300 dark:border-slate-700')}>
                {s.label}
              </button>
            ))}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            {scope === 'day' && <SelectField label="Ημέρα" value={date} onChange={setDate} options={dates.map((d) => ({ value: d, label: formatDateEl(d, 'EEEE dd/MM/yyyy') }))} />}
            {scope === 'duty' && (schedulable.length ? <SelectField label="Υπηρεσία" value={dutyId} onChange={setDutyId} options={schedulable.map((d) => ({ value: d.id, label: d.name }))} /> : <p className="text-slate-500">Δεν υπάρχουν ενεργές υπηρεσίες.</p>)}
            <NumberField label="Παραλλαγή" value={seed} onChange={setSeed} nullable error={seedError ?? undefined} hint="Άλλος αριθμός δίνει εναλλακτικό, εξίσου έγκυρο αποτέλεσμα." />
          </div>
          {stage.error && <p className="rounded-lg bg-red-50 p-3 text-red-800 dark:bg-red-950/40 dark:text-red-200" role="alert">{stage.error}</p>}
        </div>
      )}

      {stage.kind === 'running' && (
        <div className="py-6 text-center">
          <Loader2 className="mx-auto mb-3 h-8 w-8 animate-spin text-brand-600" aria-hidden />
          <p className="font-medium">Υπολογισμός…</p>
          <div className="mx-auto mt-3 h-2 max-w-sm overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={stage.percent} aria-label="Πρόοδος αναδημιουργίας">
            <div className="h-full bg-brand-600 transition-all" style={{ width: `${stage.percent}%` }} />
          </div>
        </div>
      )}

      {stage.kind === 'preview' && <Preview prepared={stage.prepared} result={stage.result} diff={stage.diff} />}
    </Modal>
  );
}

function Compare({ label, before, after, better }: { label: string; before: string; after: string; better: boolean | null }) {
  return (
    <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
      <div className="text-xs text-slate-500">{label}</div>
      <div className="mt-0.5 font-semibold tabular-nums">
        {before} → <span className={cn(better === true && 'text-brand-700 dark:text-brand-300', better === false && 'text-red-700 dark:text-red-300')}>{after}</span>
      </div>
    </div>
  );
}

function Preview({ prepared, result, diff }: { prepared: RegenPrepared; result: EngineResult; diff: RegenDiff }) {
  const b = prepared.before;
  const names = (list: { name: string }[]) => (list.length ? list.map((x) => x.name).join(', ') : '—');
  return (
    <div className="space-y-4">
      <p>
        Εύρος: <strong>{prepared.scopeLabel}</strong>
      </p>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Compare label="Δικαιοσύνη" before={b.fairnessScore != null ? `${b.fairnessScore}` : '—'} after={result.fairnessScore != null ? `${result.fairnessScore}` : '—'} better={b.fairnessScore == null || result.fairnessScore == null || result.fairnessScore === b.fairnessScore ? null : result.fairnessScore > b.fairnessScore} />
        <Compare label="Κάλυψη θέσεων" before={`${b.coverage.filled}/${b.coverage.required}`} after={`${result.coverage.filled}/${result.coverage.required}`} better={result.coverage.filled === b.coverage.filled ? null : result.coverage.filled > b.coverage.filled} />
        <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
          <div className="text-xs text-slate-500">Θέσεις που αλλάζουν</div>
          <div className="mt-0.5 font-semibold tabular-nums">{diff.changed.length}</div>
        </div>
        <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
          <div className="text-xs text-slate-500">Μένουν ίδιες</div>
          <div className="mt-0.5 font-semibold tabular-nums">{diff.kept.length + prepared.lockedKept}</div>
          {prepared.lockedKept > 0 && <div className="text-xs text-slate-500 dark:text-slate-400">{prepared.lockedKept} κλειδωμένες</div>}
        </div>
      </div>

      {diff.changed.length === 0 ? (
        <p className="rounded-lg bg-slate-50 p-3 dark:bg-slate-800/50">Καμία αλλαγή: το τρέχον πρόγραμμα είναι ήδη το καλύτερο για αυτό το εύρος. Δοκιμάστε άλλη παραλλαγή ή μεγαλύτερο εύρος.</p>
      ) : (
        <div className="max-h-72 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-800">
          <table className="w-full text-sm">
            <caption className="sr-only">Αλλαγές ανά θέση</caption>
            <thead className="sticky top-0 bg-slate-50 text-xs text-slate-500 dark:bg-slate-800">
              <tr>
                <th scope="col" className="px-3 py-2 text-left font-semibold">Ημέρα</th>
                <th scope="col" className="px-3 py-2 text-left font-semibold">Υπηρεσία</th>
                <th scope="col" className="px-3 py-2 text-left font-semibold">Πριν</th>
                <th scope="col" className="px-3 py-2 text-left font-semibold">Μετά</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {diff.changed.map((c) => (
                <tr key={c.key}>
                  <td className="whitespace-nowrap px-3 py-1.5">{formatDateEl(c.date, 'EEE dd/MM')}</td>
                  <td className="px-3 py-1.5">{c.dutyName}</td>
                  <td className="px-3 py-1.5 text-red-700 line-through decoration-red-400 dark:text-red-300">{names(c.before)}</td>
                  <td className="px-3 py-1.5 font-medium text-brand-700 dark:text-brand-300">{names(c.after)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {result.warnings.length > 0 && (
        <ul className="list-disc space-y-1 pl-5 text-amber-800 dark:text-amber-200">
          {result.warnings.map((w) => <li key={w}>{w}</li>)}
        </ul>
      )}
      {result.unfilled.length > 0 && (
        <div>
          <p className="mb-1 font-semibold text-red-800 dark:text-red-200">Θέσεις που μένουν ακάλυπτες ({result.unfilled.length})</p>
          <ul className="max-h-40 space-y-1 overflow-y-auto text-red-800 dark:text-red-200">
            {result.unfilled.map((u) => <li key={u.slotKey}>{u.message}</li>)}
          </ul>
        </div>
      )}
    </div>
  );
}
