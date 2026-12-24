import { Download, MonitorDown, RefreshCw, WifiOff } from 'lucide-react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { browserCanInstall, promptInstall, useInstallPrompt, useInstalled, useOnline } from '../../state/device';
import { toast } from '../../state/toast';
import { Button } from '../components/Button';
import { Card } from '../components/Card';
import { IS_PACKAGED_APP, PLATFORM } from '../../platform';
import { DesktopUpdateNotice, DesktopUpdateSettings } from '../../platform/windows/DesktopUpdates';
import { useDesktopInfo } from '../../platform/windows/useDesktopInfo';

/**
 * New versions: the website offers the new service worker; the Windows app
 * tells about a newer installer (only if the user allowed the check);
 * Android updates come as a new APK or from the store.
 */
export const UpdatePrompt = PLATFORM === 'windows' ? DesktopUpdateNotice : IS_PACKAGED_APP ? () => null : WebUpdatePrompt;

function WebUpdatePrompt() {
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
  // The packaged apps never use the network, so there is nothing to reassure about.
  if (online || IS_PACKAGED_APP) return null;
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
export function InstallButton({ className = 'w-full justify-center' }: { className?: string }) {
  const offer = useInstallPrompt();
  if (!offer || IS_PACKAGED_APP) return null;
  return (
    <Button
      variant="secondary"
      size="sm"
      className={className}
      onClick={async () => {
        if (await promptInstall()) toast.success('Η εφαρμογή εγκαταστάθηκε.');
      }}
    >
      <Download className="h-4 w-4" aria-hidden /> Εγκατάσταση εφαρμογής
    </Button>
  );
}

/**
 * Settings card: always tells the user where installation stands, since the
 * browser decides when (and whether) to offer it.
 */
export function InstallCard() {
  const offer = useInstallPrompt();
  const installed = useInstalled();
  let body;
  if (PLATFORM === 'windows' || PLATFORM === 'android') {
    return <PackagedAppCard platform={PLATFORM} />;
  }
  if (installed) {
    body = <p>Η εφαρμογή είναι εγκατεστημένη και τρέχει στο δικό της παράθυρο.</p>;
  } else if (offer) {
    body = (
      <>
        <p>Εγκαταστήστε την εφαρμογή για να ανοίγει στο δικό της παράθυρο, από την επιφάνεια εργασίας ή το μενού Έναρξη, και χωρίς σύνδεση.</p>
        <InstallButton className="" />
      </>
    );
  } else if (import.meta.env.DEV) {
    body = (
      <p>
        Τρέχει ο διακομιστής ανάπτυξης (<code>npm run dev</code>), που δεν εγκαθίσταται και δεν λειτουργεί χωρίς σύνδεση. Τρέξτε <code>npm run build</code> και μετά <code>npm run preview</code>, και ανοίξτε τη διεύθυνση που εμφανίζει (συνήθως http://localhost:4173).
      </p>
    );
  } else if (!browserCanInstall()) {
    body = (
      <p>
        Αυτός ο browser δεν εγκαθιστά εφαρμογές σε υπολογιστή. Ανοίξτε την ίδια διεύθυνση σε Chrome ή Edge. Σε iPhone/iPad: Safari → Κοινοποίηση → «Προσθήκη στην οθόνη Αφετηρίας».
      </p>
    );
  } else {
    body = (
      <>
        <p>Ο browser δεν έχει προτείνει ακόμη εγκατάσταση. Δοκιμάστε:</p>
        <ul className="list-disc space-y-1 pl-5">
          <li>το εικονίδιο εγκατάστασης στη δεξιά άκρη της γραμμής διευθύνσεων·</li>
          <li>το μενού ⋮ του Chrome ή ⋯ του Edge, και την επιλογή «Εγκατάσταση…» (στο Edge, μέσα στις «Εφαρμογές»)·</li>
          <li>να χρησιμοποιήσετε τη σελίδα για λίγο: ο browser μπορεί να το προτείνει αργότερα, και τότε εμφανίζεται εδώ και στο κάτω μέρος του μενού κουμπί «Εγκατάσταση εφαρμογής».</li>
        </ul>
        <p className="text-slate-500 dark:text-slate-400">Σε ανώνυμο / InPrivate παράθυρο η εγκατάσταση δεν είναι διαθέσιμη. Αν την έχετε ήδη εγκαταστήσει, ανοίξτε τη από το μενού Έναρξη ή την επιφάνεια εργασίας.</p>
      </>
    );
  }
  return (
    <Card
      title={
        <span className="flex items-center gap-2">
          <MonitorDown className="h-4 w-4" aria-hidden /> Εγκατάσταση εφαρμογής
        </span>
      }
    >
      <div className="space-y-3 text-sm">{body}</div>
    </Card>
  );
}

/** Settings card in the packaged apps: version, where the data is, how updates work. */
function PackagedAppCard({ platform }: { platform: 'windows' | 'android' }) {
  const windows = platform === 'windows';
  const [info, setInfo] = useDesktopInfo();
  return (
    <Card
      title={
        <span className="flex items-center gap-2">
          <MonitorDown className="h-4 w-4" aria-hidden /> {windows ? (info?.portable ? 'Εφαρμογή Windows (φορητή)' : info?.store ? 'Εφαρμογή Windows (Microsoft Store)' : 'Εφαρμογή Windows') : 'Εφαρμογή Android'}
        </span>
      }
    >
      <div className="space-y-3 text-sm">
        <ul className="list-disc space-y-1 pl-5">
          <li>Η εφαρμογή είναι εγκατεστημένη και λειτουργεί εξ ολοκλήρου χωρίς σύνδεση· δεν στέλνει δεδομένα πουθενά.</li>
          <li>
            {!windows
              ? 'Νέα έκδοση: εγκαταστήστε το νέο αρχείο .apk πάνω από το παλιό (ή ενημερώστε από το κατάστημα)· τα δεδομένα διατηρούνται. Η απεγκατάσταση της εφαρμογής διαγράφει τα δεδομένα της, οπότε κρατήστε πρώτα αντίγραφο ασφαλείας.'
              : info?.portable
                ? 'Φορητή έκδοση: τα δεδομένα αποθηκεύονται στον φάκελο SmartMilitaryScheduler-data δίπλα στο αρχείο .exe. Μεταφέρετε τον φάκελο μαζί με το .exe. Νέα έκδοση: αντικαταστήστε μόνο το .exe.'
                : info?.store
                  ? 'Microsoft Store: οι νέες εκδόσεις εγκαθίστανται αυτόματα από το Store· τα δεδομένα διατηρούνται. Η απεγκατάσταση της εφαρμογής διαγράφει τα δεδομένα της, οπότε κρατήστε πρώτα αντίγραφο ασφαλείας.'
                  : 'Νέα έκδοση: τρέξτε το νέο πρόγραμμα εγκατάστασης· τα δεδομένα διατηρούνται, ακόμη και αν απεγκαταστήσετε την εφαρμογή.'}
          </li>
          <li>Τα δεδομένα της εφαρμογής είναι χωριστά από την έκδοση του browser. Για μεταφορά: «Εξαγωγή αντιγράφου» στη μία, «Επαναφορά από αντίγραφο» στην άλλη.</li>
        </ul>
        {windows && info && (
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
            <dt className="text-slate-500">Έκδοση</dt>
            <dd>{info.version}</dd>
            <dt className="text-slate-500">Φάκελος δεδομένων</dt>
            <dd className="break-all font-mono text-xs" data-testid="data-dir">{info.dataDir}</dd>
          </dl>
        )}
        {windows && info && <DesktopUpdateSettings info={info} onChange={setInfo} />}
      </div>
    </Card>
  );
}
