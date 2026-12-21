import { useId, useMemo, useState } from 'react';
import { RANK_SUGGESTIONS, createSoldier, emptySoldierInput, toSoldierInput, updateSoldier } from '../../db/repositories/soldiers';
import { useAllDuties, useAllSoldiers, useQualifications } from '../../hooks/useData';
import { el } from '../../i18n/el';
import { ValidationError } from '../../lib/errors';
import { toast } from '../../state/toast';
import { Button } from '../../ui/components/Button';
import { FormSection, NumberField, SelectField, TextArea, TextField, Toggle, Field } from '../../ui/components/form';
import { Modal } from '../../ui/components/Modal';
import { MultiSelect } from '../../ui/components/MultiSelect';
import { WeekdayPicker } from '../../ui/components/WeekdayPicker';
import type { Soldier, SoldierInput } from '../../validation/schemas';

export function SoldierForm({ soldier, onClose, onSaved }: { soldier: Soldier | null; onClose: () => void; onSaved?: (s: Soldier) => void }) {
  const [draft, setDraft] = useState<SoldierInput>(() => (soldier ? toSoldierInput(soldier) : emptySoldierInput()));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const rankListId = useId();
  const deptListId = useId();

  const duties = useAllDuties();
  const soldiers = useAllSoldiers();
  const qualifications = useQualifications();

  const dutyOptions = useMemo(
    () => (duties ?? []).filter((d) => !d.deletedAt && !d.isTemplate).map((d) => ({ value: d.id, label: d.name, hint: d.isActive ? undefined : '(ανενεργή)' })),
    [duties],
  );
  const qualOptions = useMemo(() => (qualifications ?? []).map((q) => ({ value: q.id, label: q.name })), [qualifications]);
  const departments = useMemo(() => [...new Set((soldiers ?? []).map((s) => s.department).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'el')), [soldiers]);

  const set = <K extends keyof SoldierInput>(key: K, value: SoldierInput[K]) => setDraft((d) => ({ ...d, [key]: value }));
  const setR = <K extends keyof SoldierInput['restrictions']>(key: K, value: SoldierInput['restrictions'][K]) =>
    setDraft((d) => ({ ...d, restrictions: { ...d.restrictions, [key]: value } }));

  const save = async () => {
    setSaving(true);
    try {
      const saved = soldier ? await updateSoldier(soldier.id, draft) : await createSoldier(draft);
      toast.success(soldier ? 'Οι αλλαγές αποθηκεύτηκαν.' : `Προστέθηκε: ${saved.fullName}`);
      onSaved?.(saved);
      onClose();
    } catch (e) {
      if (e instanceof ValidationError) setErrors(e.fieldErrors);
      else toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={soldier ? `Επεξεργασία: ${soldier.fullName}` : 'Νέος στρατιώτης'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>{el.common.cancel}</Button>
          <Button onClick={save} disabled={saving}>{el.common.save}</Button>
        </>
      }
    >
      <form
        className="space-y-6"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <FormSection title="Στοιχεία">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <TextField label="Ονοματεπώνυμο" required value={draft.fullName} onChange={(v) => set('fullName', v)} error={errors.fullName} className="sm:col-span-2" autoFocus />
            <TextField label="Βαθμός" value={draft.rank} onChange={(v) => set('rank', v)} list={rankListId} />
            <TextField label="Αριθμός μητρώου (προαιρετικό)" value={draft.militaryId} onChange={(v) => set('militaryId', v)} />
            <TextField label="Ειδικότητα" value={draft.specialty} onChange={(v) => set('specialty', v)} />
            <TextField label="Διμοιρία / Τμήμα" value={draft.department} onChange={(v) => set('department', v)} list={deptListId} />
            <SelectField
              label="Κατάσταση"
              value={draft.status}
              onChange={(v) => set('status', v)}
              options={[
                { value: 'active', label: el.status.active },
                { value: 'inactive', label: `${el.status.inactive} (εκτός προγραμματισμού)` },
              ]}
            />
          </div>
          <datalist id={rankListId}>{RANK_SUGGESTIONS.map((r) => <option key={r} value={r} />)}</datalist>
          <datalist id={deptListId}>{departments.map((d) => <option key={d} value={d} />)}</datalist>
          <TextArea label="Σημειώσεις" value={draft.notes} onChange={(v) => set('notes', v)} rows={2} />
        </FormSection>

        <FormSection title="Υπηρεσίες & προσόντα">
          <MultiSelect label="Επιτρεπτές υπηρεσίες" hint="Αν δεν επιλέξετε καμία, ο στρατιώτης μπορεί να πάρει όλες τις υπηρεσίες." options={dutyOptions} value={draft.eligibleDutyIds} onChange={(v) => set('eligibleDutyIds', v)} />
          <MultiSelect label="Αποκλεισμένες υπηρεσίες" hint="Δεν θα του ανατεθούν ποτέ." options={dutyOptions} value={draft.excludedDutyIds} onChange={(v) => set('excludedDutyIds', v)} error={errors.excludedDutyIds} />
          <MultiSelect label="Προσόντα" options={qualOptions} value={draft.qualificationIds} onChange={(v) => set('qualificationIds', v)} emptyText="Δεν έχουν οριστεί προσόντα. Προσθέστε από τη σελίδα «Προσόντα»." />
        </FormSection>

        <FormSection title="Προσωπικοί περιορισμοί">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Toggle label="Όχι νυχτερινές υπηρεσίες" checked={draft.restrictions.noNight} onChange={(v) => setR('noNight', v)} />
            <Toggle label="Όχι υπηρεσίες Σαββατοκύριακου" checked={draft.restrictions.noWeekend} onChange={(v) => setR('noWeekend', v)} />
          </div>
          <NumberField label="Μέγιστες υπηρεσίες ανά 7 ημέρες" nullable min={1} value={draft.restrictions.maxPerWeek} onChange={(v) => setR('maxPerWeek', v)} placeholder="Χωρίς όριο" error={errors['restrictions.maxPerWeek']} className="sm:w-64" />
          <Field label="Ημέρες χωρίς υπηρεσία">
            <WeekdayPicker label="Ημέρες χωρίς υπηρεσία" value={draft.restrictions.blockedWeekdays} onChange={(v) => setR('blockedWeekdays', v)} />
          </Field>
        </FormSection>
        <button type="submit" className="hidden" />
      </form>
    </Modal>
  );
}
