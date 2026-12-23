import { Filesystem } from '@capacitor/filesystem';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../../db/schema';
import { makeSoldier } from '../../test/factories';
import { resetAppDb } from '../../test/render';

/** An in-memory stand-in for the app's private storage. */
const files = new Map<string, string>();
vi.mock('@capacitor/filesystem', () => ({
  Directory: { Data: 'DATA' },
  Encoding: { UTF8: 'utf8' },
  Filesystem: {
    writeFile: vi.fn(async ({ path, data }: { path: string; data: string }) => {
      files.set(path, data);
      return { uri: `file:///data/${path}` };
    }),
    readFile: vi.fn(async ({ path }: { path: string }) => {
      if (!files.has(path)) throw new Error('File does not exist');
      return { data: files.get(path)! };
    }),
    readdir: vi.fn(async ({ path }: { path: string }) => {
      // The app's own folder always exists and lists its sub-folders.
      if (path === '') return { files: [...new Set([...files.keys()].map((k) => k.split('/')[0]))].map((name) => ({ name, type: 'directory' })) };
      const names = [...files.keys()].filter((k) => k.startsWith(`${path}/`)).map((k) => k.slice(path.length + 1));
      if (!names.length) throw new Error('Directory does not exist');
      return { files: names.map((name) => ({ name })) };
    }),
    deleteFile: vi.fn(async ({ path }: { path: string }) => void files.delete(path)),
  },
}));
vi.mock('@capacitor/app', () => ({ App: { addListener: vi.fn(async () => ({ remove: async () => undefined })) } }));

const { listAutoBackups, readAutoBackup, saveAutoBackup } = await import('../android/autoBackup');

beforeEach(async () => {
  files.clear();
  await resetAppDb();
});

describe('Android automatic copies', () => {
  it('a fresh install lists no copies without reading a folder that does not exist', async () => {
    vi.mocked(Filesystem.readdir).mockClear();
    expect(await listAutoBackups()).toEqual([]);
    expect(vi.mocked(Filesystem.readdir).mock.calls.map(([o]) => o.path)).toEqual(['']);
  });

  it('never saves an empty database (so it cannot overwrite a real copy)', async () => {
    expect(await saveAutoBackup()).toBe('skipped');
    expect(files.size).toBe(0);
  });

  it("saves today's copy with everything, readable and restorable", async () => {
    await db.soldiers.add(makeSoldier({ fullName: 'Αυτόματο Αντίγραφο' }));
    expect(await saveAutoBackup()).toBe('saved');
    const [name] = [...files.keys()];
    expect(name).toMatch(/^auto-backup\/\d{4}-\d{2}-\d{2}\.json$/);
    const list = await listAutoBackups();
    expect(list).toHaveLength(1);
    expect(list[0].counts.soldiers).toBe(1);
    expect(list[0].counts.duties).toBeGreaterThan(0);
    const read = await readAutoBackup(list[0].file);
    expect(read?.backup.data.soldiers).toEqual([expect.objectContaining({ fullName: 'Αυτόματο Αντίγραφο' })]);
  });

  it('keeps one copy per day and only the last 7 days', async () => {
    await db.soldiers.add(makeSoldier());
    await saveAutoBackup();
    const backup = JSON.parse([...files.values()][0]);
    files.clear();
    for (let d = 1; d <= 9; d++) files.set(`auto-backup/2026-01-0${d}.json`, JSON.stringify({ ...backup, exportedAt: `2026-01-0${d}T10:00:00.000Z` }));
    await saveAutoBackup();
    const names = [...files.keys()].sort();
    expect(names).toHaveLength(7);
    expect(names[0]).toBe('auto-backup/2026-01-04.json');
    // Saving twice the same day replaces that day's copy.
    await saveAutoBackup();
    expect(files.size).toBe(7);
    expect((await listAutoBackups())[0].file).not.toMatch(/^2026-01/);
  });

  it('skips damaged files instead of failing', async () => {
    files.set('auto-backup/2026-02-01.json', '{ not json');
    files.set('auto-backup/notes.txt', 'x');
    expect(await listAutoBackups()).toEqual([]);
    expect(await readAutoBackup('2026-02-01.json')).toBeNull();
  });
});
