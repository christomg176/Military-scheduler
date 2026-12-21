import { useMemo, useState } from 'react';
import { Award, Pencil, Plus, Trash2 } from 'lucide-react';
import { createQualification, deleteQualification, updateQualification } from '../db/repositories/qualifications';
import { useAllDuties, useAllSoldiers, useQualifications } from '../hooks/useData';
import { el } from '../i18n/el';
import { ValidationError } from '../lib/errors';
import { toast } from '../state/toast';
import { Button } from '../ui/components/Button';
import { ConfirmDialog } from '../ui/components/ConfirmDialog';
import { EmptyState } from '../ui/components/EmptyState';
import { TextField } from '../ui/components/form';
import { Modal } from '../ui/components/Modal';
import { PageHeader } from '../ui/components/PageHeader';
import type { Qualification } from '../validation/schemas';

function QualificationForm({ qualification, onClose }: { qualification: Qualification | null; onClose: () => void }) {
  const [name, setName] = useState(qualification?.name ?? '');
  const [description, setDescription] = useState(qualification?.description ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = async () => {
    try {
      if (qualification) await updateQualification(qualification.id, { name, description });
      else await createQualification({ name, description });
      toast.success('Αποθηκεύτηκε.');
      onClose();
    } catch (e) {
      if (e instanceof ValidationError) setErrors(e.fieldErrors);
      else toast.error((e as Error).message);
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={qualification ? 'Επεξεργασία προσόντος' : 'Νέο προσόν'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>{el.common.cancel}</Button>
          <Button onClick={save}>{el.common.save}</Button>
        </>
      }
    >
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <TextField label="Όνομα" required value={name} onChange={setName} error={errors.name} autoFocus placeholder="π.χ. Οδηγός, Χειριστής ασυρμάτου" />
        <TextField label="Περιγραφή" value={description} onChange={setDescription} />
        <button type="submit" className="hidden" />
      </form>
    </Modal>
  );
}

export function QualificationsPage() {
  const qualifications = useQualifications();
  const soldiers = useAllSoldiers();
  const duties = useAllDuties();
  const [editing, setEditing] = useState<Qualification | 'new' | null>(null);
  const [toDelete, setToDelete] = useState<Qualification | null>(null);

  const usage = useMemo(() => {
    const m = new Map<string, { soldiers: number; duties: number }>();
    for (const q of qualifications ?? []) m.set(q.id, { soldiers: 0, duties: 0 });
    for (const s of soldiers ?? []) if (!s.deletedAt) for (const id of s.qualificationIds) { const u = m.get(id); if (u) u.soldiers++; }
    for (const d of duties ?? []) if (!d.deletedAt) for (const id of d.requiredQualificationIds) { const u = m.get(id); if (u) u.duties++; }
    return m;
  }, [qualifications, soldiers, duties]);

  return (
    <>
      <PageHeader
        title={el.nav.qualifications}
        subtitle="Δεξιότητες ή πιστοποιήσεις που απαιτούν ορισμένες υπηρεσίες (π.χ. οδηγός, νοσοκόμος)."
        actions={<Button onClick={() => setEditing('new')}><Plus className="h-4 w-4" aria-hidden /> Νέο προσόν</Button>}
      />
      {qualifications && qualifications.length === 0 ? (
        <EmptyState icon={Award} title="Δεν υπάρχουν προσόντα">Τα προσόντα είναι προαιρετικά. Χρησιμοποιήστε τα όταν μια υπηρεσία απαιτεί συγκεκριμένη ικανότητα.</EmptyState>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <table className="w-full min-w-[520px] text-sm">
            <thead className="bg-slate-50 text-left text-xs text-slate-500 dark:bg-slate-800/50">
              <tr>
                <th className="px-4 py-2 font-semibold">Όνομα</th>
                <th className="px-4 py-2 font-semibold">Περιγραφή</th>
                <th className="px-4 py-2 font-semibold">Στρατιώτες</th>
                <th className="px-4 py-2 font-semibold">Υπηρεσίες</th>
                <th className="px-4 py-2 text-right font-semibold">Ενέργειες</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {(qualifications ?? []).map((q) => (
                <tr key={q.id}>
                  <td className="px-4 py-2 font-medium">{q.name}</td>
                  <td className="px-4 py-2 text-slate-500">{q.description}</td>
                  <td className="px-4 py-2 tabular-nums">{usage.get(q.id)?.soldiers ?? 0}</td>
                  <td className="px-4 py-2 tabular-nums">{usage.get(q.id)?.duties ?? 0}</td>
                  <td className="px-4 py-2">
                    <div className="flex justify-end gap-1">
                      <Button size="sm" variant="ghost" onClick={() => setEditing(q)} aria-label={`Επεξεργασία ${q.name}`}><Pencil className="h-4 w-4" /></Button>
                      <Button size="sm" variant="ghost" onClick={() => setToDelete(q)} aria-label={`Διαγραφή ${q.name}`}><Trash2 className="h-4 w-4 text-red-600" /></Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {editing && <QualificationForm qualification={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      <ConfirmDialog
        open={!!toDelete}
        title="Διαγραφή προσόντος"
        confirmLabel={el.common.delete}
        danger
        onCancel={() => setToDelete(null)}
        onConfirm={async () => {
          if (!toDelete) return;
          await deleteQualification(toDelete.id);
          toast.success(`Διαγράφηκε: ${toDelete.name}`);
          setToDelete(null);
        }}
      >
        <p>Το προσόν <strong>{toDelete?.name}</strong> θα διαγραφεί και δεν θα λαμβάνεται υπόψη στον προγραμματισμό.</p>
        {toDelete && (usage.get(toDelete.id)?.duties ?? 0) > 0 && (
          <p className="text-amber-700 dark:text-amber-400">Το απαιτούν {usage.get(toDelete.id)?.duties} υπηρεσίες: αυτή η απαίτηση θα αγνοείται.</p>
        )}
      </ConfirmDialog>
    </>
  );
}
