import { Download, RefreshCw, WifiOff } from 'lucide-react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { promptInstall, useInstallPrompt, useOnline } from '../../state/device';
import { toast } from '../../state/toast';
import { Button } from '../components/Button';

/** Registers the service worker and offers a new version when one is ready. */
export function UpdatePrompt() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onOfflineReady: () => toast.success('Η εφαρμογή είναι έτοιμη να λειτουργεί και χωρίς σύνδεση.'),
    onRegisterError: (e) => console.error('Service worker:', e),
  });
  if (!needRefresh) return null;
  return (
    <div role="alertdialog" aria-labelledby="update-title" className="fixed inset-x-3 bottom-3 z-50 rounded-xl border border-brand-300 bg-white p-4 shadow-lg sm:left-auto sm:right-4 sm:w-96 dark:border-brand-800 dark:bg-slate-900">
      <p id="update-title" className="font-medium text-slate-900 dark:text-slate-100">Υπάρχει νέα έκδοση της εφαρμογής.</p>
      <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Τα δεδομένα σας δεν επηρεάζονται. Η σελίδα θα φορτώσει ξανά.</p>
      <div className="mt-3 flex justify-end gap-2">
        <Button variant="secondary" size="sm" onClick={() => setNeedRefresh(false)}>
          Αργότερα
        </Button>
        <Button size="sm" onClick={() => void updateServiceWorker(true)}>
          <RefreshCw className="h-4 w-4" aria-hidden /> Ενημέρωση
        </Button>
      </div>
    </div>
  );
}

/** Small "offline" pill: reassurance that everything keeps working. */
export function OfflineBadge() {
  const online = useOnline();
  if (online) return null;
  return (
    <span
      role="status"
      title="Όλες οι λειτουργίες δουλεύουν κανονικά· τα δεδομένα είναι αποθηκευμένα στη συσκευή."
      className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800 dark:bg-amber-900/40 dark:text-amber-200"
    >
      <WifiOff className="h-3.5 w-3.5" aria-hidden /> Χωρίς σύνδεση
    </span>
  );
}

/** Shown only when the browser offers to install the app. */
export function InstallButton() {
  const offer = useInstallPrompt();
  if (!offer) return null;
  return (
    <Button
      variant="secondary"
      size="sm"
      className="w-full justify-center"
      onClick={async () => {
        if (await promptInstall()) toast.success('Η εφαρμογή εγκαταστάθηκε.');
      }}
    >
      <Download className="h-4 w-4" aria-hidden /> Εγκατάσταση εφαρμογής
    </Button>
  );
}
