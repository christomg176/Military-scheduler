import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

/*
 * Android app: a WebView cannot "download" a file, so exports are written to
 * the app's cache and handed to Android's share sheet, from which the user
 * saves them (Files, Drive) or sends them (email, messaging apps).
 */

function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',', 2)[1] ?? '');
    reader.onerror = () => reject(reader.error ?? new Error('read failed'));
    reader.readAsDataURL(blob);
  });
}

export async function shareFile(blob: Blob, filename: string): Promise<void> {
  const { uri } = await Filesystem.writeFile({
    path: `exports/${filename}`,
    data: await toBase64(blob),
    directory: Directory.Cache,
    recursive: true,
  });
  try {
    await Share.share({ title: filename, files: [uri], dialogTitle: 'Αποθήκευση ή αποστολή αρχείου' });
  } catch (e) {
    // Closing the share sheet without choosing is not an error.
    if (!/cancel/i.test(String((e as Error)?.message ?? e))) throw e;
  }
}
