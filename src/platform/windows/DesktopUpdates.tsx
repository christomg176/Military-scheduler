import { useEffect, useState } from 'react';
import { Download, RefreshCw } from 'lucide-react';
import { Button } from '../../ui/components/Button';
import { Toggle } from '../../ui/components/form';
import { desktop, type DesktopInfo, type UpdateResult } from './bridge';

/*
 * Windows app: optional notice of a new version. Shown only when the build
 * names an update address and the user turned the check on in Settings.
 */

let checkedThisLaunch: Promise<UpdateResult> | null = null;

/** Once per launch, and only if the user allowed it. */
function checkOnce(): Promise<UpdateResult> {
  checkedThisLaunch ??= desktop()!.checkForUpdates();
  return checkedThisLaunch;
}

/** Bottom-right notice when a newer version exists. */
export function DesktopUpdateNotice() {
  const [found, setFound] = useState<Extract<UpdateResult, { status: 'available' }> | null>(null);
  useEffect(() => {
    const bridge = desktop();
    if (!bridge) return;
    let live = true;
    void bridge.info().then(async (info) => {
      if (!info.updates.enabled) return;
      const r = await checkOnce();
      if (live && r.status === 'available') setFound(r);
    });
    return () => {
      live = false;
    };
  }, []);
  if (!found) return null;
  return (
    <div role="status" aria-labelledby="desktop-update-title" className="fixed inset-x-3 bottom-3 z-50 rounded-xl border border-brand-300 bg-white p-4 shadow-lg sm:left-auto sm:right-4 sm:w-96 dark:border-brand-800 dark:bg-slate-900">
      <p id="desktop-update-title" className="font-medium text-slate-900 dark:text-slate-100">Νέα έκδοση {found.version} διαθέσιμη</p>
      {found.notes && <p className="mt-1 max-h-32 overflow-y-auto whitespace-pre-line text-sm text-slate-600 dark:text-slate-300">{found.notes}</p>}
      <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Κατεβάστε και τρέξτε το νέο πρόγραμμα εγκατάστασης· τα δεδομένα σας διατηρούνται.</p>
      <div className="mt-3 flex justify-end gap-2">
        <Button variant="secondary" size="sm" onClick={() => setFound(null)}>
          Αργότερα
        </Button>
        <Button size="sm" onClick={() => void desktop()?.openUpdate()}>
          <Download className="h-4 w-4" aria-hidden /> Λήψη
        </Button>
      </div>
    </div>
  );
}

const RESULT_TEXT = (r: UpdateResult): string =>
  r.status === 'available' ? `Νέα έκδοση ${r.version} διαθέσιμη.` : r.status === 'current' ? `Έχετε την τελευταία έκδοση (${r.version}).` : r.status === 'error' ? r.message : 'Ο έλεγχος είναι απενεργοποιημένος.';

/** Settings: the update switch and a "check now" button (only when the build has an update address). */
export function DesktopUpdateSettings({ info, onChange }: { info: DesktopInfo; onChange: (next: DesktopInfo) => void }) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<UpdateResult | null>(null);
  if (!info.updates.configured) return null;
  const bridge = desktop()!;
  const toggle = async (on: boolean) => {
    const enabled = await bridge.setUpdateChecks(on);
    setResult(null);
    onChange({ ...info, updates: { ...info.updates, enabled } });
  };
  const checkNow = async () => {
    setBusy(true);
    try {
      setResult(await bridge.checkForUpdates());
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-2 border-t border-slate-200 pt-3 dark:border-slate-800">
      <Toggle
        label="Έλεγχος για νέα έκδοση"
        hint="Μία φορά σε κάθε εκκίνηση η εφαρμογή ρωτά τη διεύθυνση ενημερώσεων αν υπάρχει νεότερη έκδοση. Δεν στέλνει δεδομένα και δεν εγκαθιστά τίποτα μόνη της."
        checked={info.updates.enabled}
        onChange={(v) => void toggle(v)}
      />
      {info.updates.enabled && (
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" size="sm" disabled={busy} onClick={() => void checkNow()}>
            <RefreshCw className="h-4 w-4" aria-hidden /> Έλεγχος τώρα
          </Button>
          {result && (
            <span role="status" className="text-sm">
              {RESULT_TEXT(result)}
            </span>
          )}
          {result?.status === 'available' && (
            <Button size="sm" onClick={() => void bridge.openUpdate()}>
              <Download className="h-4 w-4" aria-hidden /> Λήψη
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
