import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Link } from 'react-router-dom';
import { AlertTriangle } from 'lucide-react';
import { blockedAssignments, createAvailability, updateAvailability } from '../../db/repositories/availability';
import { db } from '../../db/schema';
import { el } from '../../i18n/el';
import { AVAILABILITY_HELP, AVAILABILITY_TYPES } from '../../lib/availability';
import { daysBetween, formatDateEl, isIsoDate } from '../../lib/dates';
import { ValidationError } from '../../lib/errors';
import { toast } from '../../state/toast';
import { Button } from '../../ui/components/Button';
import { SelectField, TextField } from '../../ui/components/form';
import { Modal } from '../../ui/components/Modal';
import type { Availability, AvailabilityType, Soldier } from '../../validation/schemas';

export interface AvailabilityDraft {
  soldierId?: string;
  startDate?: string;
  endDate?: string;
}

/** Add or edit one leave/absence/restriction record. */
export function AvailabilityForm({ record, draft, soldiers, onClose }: { record: Availability | null; draft?: AvailabilityDraft; soldiers: Soldier[]; onClose: () => void }) {
  const [soldierId, setSoldierId] = useState(record?.soldierId ?? draft?.soldierId ?? '');
  const [type, setType] = useState<AvailabilityType>(record?.type ?? 'leave');
  const [startDate, setStartDate] = useState(record?.startDate ?? draft?.startDate ?? '');
  const [endDate, setEndDate] = useState(record?.endDate ?? draft?.endDate ?? draft?.startDate ?? '');
  const [reason, setReason] = useState(record?.reason ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const options = [
    { value: '', label: '— Επιλέξτε στρατιώτη —' },
    ...soldiers
      .filter((s) => (!s.deletedAt && s.status === 'active') || s.id === soldierId)
      .sort((a, b) => a.fullName.localeCompare(b.fullName, 'el'))
      .map((s) => ({ value: s.id, label: s.rank ? `${s.fullName} (${s.rank})` : s.fullName })),
  ];
  const valid = !!soldierId && isIsoDate(startDate) && isIsoDate(endDate) && endDate >= startDate;
  const blocked = useLiveQuery(() => (valid ? blockedAssignments(db, { soldierId, startDate, endDate, type }) : []), [valid, soldierId, startDate, endDate, type]);

  const save = async () => {
    setBusy(true);
    try {
      const input = { soldierId, type, startDate, endDate, reason };
      if (record) await updateAvailability(record.id, input);
      else await createAvailability(input);
      toast.success(blocked?.length ? `Αποθηκεύτηκε. ${blocked.length} υπηρεσίες του χρειάζονται αντικατάσταση.` : 'Αποθηκεύτηκε.');
      onClose();
    } catch (e) {
      if (e instanceof ValidationError) setErrors(e.fieldErrors);
      else toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={record ? 'Επεξεργασία διαθεσιμότητας' : 'Νέα άδεια / απουσία'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>{el.common.cancel}</Button>
          <Button onClick={save} disabled={busy}>{el.common.save}</Button>
        </>
      }
    >
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <SelectField label="Στρατιώτης *" value={soldierId} onChange={setSoldierId} options={options} error={errors.soldierId} />
        <div>
          <SelectField label="Τύπος" value={type} onChange={setType} options={AVAILABILITY_TYPES.map((t) => ({ value: t, label: el.availability[t] }))} />
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{AVAILABILITY_HELP[type]}</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField label="Από" type="date" required value={startDate} onChange={(v) => { setStartDate(v); if (!endDate || endDate < v) setEndDate(v); }} error={errors.startDate} />
          <TextField label="Έως (και)" type="date" required value={endDate} onChange={setEndDate} error={errors.endDate ?? (isIsoDate(startDate) && isIsoDate(endDate) && endDate < startDate ? 'Η λήξη πρέπει να είναι ίδια ή μετά την έναρξη.' : undefined)} />
        </div>
        {valid && <p className="text-xs text-slate-500">{daysBetween(startDate, endDate)} {daysBetween(startDate, endDate) === 1 ? 'ημέρα' : 'ημέρες'}</p>}
        <TextField label="Αιτιολογία" value={reason} onChange={setReason} placeholder="π.χ. κανονική άδεια, ιατρική βεβαίωση" />
        {errors._ && <p className="text-sm text-red-600" role="alert">{errors._}</p>}
        {!!blocked?.length && (
          <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200" role="status">
            <p className="mb-1 flex items-center gap-2 font-semibold">
              <AlertTriangle className="h-4 w-4" aria-hidden /> Ο στρατιώτης έχει ήδη {blocked.length} {blocked.length === 1 ? 'υπηρεσία' : 'υπηρεσίες'} σε αυτές τις ημέρες
            </p>
            <ul className="list-disc pl-5">
              {blocked.slice(0, 6).map((a) => <li key={a.id}>{formatDateEl(a.date, 'EEE dd/MM')} · {a.dutyNameSnapshot}</li>)}
              {blocked.length > 6 && <li>και {blocked.length - 6} ακόμα</li>}
            </ul>
            <p className="mt-1">
              Μετά την αποθήκευση θα εμφανιστούν ως συγκρούσεις. Ορίστε αντικαταστάτες από τις <Link to="/replacements" className="font-medium underline">Αντικαταστάσεις</Link>.
            </p>
          </div>
        )}
        <button type="submit" className="hidden" />
      </form>
    </Modal>
  );
}
