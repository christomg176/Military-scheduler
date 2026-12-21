import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { DEFAULT_APP_SETTINGS } from '../../db/seed';
import { db } from '../../db/schema';
import { getSetting, setSetting } from '../../db/settings';
import { el } from '../../i18n/el';
import { formatDateEl } from '../../lib/dates';
import { applyExitProposal, EXIT_LABEL, suggestExits } from '../../services/exits';
import { toast } from '../../state/toast';
import { Button } from '../../ui/components/Button';
import { NumberField, Toggle } from '../../ui/components/form';
import { Modal } from '../../ui/components/Modal';
import type { ExitStatus } from '../../validation/schemas';

const statusText = (s: ExitStatus | null) => (s ? EXIT_LABEL[s] : '—');

/** Proposes Εξοδούχοι / Αδειούχοι for a day or week and saves them on confirmation. */
export function SuggestExitsDialog({ from, to, onClose }: { from: string; to: string; onClose: () => void }) {
  const saved = useLiveQuery(() => getSetting<number>('staysPerDay', DEFAULT_APP_SETTINGS.staysPerDay), []);
  const [stays, setStays] = useState<number | null>(null);
  const [keepExisting, setKeepExisting] = useState(true);
  const [busy, setBusy] = useState(false);
  const required = stays ?? saved ?? 0;
  const proposal = useLiveQuery(() => (saved === undefined ? undefined : suggestExits(db, { from, to, staysPerDay: required, keepExisting })), [from, to, required, keepExisting, saved]);
  const changes = proposal?.days.flatMap((d) => d.rows.filter((r) => r.status !== null && r.status !== r.current).map((r) => ({ ...r, date: d.date }))) ?? [];

  const apply = async () => {
    if (!proposal) return;
    setBusy(true);
    try {
      if (required !== saved) await setSetting('staysPerDay', required);
      const n = await applyExitProposal(db, proposal);
      toast.success(n ? `Αποθηκεύτηκαν ${n} αλλαγές.` : 'Δεν χρειάστηκαν αλλαγές.');
      onClose();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="xl"
      title={`Πρόταση εξοδούχων / αδειούχων · ${from === to ? formatDateEl(from, 'EEE dd/MM') : `${formatDateEl(from, 'dd/MM')}–${formatDateEl(to, 'dd/MM')}`}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>{el.common.cancel}</Button>
          <Button onClick={apply} disabled={!proposal || busy || changes.length === 0}>Εφαρμογή ({changes.length})</Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <NumberField label="Αδειούχοι ανά ημέρα" min={0} value={required} onChange={(v) => setStays(Math.max(0, Math.floor(v ?? 0)))} hint="Όσοι έχουν υπηρεσία την ημέρα δεν προτείνονται ως αδειούχοι. Οι υπόλοιποι διαθέσιμοι προτείνονται ως εξοδούχοι." />
          <Toggle label="Διατήρηση υπαρχουσών επιλογών" checked={keepExisting} onChange={setKeepExisting} hint="Συμπληρώνονται μόνο όσοι δεν έχουν ήδη χαρακτηρισμό." />
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Η πρόταση είναι δίκαιη: αδειούχοι γίνονται πρώτα όσοι ήταν λιγότερες φορές αδειούχοι πρόσφατα (με βάση το διάστημα ιστορικού των ρυθμίσεων). Όσοι είναι σε άδεια ή απουσία δεν χαρακτηρίζονται.
        </p>
        {!proposal ? (
          <p className="text-sm text-slate-500">{el.common.loading}</p>
        ) : (
          <>
            <div className="flex flex-wrap gap-2">
              {proposal.days.map((d) => (
                <div key={d.date} className={`rounded-lg border px-3 py-1.5 text-xs ${d.shortfall ? 'border-red-300 bg-red-50 dark:border-red-900 dark:bg-red-950/30' : 'border-slate-200 dark:border-slate-800'}`}>
                  <div className="font-semibold capitalize">{formatDateEl(d.date, 'EEE dd/MM')}</div>
                  <div>Αδειούχοι {d.stays}/{d.required} · Εξοδούχοι {d.exits}</div>
                  {d.shortfall > 0 && <div className="text-red-700 dark:text-red-300">Λείπουν {d.shortfall}</div>}
                </div>
              ))}
            </div>
            {changes.length === 0 ? (
              <p className="text-sm text-brand-700 dark:text-brand-300">Οι αποθηκευμένες επιλογές συμφωνούν ήδη με την πρόταση.</p>
            ) : (
              <div className="max-h-80 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-800">
                <table className="w-full text-sm">
                  <caption className="sr-only">Προτεινόμενες αλλαγές</caption>
                  <thead className="sticky top-0 bg-slate-50 text-left text-xs text-slate-500 dark:bg-slate-800">
                    <tr>
                      <th className="px-3 py-2 font-semibold">Ημέρα</th>
                      <th className="px-3 py-2 font-semibold">Στρατιώτης</th>
                      <th className="px-3 py-2 font-semibold">Τώρα</th>
                      <th className="px-3 py-2 font-semibold">Πρόταση</th>
                      <th className="px-3 py-2 font-semibold">Αιτία</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {changes.map((r) => (
                      <tr key={`${r.date}|${r.soldierId}`}>
                        <td className="px-3 py-1.5 capitalize">{formatDateEl(r.date, 'EEE dd/MM')}</td>
                        <td className="px-3 py-1.5 font-medium">{r.name}</td>
                        <td className="px-3 py-1.5 text-slate-500">{statusText(r.current)}</td>
                        <td className="px-3 py-1.5 font-medium">{statusText(r.status)}</td>
                        <td className="px-3 py-1.5 text-xs text-slate-500">{r.reason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
