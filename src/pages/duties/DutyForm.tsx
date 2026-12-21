import { useId, useMemo, useState } from 'react';
import { Moon } from 'lucide-react';
import { createDuty, emptyDutyInput, toDutyInput, updateDuty } from '../../db/repositories/duties';
import { dutyDurationMinutes, overlapsNight } from '../../engine/slots';
import { useAllDuties, useAllSoldiers, useQualifications } from '../../hooks/useData';
import { el } from '../../i18n/el';
import { ValidationError } from '../../lib/errors';
import { cn } from '../../lib/cn';
import { DUTY_COLORS, formatDuration } from '../../lib/dutyFormat';
import { toast } from '../../state/toast';
import { Button } from '../../ui/components/Button';
import { Field, FormSection, LevelPicker, NumberField, SelectField, TextArea, TextField, Toggle } from '../../ui/components/form';
import { Modal } from '../../ui/components/Modal';
import { MultiSelect } from '../../ui/components/MultiSelect';
import { WeekdayPicker } from '../../ui/components/WeekdayPicker';
import type { Duty, DutyInput } from '../../validation/schemas';

type RecurrenceKind = DutyInput['recurrence']['kind'];

export function DutyForm({ duty, initial, onClose }: { duty: Duty | null; initial?: Partial<DutyInput>; onClose: () => void }) {
  const [draft, setDraft] = useState<DutyInput>(() => (duty ? toDutyInput(duty) : { ...emptyDutyInput(), isNight: overlapsNight('08:00', '16:00'), ...initial }));
  const [nightTouched, setNightTouched] = useState(!!duty);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const catListId = useId();

  const soldiers = useAllSoldiers();
  const duties = useAllDuties();
  const qualifications = useQualifications();

  const soldierOptions = useMemo(
    () => (soldiers ?? []).filter((s) => !s.deletedAt).map((s) => ({ value: s.id, label: s.fullName, hint: [s.rank, s.department].filter(Boolean).join(' · ') || undefined })),
    [soldiers],
  );
  const qualOptions = useMemo(() => (qualifications ?? []).map((q) => ({ value: q.id, label: q.name })), [qualifications]);
  const categories = useMemo(() => [...new Set((duties ?? []).filter((d) => !d.deletedAt).map((d) => d.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'el')), [duties]);

  const set = <K extends keyof DutyInput>(key: K, value: DutyInput[K]) => setDraft((d) => ({ ...d, [key]: value }));

  const setTime = (key: 'startTime' | 'endTime', value: string) =>
    setDraft((d) => {
      const next = { ...d, [key]: value };
      const valid = /^\d{2}:\d{2}$/.test(next.startTime) && /^\d{2}:\d{2}$/.test(next.endTime);
      if (!nightTouched && valid) next.isNight = overlapsNight(next.startTime, next.endTime);
      return next;
    });

  const setRecurrenceKind = (kind: RecurrenceKind) => {
    if (kind === 'daily') set('recurrence', { kind });
    if (kind === 'weekdays') set('recurrence', { kind, days: [1, 2, 3, 4, 5] });
    if (kind === 'once') set('recurrence', { kind, date: new Date().toISOString().slice(0, 10) });
  };

  const timesValid = /^\d{2}:\d{2}$/.test(draft.startTime) && /^\d{2}:\d{2}$/.test(draft.endTime);
  const duration = timesValid ? dutyDurationMinutes(draft.startTime, draft.endTime) : null;
  const crossesMidnight = timesValid && draft.endTime <= draft.startTime;
  const nightSuggestion = timesValid ? overlapsNight(draft.startTime, draft.endTime) : false;

  const save = async () => {
    setSaving(true);
    try {
      const saved = duty ? await updateDuty(duty.id, draft) : await createDuty(draft);
      toast.success(duty ? 'Οι αλλαγές αποθηκεύτηκαν.' : `Δημιουργήθηκε: ${saved.name}`);
      onClose();
    } catch (e) {
      if (e instanceof ValidationError) {
        setErrors(e.fieldErrors);
        toast.error(`Ελέγξτε τη φόρμα: ${e.message}`);
      } else toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const title = duty ? `Επεξεργασία: ${duty.name}` : draft.isTemplate ? 'Νέο πρότυπο υπηρεσίας' : 'Νέα υπηρεσία';

  return (
    <Modal
      open
      onClose={onClose}
      size="xl"
      title={title}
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
        <FormSection title="Βασικά στοιχεία">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <TextField label="Όνομα υπηρεσίας" required value={draft.name} onChange={(v) => set('name', v)} error={errors.name} autoFocus placeholder="π.χ. Πύλη Βράδυ" />
            <TextField label="Κατηγορία" value={draft.category} onChange={(v) => set('category', v)} list={catListId} hint="Ομαδοποιεί παραλλαγές (π.χ. «Πύλη Πρωί» και «Πύλη Βράδυ» → «Πύλη») για εναλλαγή και στατιστικά." />
          </div>
          <datalist id={catListId}>{categories.map((c) => <option key={c} value={c} />)}</datalist>
          <TextArea label="Περιγραφή" value={draft.description} onChange={(v) => set('description', v)} rows={2} />
          <Field label="Χρώμα">
            <div className="flex flex-wrap items-center gap-2">
              {DUTY_COLORS.map((c) => (
                <button key={c} type="button" onClick={() => set('color', c)} aria-label={`Χρώμα ${c}`} aria-pressed={draft.color === c} className={cn('h-7 w-7 rounded-full ring-offset-2 dark:ring-offset-slate-900', draft.color === c && 'ring-2 ring-slate-900 dark:ring-white')} style={{ background: c }} />
              ))}
              <input type="color" value={draft.color} onChange={(e) => set('color', e.target.value)} className="h-8 w-10 cursor-pointer rounded border border-slate-300 dark:border-slate-700" aria-label="Προσαρμοσμένο χρώμα" />
            </div>
          </Field>
          {!draft.isTemplate && <Toggle label="Ενεργή" hint="Μόνο οι ενεργές υπηρεσίες μπαίνουν στο πρόγραμμα." checked={draft.isActive} onChange={(v) => set('isActive', v)} />}
        </FormSection>

        <FormSection title="Ωράριο & επανάληψη">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <TextField type="time" label="Ώρα έναρξης" value={draft.startTime} onChange={(v) => setTime('startTime', v)} error={errors.startTime} />
            <TextField type="time" label="Ώρα λήξης" value={draft.endTime} onChange={(v) => setTime('endTime', v)} error={errors.endTime} hint={crossesMidnight ? 'Λήγει την επόμενη ημέρα.' : undefined} />
            <Field label="Διάρκεια">
              <div className="input bg-slate-50 dark:bg-slate-900">{duration !== null ? formatDuration(duration) : '—'}</div>
            </Field>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <NumberField label="Απαιτούμενο προσωπικό" min={1} value={draft.requiredPersonnel} onChange={(v) => set('requiredPersonnel', v ?? 1)} error={errors.requiredPersonnel} />
            <SelectField<RecurrenceKind>
              label="Επανάληψη"
              value={draft.recurrence.kind}
              onChange={setRecurrenceKind}
              options={[
                { value: 'daily', label: 'Κάθε ημέρα' },
                { value: 'weekdays', label: 'Συγκεκριμένες ημέρες εβδομάδας' },
                { value: 'once', label: 'Μία συγκεκριμένη ημερομηνία' },
              ]}
            />
            {draft.recurrence.kind === 'once' && (
              <TextField type="date" label="Ημερομηνία υπηρεσίας" value={draft.recurrence.date} onChange={(v) => set('recurrence', { kind: 'once', date: v })} error={errors['recurrence.date']} />
            )}
          </div>
          {draft.recurrence.kind === 'weekdays' && (
            <Field label="Ημέρες" error={errors['recurrence.days']}>
              <WeekdayPicker label="Ημέρες" value={draft.recurrence.days} onChange={(days) => set('recurrence', { kind: 'weekdays', days })} />
            </Field>
          )}
        </FormSection>

        <FormSection title="Χαρακτηριστικά">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <LevelPicker label="Δυσκολία" value={draft.difficulty} onChange={(v) => set('difficulty', v)} labels={[...el.difficulty]} />
            <LevelPicker label="Σημασία" value={draft.importance} onChange={(v) => set('importance', v)} labels={[...el.importance]} />
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <Toggle
                label="Νυχτερινή υπηρεσία"
                checked={draft.isNight}
                onChange={(v) => {
                  setNightTouched(true);
                  set('isNight', v);
                }}
                hint="Μετράει στην ισοκατανομή νυχτερινών."
              />
              {nightTouched && nightSuggestion !== draft.isNight && (
                <p className="mt-1 flex items-center gap-1 text-xs text-amber-700 dark:text-amber-400">
                  <Moon className="h-3 w-3" aria-hidden />
                  {nightSuggestion ? 'Το ωράριο περιλαμβάνει ώρες 22:00–06:00.' : 'Το ωράριο δεν περιλαμβάνει νυχτερινές ώρες.'}
                </p>
              )}
            </div>
            <Toggle label="Υπηρεσία Σαββατοκύριακου" checked={draft.isWeekend} onChange={(v) => set('isWeekend', v)} hint="Μετράει ως Σ/Κ ακόμη και καθημερινή (Σάββατο & Κυριακή μετράνε πάντα)." />
          </div>
        </FormSection>

        <FormSection title="Ανάπαυση">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <NumberField label="Ελάχιστη ανάπαυση πριν (ώρες)" min={0} step={0.5} value={draft.minRestBeforeHours} onChange={(v) => set('minRestBeforeHours', v ?? 0)} hint="Ελεύθερες ώρες που χρειάζεται ο στρατιώτης πριν από αυτή την υπηρεσία." />
            <NumberField label="Ελάχιστη ανάπαυση μετά (ώρες)" min={0} step={0.5} value={draft.minRestAfterHours} onChange={(v) => set('minRestAfterHours', v ?? 0)} hint="Ελεύθερες ώρες μετά τη λήξη πριν από επόμενη υπηρεσία." />
          </div>
        </FormSection>

        <FormSection title="Επιλεξιμότητα">
          <MultiSelect label="Επιτρεπτοί στρατιώτες" hint="Αν δεν επιλέξετε κανέναν, όλοι είναι επιλέξιμοι." options={soldierOptions} value={draft.eligibleSoldierIds} onChange={(v) => set('eligibleSoldierIds', v)} emptyText="Δεν υπάρχουν στρατιώτες ακόμα." />
          <MultiSelect label="Αποκλεισμένοι στρατιώτες" options={soldierOptions} value={draft.excludedSoldierIds} onChange={(v) => set('excludedSoldierIds', v)} error={errors.excludedSoldierIds} emptyText="Δεν υπάρχουν στρατιώτες ακόμα." />
          <MultiSelect label="Απαιτούμενα προσόντα" hint="Ο στρατιώτης πρέπει να έχει όλα τα επιλεγμένα προσόντα." options={qualOptions} value={draft.requiredQualificationIds} onChange={(v) => set('requiredQualificationIds', v)} emptyText="Δεν έχουν οριστεί προσόντα." />
        </FormSection>

        <FormSection title="Εναλλαγή">
          <div className="grid grid-cols-1 items-start gap-4 sm:grid-cols-2">
            <NumberField label="Αποφυγή επανάληψης κατηγορίας (ημέρες)" min={0} value={draft.rotation.avoidRepeatDays} onChange={(v) => set('rotation', { ...draft.rotation, avoidRepeatDays: v ?? 0 })} hint="Να μην πάρει ο ίδιος υπηρεσία της ίδιας κατηγορίας μέσα σε τόσες ημέρες." />
            <Toggle label="Υποχρεωτική εναλλαγή" checked={draft.rotation.mandatory} onChange={(v) => set('rotation', { ...draft.rotation, mandatory: v })} hint="Ενεργό: αυστηρός κανόνας. Ανενεργό: απλή προτίμηση." />
          </div>
        </FormSection>

        <FormSection title="Σημειώσεις">
          <TextArea label="Σημειώσεις" value={draft.notes} onChange={(v) => set('notes', v)} rows={2} />
        </FormSection>
        <button type="submit" className="hidden" />
      </form>
    </Modal>
  );
}
