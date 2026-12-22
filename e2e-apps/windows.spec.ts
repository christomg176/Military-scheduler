import { existsSync } from 'node:fs';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { addSoldier, expectNoErrors, openFromMenu, trackErrors } from '../e2e/helpers';

/*
 * The Windows app, driven like a user would: it opens offline from its own
 * files, makes no network requests, saves Excel/PDF files, and keeps its data
 * after it is closed and opened again.
 */

const PACKAGED = join(import.meta.dirname, '..', 'release', 'win-unpacked', 'Ypiresies.exe');

const variants = [
  { name: 'from source (electron .)', launch: { args: ['.'] } },
  { name: 'packaged program (release/win-unpacked)', launch: { executablePath: PACKAGED, args: [] as string[] }, needs: PACKAGED },
];

for (const variant of variants) {
  test(`Windows app, ${variant.name}: offline, no network, saves files, keeps data`, async () => {
    test.skip(!!variant.needs && !existsSync(variant.needs), 'Run `npm run build:windows` first');
    const profile = await mkdtemp(join(tmpdir(), 'ms-win-'));
    const downloads = await mkdtemp(join(tmpdir(), 'ms-dl-'));
    const open = async () => {
      const app = await electron.launch({
        ...variant.launch,
        env: { ...process.env, MS_TEST_USER_DATA: profile, MS_TEST_DOWNLOAD_DIR: downloads },
      });
      const page = await app.firstWindow();
      const outside: string[] = [];
      page.on('request', (r) => {
        if (!/^(app|blob|data):/.test(r.url())) outside.push(r.url());
      });
      return { app, page, errors: trackErrors(page), outside };
    };
    let app: ElectronApplication | undefined;
    try {
      const first = await open();
      app = first.app;
      const page: Page = first.page;
      await expect(page.getByRole('heading', { level: 1, name: 'Αρχική' })).toBeVisible();
      expect(page.url()).toBe('app://local/');
      expect(await page.title()).toBe('Πρόγραμμα Υπηρεσιών');
      // The program carries its files: no service worker (app:// does not even allow one).
      const workers = await page.evaluate(async () => {
        try {
          return (await navigator.serviceWorker.getRegistrations()).length;
        } catch {
          return 0;
        }
      });
      expect(workers).toBe(0);

      await openFromMenu(page, 'Ρυθμίσεις');
      await expect(page.getByRole('heading', { name: 'Εφαρμογή Windows' })).toBeVisible();
      // Routes survive a reload (the app serves index.html for them).
      await page.reload();
      await expect(page.getByRole('heading', { level: 1, name: 'Ρυθμίσεις' })).toBeVisible();

      await openFromMenu(page, 'Στρατιώτες');
      await addSoldier(page, 'Δοκιμαστικός Windows');

      // Excel and PDF are saved as files.
      await openFromMenu(page, 'Εξαγωγή Excel / PDF');
      await page.getByRole('button', { name: /Λήψη Excel/ }).click();
      await page.getByRole('button', { name: /Λήψη PDF/ }).click();
      await expect.poll(async () => (await readdir(downloads)).filter((f) => !f.endsWith('.crdownload')).length, { timeout: 30_000 }).toBe(2);
      const files = await readdir(downloads);
      const xlsx = files.find((f) => f.endsWith('.xlsx'));
      const pdf = files.find((f) => f.endsWith('.pdf'));
      expect(xlsx && pdf, files.join(', ')).toBeTruthy();
      expect((await readFile(join(downloads, xlsx!))).subarray(0, 2).toString()).toBe('PK');
      expect((await readFile(join(downloads, pdf!))).subarray(0, 5).toString()).toBe('%PDF-');

      // Nothing leaves the computer: a deliberate request is blocked, and the app made none.
      const blocked = await page.evaluate(() => fetch('https://example.com/').then(() => false, () => true));
      expect(blocked).toBe(true);
      expect(first.outside.filter((u) => u !== 'https://example.com/')).toEqual([]);
      expectNoErrors(first.errors.filter((e) => !e.includes('example.com') && !e.includes('ERR_BLOCKED_BY_CLIENT')));
      await app.close();

      // Closed and opened again: the data is still there.
      const second = await open();
      app = second.app;
      await expect(second.page.getByRole('heading', { level: 1, name: 'Αρχική' })).toBeVisible();
      await openFromMenu(second.page, 'Στρατιώτες');
      await expect(second.page.getByRole('link', { name: 'Δοκιμαστικός Windows', exact: true })).toBeVisible();
      expect(second.outside).toEqual([]);
      expectNoErrors(second.errors);
    } finally {
      await app?.close().catch(() => {});
      await rm(profile, { recursive: true, force: true }).catch(() => {});
      await rm(downloads, { recursive: true, force: true }).catch(() => {});
    }
  });
}
