import Dexie from 'dexie';
import { App } from '@capacitor/app';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { exportBackup, parseBackup, type Backup, type TableCounts } from '../../db/backup';
import { db } from '../../db/schema';

/*
 * Android app safety net. The app's data lives in the WebView's database,
 * which Android may clear when the phone runs out of space. So the app also
 * keeps a copy of everything as plain files in its private storage
 * (Directory.Data: not visible to other apps, removed only with the app):
 * one file per day, the last 7 days, refreshed shortly after every change and
 * when the app goes to the background. Settings lists them for restoring.
 */

const DIR = 'auto-backup';
const KEEP = 7;
const DELAY_MS = 20_000;

export interface AutoBackupEntry {
  file: string;
  savedAt: string;
  counts: TableCounts;
}

/** The seed alone (default duties, settings) is not worth keeping: only what the user entered. */
export function hasUserData(b: Backup): boolean {
  return (b.data.soldiers?.length ?? 0) + (b.data.assignments?.length ?? 0) > 0;
}

function dayFile(iso: string): string {
  return `${DIR}/${iso.slice(0, 10)}.json`;
}

async function listFiles(): Promise<string[]> {
  try {
    // Look first whether the folder exists (the app's own folder always does):
    // reading a folder that is not there yet, on a fresh install, is an error.
    const { files: top } = await Filesystem.readdir({ path: '', directory: Directory.Data });
    if (!top.some((f) => f.name === DIR)) return [];
    const { files } = await Filesystem.readdir({ path: DIR, directory: Directory.Data });
    return files
      .map((f) => f.name)
      .filter((n) => /^\d{4}-\d{2}-\d{2}\.json$/.test(n))
      .sort()
      .reverse();
  } catch {
    return [];
  }
}

/** Writes today's copy (overwriting today's earlier one) and drops copies beyond the last 7 days. */
export async function saveAutoBackup(): Promise<'saved' | 'skipped'> {
  const backup = await exportBackup(db);
  // An empty database never replaces a real copy (e.g. right after Android cleared the data).
  if (!hasUserData(backup)) return 'skipped';
  await Filesystem.writeFile({ path: dayFile(backup.exportedAt), data: JSON.stringify(backup), directory: Directory.Data, encoding: Encoding.UTF8, recursive: true });
  for (const old of (await listFiles()).slice(KEEP)) {
    await Filesystem.deleteFile({ path: `${DIR}/${old}`, directory: Directory.Data }).catch(() => undefined);
  }
  return 'saved';
}

/** The saved copies, newest first. Unreadable files are left out. */
export async function listAutoBackups(): Promise<AutoBackupEntry[]> {
  const out: AutoBackupEntry[] = [];
  for (const name of await listFiles()) {
    const parsed = await readAutoBackup(name);
    if (parsed) out.push({ file: name, savedAt: parsed.backup.exportedAt, counts: parsed.counts });
  }
  return out;
}

export async function readAutoBackup(file: string): Promise<{ backup: Backup; counts: TableCounts } | null> {
  try {
    const { data } = await Filesystem.readFile({ path: `${DIR}/${file}`, directory: Directory.Data, encoding: Encoding.UTF8 });
    const result = parseBackup(JSON.parse(typeof data === 'string' ? data : await data.text()));
    return result.ok ? { backup: result.backup, counts: result.counts } : null;
  } catch {
    return null;
  }
}

let timer: ReturnType<typeof setTimeout> | undefined;
let started = false;

function save() {
  clearTimeout(timer);
  timer = undefined;
  saveAutoBackup().catch((e: unknown) => console.error('Auto backup failed:', e));
}

/** Starts the copies: once now, after every change (batched), and when the app is left. */
export function startAutoBackup(): void {
  if (started) return;
  started = true;
  save();
  Dexie.on('storagemutated', () => {
    clearTimeout(timer);
    timer = setTimeout(save, DELAY_MS);
  });
  void App.addListener('pause', () => {
    if (timer) save();
  });
}
