import { useState } from 'react';
import { Lock, Unlock } from 'lucide-react';
import { db } from '../../../db/schema';
import { el } from '../../../i18n/el';
import { cn } from '../../../lib/cn';
import { dateRange, formatDateEl } from '../../../lib/dates';
import { setLocked } from '../../../services/editing';
import { Button } from '../../../ui/components/Button';
import { SelectField } from '../../../ui/components/form';
import { Modal } from '../../../ui/components/Modal';
import type { Assignment, Duty } from '../../../validation/schemas';
import { useEditRunner } from './useEditRunner';

type Scope = 'day' | 'duty' | 'all';
const SCOPES: { value: Scope; label: string }[] = [
  { value: 'day', label: 'Μία ημέρα' },
  { value: 'duty', label: 'Μία υπηρεσία' },
  { value: 'all', label: 'Όλη η περίοδος' },
];

/** Locks or unlocks every assignment of a day, a duty or the whole visible period. */
export function LockDialog({ range, assignments, duties, readOnlyDates, onClose }: { range: { from: string; to: string }; assignments: Assignment[]; duties: Duty[]; readOnlyDates: ReadonlySet<string>; onClose: () => void }) {
  const dates = dateRange(range.from, range.to);
  const dutyIds = [...new Set(assignments.map((a) => a.dutyId))];
  const dutyName = (id: string) => duties.find((d) => d.id === id)?.name ?? assignments.find((a) => a.dutyId === id)?.dutyNameSnapshot ?? '—';
  const [scope, setScope] = useState<Scope>('day');
  const [date, setDate] = useState(dates[0]);
  const [dutyId, setDutyId] = useState(dutyIds[0] ?? '');
  const runner = useEditRunner(onClose);

  const editable = assignments.filter((a) => !readOnlyDates.has(a.date));
  const matched = editable.filter((a) => (scope === 'day' ? a.date === date : scope === 'duty' ? a.dutyId === dutyId : true));
  const locked = matched.filter((a) => a.isLocked).length;
  const what = scope === 'day' ? formatDateEl(date, 'EEEE dd/MM') : scope === 'duty' ? dutyName(dutyId) : 'όλη η περίοδος';
  const act = (lock: boolean) => runner.run(() => setLocked(db, matched.map((a) => a.id), lock), `${lock ? 'Κλειδώθηκαν' : 'Ξεκλειδώθηκαν'} οι αναθέσεις: ${what}.`);

  return (
    <Modal
      open
      onClose={onClose}
      title="Κλείδωμα αναθέσεων"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>{el.common.cancel}</Button>
          <Button variant="secondary" disabled={runner.busy || locked === 0} onClick={() => void act(false)}>
            <Unlock className="h-4 w-4" aria-hidden /> Ξεκλείδωμα
          </Button>
          <Button disabled={runner.busy || locked === matched.length} onClick={() => void act(true)}>
            <Lock className="h-4 w-4" aria-hidden /> Κλείδωμα
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-slate-500 dark:text-slate-400">Οι κλειδωμένες αναθέσεις δεν αλλάζουν ποτέ από την αυτόματη δημιουργία ή αναδημιουργία, ούτε διαγράφονται κατά λάθος.</p>
        <div role="radiogroup" aria-label="Εύρος" className="flex flex-wrap gap-2">
          {SCOPES.map((s) => (
            <button key={s.value} type="button" role="radio" aria-checked={scope === s.value} onClick={() => setScope(s.value)} className={cn('rounded-lg border px-3 py-1.5 text-sm font-medium', scope === s.value ? 'border-brand-600 bg-brand-50 text-brand-800 dark:bg-brand-950/50 dark:text-brand-200' : 'border-slate-300 dark:border-slate-700')}>
              {s.label}
            </button>
          ))}
        </div>
        {scope === 'day' && <SelectField label="Ημέρα" value={date} onChange={setDate} options={dates.map((d) => ({ value: d, label: formatDateEl(d, 'EEEE dd/MM/yyyy') }))} />}
        {scope === 'duty' && (dutyIds.length ? <SelectField label="Υπηρεσία" value={dutyId} onChange={setDutyId} options={dutyIds.map((id) => ({ value: id, label: dutyName(id) }))} /> : <p className="text-slate-500">Δεν υπάρχουν αναθέσεις στην περίοδο.</p>)}
        <p className="font-medium" aria-live="polite">
          {matched.length} {matched.length === 1 ? 'ανάθεση' : 'αναθέσεις'} · {locked} κλειδωμένες
        </p>
        {readOnlyDates.size > 0 && <p className="text-xs text-slate-500">Οι οριστικοποιημένες ημέρες δεν περιλαμβάνονται.</p>}
      </div>
    </Modal>
  );
}
