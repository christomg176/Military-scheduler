import { beforeEach, describe, expect, it, vi } from 'vitest';

const writeFile = vi.fn(async () => ({ uri: 'file:///data/cache/exports/test.pdf' }));
const share = vi.fn(async () => ({}));
vi.mock('@capacitor/filesystem', () => ({ Directory: { Cache: 'CACHE' }, Filesystem: { writeFile } }));
vi.mock('@capacitor/share', () => ({ Share: { share } }));

const { shareFile } = await import('../android/share');

describe('shareFile (Android app)', () => {
  beforeEach(() => {
    writeFile.mockClear();
    share.mockClear();
  });

  it('writes the file to the app cache and opens the share sheet with it', async () => {
    await shareFile(new Blob(['%PDF-1.7 Ελληνικά'], { type: 'application/pdf' }), 'test.pdf');
    expect(writeFile).toHaveBeenCalledWith({ path: 'exports/test.pdf', data: expect.any(String), directory: 'CACHE', recursive: true });
    const { data } = (writeFile.mock.calls[0] as unknown as [{ data: string }])[0];
    expect(new TextDecoder().decode(Uint8Array.from(atob(data), (c) => c.charCodeAt(0)))).toBe('%PDF-1.7 Ελληνικά');
    expect(share).toHaveBeenCalledWith({ title: 'test.pdf', files: ['file:///data/cache/exports/test.pdf'], dialogTitle: 'Αποθήκευση ή αποστολή αρχείου' });
  });

  it('treats closing the share sheet as no error, but reports real failures', async () => {
    share.mockRejectedValueOnce(new Error('Share canceled'));
    await expect(shareFile(new Blob(['x']), 'a.json')).resolves.toBeUndefined();
    share.mockRejectedValueOnce(new Error('No app can handle this'));
    await expect(shareFile(new Blob(['x']), 'a.json')).rejects.toThrow('No app can handle this');
  });
});
