import { useEffect, useState } from 'react';
import { History, RotateCcw } from 'lucide-react';
import { logActivity } from '../../db/activity';
import { restoreBackup } from '../../db/backup';
import { db } from '../../db/schema';
import { el } from '../../i18n/el';
import { formatDateTimeEl } from '../../lib/dates';
import { toast } from '../../state/toast';
import { clearUndo } from '../../state/undo';
import { Button } from '../../ui/components/Button';
import { Card } from '../../ui/components/Card';
import { ConfirmDialog } from '../../ui/components/ConfirmDialog';
import { listAutoBackups, readAutoBackup, saveAutoBackup, type AutoBackupEntry } from './autoBackup';

/** Settings (Android app): the automatic copies kept on the phone, and restoring one. */
export function AutoBackupCard() {
  const [entries, setEntries] = useState<AutoBackupEntry[] | null>(null);
  const [chosen, setChosen] = useState<AutoBackupEntry | null>(null);
  const [busy, setBusy] = useState(false);

  const reload = () => listAutoBackups().then(setEntries, () => setEntries([]));
  useEffect(() => {
    // Bring today's copy up to date first, so the list shows the latest state.
    void saveAutoBackup()
      .catch(() => undefined)
      .then(reload);
  }, []);

  const restore = async () => {
    if (!chosen) return;
    setBusy(true);
    try {
      const parsed = await readAutoBackup(chosen.file);
      if (!parsed) throw new Error('Το αντίγραφο δεν διαβάζεται');
      await restoreBackup(db, parsed.backup);
      clearUndo();
      await logActivity('restore', `Επαναφορά από αυτόματο αντίγραφο (${formatDateTimeEl(chosen.savedAt)})`);
      toast.success(el.settings.restoreDone);
    } catch (e) {
      toast.error(`Αποτυχία επαναφοράς: ${(e as Error).message}. Τα δεδομένα δεν άλλαξαν.`);
    } finally {
      setBusy(false);
      setChosen(null);
    }
  };

  return (
    <Card
      title={
        <span className="flex items-center gap-2">
          <History className="h-4 w-4" aria-hidden /> Αυτόματα αντίγραφα στη συσκευή
        </span>
      }
    >
      <div className="space-y-3 text-sm">
        <p className="text-slate-600 dark:text-slate-300">
          Η εφαρμογή κρατά μόνη της ένα αντίγραφο ανά ημέρα (τις τελευταίες 7 ημέρες) μέσα στον χώρο της στο τηλέφωνο, για την περίπτωση που το Android καθαρίσει τα δεδομένα της. Δεν προστατεύει από απεγκατάσταση ή αλλαγή τηλεφώνου: γι' αυτό κρατήστε και «Εξαγωγή αντιγράφου».
        </p>
        {entries === null ? (
          <p className="text-slate-500">{el.common.loading}</p>
        ) : entries.length === 0 ? (
          <p className="text-slate-500 dark:text-slate-400">Δεν υπάρχει ακόμη αυτόματο αντίγραφο (δημιουργείται μόλις προστεθούν στρατιώτες).</p>
        ) : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {entries.map((e) => (
              <li key={e.file} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>
                  <strong>{formatDateTimeEl(e.savedAt)}</strong>
                  <span className="block text-xs text-slate-500 dark:text-slate-400">
                    {e.counts.soldiers} στρατιώτες · {e.counts.duties} υπηρεσίες · {e.counts.assignments} αναθέσεις
                  </span>
                </span>
                <Button size="sm" variant="secondary" onClick={() => setChosen(e)} disabled={busy}>
                  <RotateCcw className="h-4 w-4" aria-hidden /> Επαναφορά
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <ConfirmDialog open={!!chosen} title="Επαναφορά από αυτόματο αντίγραφο" confirmLabel="Επαναφορά" danger busy={busy} onConfirm={() => void restore()} onCancel={() => setChosen(null)}>
        {chosen && (
          <>
            <p className="font-medium text-red-700 dark:text-red-400">{el.settings.restoreWarning}</p>
            <p>
              Αντίγραφο της <strong>{formatDateTimeEl(chosen.savedAt)}</strong>: {chosen.counts.soldiers} στρατιώτες, {chosen.counts.duties} υπηρεσίες, {chosen.counts.assignments} αναθέσεις.
            </p>
          </>
        )}
      </ConfirmDialog>
    </Card>
  );
}
