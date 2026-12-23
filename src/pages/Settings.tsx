import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { AlertTriangle, Download, HardDrive, ShieldCheck, Trash2, Upload } from 'lucide-react';
import { logActivity } from '../db/activity';
import { clearUndo } from '../state/undo';
import { backupFileName, clearAllData, exportBackup, parseBackup, restoreBackup, type Backup, type TableCounts } from '../db/backup';
import { DB_SCHEMA_VERSION, TABLE_NAMES, db } from '../db/schema';
import { DEFAULT_APP_SETTINGS } from '../db/seed';
import { getSetting, setSetting } from '../db/settings';
import { loadSchedulingRules } from '../services/scheduling';
import { NumberField, Toggle } from '../ui/components/form';
import { el } from '../i18n/el';
import { formatDateTimeEl } from '../lib/dates';
import { downloadJson } from '../lib/download';
import { toast } from '../state/toast';
import { Button } from '../ui/components/Button';
import { Card } from '../ui/components/Card';
import { ConfirmDialog } from '../ui/components/ConfirmDialog';
import { PageHeader } from '../ui/components/PageHeader';
import { ThemeToggle } from '../ui/layout/ThemeToggle';
import { InstallCard } from '../ui/layout/PwaStatus';
import { IS_PACKAGED_APP, PLATFORM } from '../platform';

const t = el.settings;

// Android only: the automatic copies on the phone (the other builds contain none of it).
const AutoBackupCard = PLATFORM === 'android' ? lazy(() => import('../platform/android/AutoBackupCard').then((m) => ({ default: m.AutoBackupCard }))) : null;

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 ** 2).toFixed(1)} MB`;
}

function StorageCard() {
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const [usage, setUsage] = useState<{ usage: number; quota: number } | null>(null);
  // The packaged apps keep their data in the app's own storage; persistence is a browser concern.
  const supported = !IS_PACKAGED_APP && typeof navigator !== 'undefined' && !!navigator.storage?.persisted;

  useEffect(() => {
    if (!supported) return;
    navigator.storage.persisted().then(setPersisted);
    navigator.storage.estimate?.().then((e) => setUsage({ usage: e.usage ?? 0, quota: e.quota ?? 0 }));
  }, [supported]);

  const request = async () => {
    const ok = await navigator.storage.persist();
    setPersisted(ok);
    if (ok) toast.success(t.persisted);
    else toast.info('Ο browser δεν ενέκρινε το αίτημα. Συνήθως εγκρίνεται αφού εγκαταστήσετε την εφαρμογή ή τη χρησιμοποιήσετε για λίγο.');
  };

  return (
    <Card title={t.storage}>
      <div className="space-y-3 text-sm">
        <p className="flex gap-2 rounded-lg bg-amber-50 p-3 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          {PLATFORM === 'windows' ? t.storageWarningWindows : PLATFORM === 'android' ? t.storageWarningAndroid : t.storageWarning}
        </p>
        {supported && persisted !== null && (
          <p className="flex items-center gap-2">
            {persisted ? <ShieldCheck className="h-4 w-4 text-brand-600" aria-hidden /> : <HardDrive className="h-4 w-4 text-slate-400" aria-hidden />}
            {persisted ? t.persisted : t.notPersisted}
          </p>
        )}
        {usage && (
          <p className="text-slate-500 dark:text-slate-400">
            {t.usage}: {formatBytes(usage.usage)} / {formatBytes(usage.quota)}
          </p>
        )}
        {supported && persisted === false && (
          <Button variant="secondary" onClick={request}>
            {t.requestPersist}
          </Button>
        )}
      </div>
    </Card>
  );
}

function BackupCard() {
  const lastBackupAt = useLiveQuery(() => getSetting<string | null>('lastBackupAt', null), []);
  const fileInput = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<{ backup: Backup; counts: TableCounts; fileName: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const doExport = async () => {
    setBusy(true);
    try {
      const backup = await exportBackup(db);
      downloadJson(backup, backupFileName());
      await setSetting('lastBackupAt', backup.exportedAt);
      await logActivity('backup', 'Εξαγωγή αντιγράφου ασφαλείας');
      toast.success('Το αντίγραφο ασφαλείας αποθηκεύτηκε.');
    } catch (e) {
      toast.error(`Αποτυχία εξαγωγής: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const json: unknown = JSON.parse(await file.text());
      const result = parseBackup(json);
      if (!result.ok) {
        toast.error(`${t.invalidFile}: ${result.errors.slice(0, 3).join(' · ')}`);
        return;
      }
      setPending({ backup: result.backup, counts: result.counts, fileName: file.name });
    } catch {
      toast.error(`${t.invalidFile}: δεν είναι έγκυρο JSON.`);
    } finally {
      if (fileInput.current) fileInput.current.value = '';
    }
  };

  const doRestore = async () => {
    if (!pending) return;
    setBusy(true);
    try {
      await restoreBackup(db, pending.backup);
      clearUndo();
      await logActivity('restore', `Επαναφορά από αντίγραφο (${pending.fileName})`);
      toast.success(t.restoreDone);
    } catch (e) {
      toast.error(`Αποτυχία επαναφοράς: ${(e as Error).message}. Τα δεδομένα δεν άλλαξαν.`);
    } finally {
      setBusy(false);
      setPending(null);
    }
  };

  return (
    <Card title={t.backup}>
      <div className="space-y-4 text-sm">
        <p className="text-slate-500 dark:text-slate-400">
          {t.lastBackup}: <strong className="text-slate-700 dark:text-slate-200">{lastBackupAt ? formatDateTimeEl(lastBackupAt) : t.never}</strong>
        </p>
        <div className="flex flex-wrap gap-2">
          <Button onClick={doExport} disabled={busy}>
            <Download className="h-4 w-4" aria-hidden />
            {t.exportBackup}
          </Button>
          <Button variant="secondary" onClick={() => fileInput.current?.click()} disabled={busy}>
            <Upload className="h-4 w-4" aria-hidden />
            {t.importBackup}
          </Button>
          <input ref={fileInput} type="file" accept="application/json,.json" className="hidden" onChange={(e) => onFile(e.target.files?.[0])} data-testid="backup-file" />
        </div>
      </div>

      <ConfirmDialog
        open={!!pending}
        title={t.restoreTitle}
        confirmLabel={t.importBackup}
        danger
        busy={busy}
        onConfirm={doRestore}
        onCancel={() => setPending(null)}
      >
        {pending && (
          <>
            <p className="font-medium text-red-700 dark:text-red-400">{t.restoreWarning}</p>
            <p>
              Αρχείο: <strong>{pending.fileName}</strong>
              <br />
              Δημιουργήθηκε: <strong>{formatDateTimeEl(pending.backup.exportedAt)}</strong>
            </p>
            <table className="w-full text-sm">
              <tbody>
                {TABLE_NAMES.filter((n) => pending.counts[n] > 0).map((n) => (
                  <tr key={n} className="border-b border-slate-100 dark:border-slate-800">
                    <td className="py-1">{el.tables[n]}</td>
                    <td className="py-1 text-right tabular-nums">{pending.counts[n]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </ConfirmDialog>
    </Card>
  );
}

function RulesCard() {
  const rules = useLiveQuery(async () => ({ ...(await loadSchedulingRules(db)), staysPerDay: await getSetting<number>('staysPerDay', DEFAULT_APP_SETTINGS.staysPerDay) }), []);
  // Toggles are logged; number boxes are not (they save on every keystroke).
  const save = async (key: string, value: unknown, message?: string) => {
    await setSetting(key, value);
    if (message) await logActivity('schedule', message);
  };
  if (!rules) return <Card title="Κανόνες προγραμματισμού"><p className="text-sm text-slate-500">{el.common.loading}</p></Card>;
  const whole = (v: number | null) => Math.max(0, Math.floor(v ?? 0));
  return (
    <Card title="Κανόνες προγραμματισμού">
      <div className="space-y-4">
        <Toggle
          label="Ο εξοδούχος δεν παίρνει υπηρεσία"
          hint="Αυστηρός κανόνας: δεν ανατίθεται υπηρεσία που αγγίζει την ημέρα εξόδου του. Αν απενεργοποιηθεί, ο εξοδούχος αντιμετωπίζεται όπως όλοι."
          checked={rules.exitBlocksDuty}
          onChange={(v) => void save('exitBlocksDuty', v, `Κανόνας «ο εξοδούχος δεν παίρνει υπηρεσία»: ${v ? 'ενεργός' : 'ανενεργός'}.`)}
        />
        <p className="text-sm text-slate-600 dark:text-slate-300">Ο αδειούχος δεν παίρνει ποτέ υπηρεσία που αγγίζει την ημέρα του (αυστηρός κανόνας, πάντα ενεργός).</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <NumberField
            label="Ιστορικό δικαιοσύνης (ημέρες)"
            min={0}
            value={rules.lookbackDays}
            onChange={(v) => void save('lookbackDays', whole(v))}
            hint="Πόσες προηγούμενες ημέρες μετράνε στο φορτίο κάθε στρατιώτη (0 = χωρίς ιστορικό). Προεπιλογή για νέα προγράμματα και προτάσεις."
          />
          <NumberField
            label="Αδειούχοι ανά ημέρα"
            min={0}
            value={rules.staysPerDay}
            onChange={(v) => void save('staysPerDay', whole(v))}
            hint="Χρησιμοποιείται στην πρόταση εξοδούχων / αδειούχων."
          />
        </div>
      </div>
    </Card>
  );
}

function DangerCard() {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const doClear = async () => {
    setBusy(true);
    try {
      await clearAllData(db);
      clearUndo();
      await logActivity('clear', t.clearDone);
      // Reload so every open live query reconnects to the re-created database.
      window.location.assign('/');
    } catch (e) {
      toast.error((e as Error).message);
      setBusy(false);
      setOpen(false);
    }
  };

  return (
    <Card title={t.danger} className="border-red-200 dark:border-red-900">
      <p className="mb-3 text-sm text-slate-600 dark:text-slate-400">{t.clearWarning}</p>
      <Button variant="danger" onClick={() => setOpen(true)}>
        <Trash2 className="h-4 w-4" aria-hidden />
        {t.clearAll}
      </Button>
      <ConfirmDialog
        open={open}
        title={t.clearAll}
        confirmLabel={t.clearAll}
        danger
        busy={busy}
        requireText={t.clearWord}
        requireTextLabel={t.clearTypeToConfirm}
        onConfirm={doClear}
        onCancel={() => setOpen(false)}
      >
        <p>{t.clearWarning}</p>
        <p className="font-medium">Συνιστάται να κρατήσετε πρώτα αντίγραφο ασφαλείας.</p>
      </ConfirmDialog>
    </Card>
  );
}

export function Settings() {
  return (
    <>
      <PageHeader title={t.title} />
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <Card title={t.appearance}>
          <div className="flex items-center justify-between gap-3 text-sm">
            <span>{el.theme.label}</span>
            <ThemeToggle />
          </div>
        </Card>
        <InstallCard />
        <RulesCard />
        <StorageCard />
        <BackupCard />
        {AutoBackupCard && (
          <Suspense fallback={null}>
            <AutoBackupCard />
          </Suspense>
        )}
        <DangerCard />
        <Card title={t.about}>
          <dl className="grid grid-cols-2 gap-y-1 text-sm">
            <dt className="text-slate-500">Έκδοση εφαρμογής</dt>
            <dd>{__APP_VERSION__}</dd>
            <dt className="text-slate-500">Έκδοση σχήματος βάσης</dt>
            <dd>{DB_SCHEMA_VERSION}</dd>
            <dt className="text-slate-500">Αποθήκευση</dt>
            <dd>Τοπικά (IndexedDB), χωρίς σύνδεση στο διαδίκτυο</dd>
          </dl>
        </Card>
      </div>
    </>
  );
}
