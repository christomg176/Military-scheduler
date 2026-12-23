import { PLATFORM } from '../platform';
import { toast } from '../state/toast';

/** Saves a file: a browser download (website, Windows app: Save-as dialog) or Android's share sheet. */
export function downloadBlob(blob: Blob, filename: string): void {
  if (PLATFORM === 'android') {
    import('../platform/android/share')
      .then(({ shareFile }) => shareFile(blob, filename))
      .catch((e: unknown) => {
        console.error('Share failed:', e);
        toast.error('Δεν ήταν δυνατή η αποθήκευση του αρχείου.');
      });
    return;
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadJson(data: unknown, filename: string): void {
  downloadBlob(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), filename);
}
