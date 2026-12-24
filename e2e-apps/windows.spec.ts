import { existsSync, readFileSync } from 'node:fs';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { addSoldier, expectNoErrors, openFromMenu, trackErrors } from '../e2e/helpers';
import type {} from '../src/platform/windows/bridge';

/*
 * The Windows app, driven like a user would: it opens offline from its own
 * files, makes no network requests, saves Excel/PDF files, and keeps its data
 * after it is closed and opened again.
 */

const VERSION = (JSON.parse(readFileSync(join(import.meta.dirname, '..', 'package.json'), 'utf8')) as { version: string }).version;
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
        // MS_UPDATE_FEED '': as a build without an update address, even when CI built this one with it.
        env: { ...process.env, MS_TEST_USER_DATA: profile, MS_TEST_DOWNLOAD_DIR: downloads, MS_UPDATE_FEED: '' },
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
      // Sandboxed page: no Node.js, and the bridge has exactly its four functions.
      expect(await page.evaluate(() => [typeof (window as unknown as { require?: unknown }).require, typeof (window as unknown as { process?: unknown }).process])).toEqual(['undefined', 'undefined']);
      expect(await page.evaluate(() => Object.keys(window.desktop ?? {}).sort())).toEqual(['checkForUpdates', 'info', 'openUpdate', 'setUpdateChecks']);
      const info = await page.evaluate(() => window.desktop!.info());
      expect(info).toEqual({ version: VERSION, portable: false, store: false, dataDir: profile, updates: { configured: false, enabled: false } });
      // The app asks that its storage is never cleared to free space, and Windows' Chromium grants it.
      await expect.poll(() => page.evaluate(() => navigator.storage.persisted())).toBe(true);

      await openFromMenu(page, 'Ρυθμίσεις');
      await expect(page.getByRole('heading', { name: 'Εφαρμογή Windows' })).toBeVisible();
      await expect(page.getByTestId('data-dir')).toHaveText(profile);
      // No update address in this build: nothing about update checks is offered.
      await expect(page.getByText('Έλεγχος για νέα έκδοση')).toHaveCount(0);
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

/**
 * A local stand-in for the update address, shaped like GitHub Releases:
 * …/releases/latest/download/latest.json redirects to the file itself.
 * Counts the downloads of the file.
 */
async function feedServer(version: string) {
  const { createServer } = await import('node:http');
  let hits = 0;
  const server = createServer((req, res) => {
    if (req.url === '/releases/latest/download/latest.json') {
      res.writeHead(302, { location: '/assets/latest.json' });
      res.end();
      return;
    }
    hits += 1;
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ version, url: 'https://example.org/SmartMilitaryScheduler-Setup.exe', notes: 'Δοκιμαστική σημείωση έκδοσης' }));
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const port = (server.address() as { port: number }).port;
  return { url: `http://127.0.0.1:${port}/releases/latest/download/latest.json`, hits: () => hits, close: () => new Promise((r) => server.close(r)) };
}

for (const variant of variants) {
  test(`Windows app, ${variant.name}: update notices only after the user turns them on`, async () => {
    test.skip(!!variant.needs && !existsSync(variant.needs), 'Run `npm run build:windows` first');
    const profile = await mkdtemp(join(tmpdir(), 'ms-win-'));
    const feed = await feedServer('9.9.9');
    const open = async () => {
      const app = await electron.launch({ ...variant.launch, env: { ...process.env, MS_TEST_USER_DATA: profile, MS_UPDATE_FEED: feed.url } });
      // The download link opens the default browser: recorded instead.
      await app.evaluate(({ shell }) => {
        (globalThis as unknown as { opened: string[] }).opened = [];
        shell.openExternal = async (url: string) => void (globalThis as unknown as { opened: string[] }).opened.push(url);
      });
      const page = await app.firstWindow();
      return { app, page, errors: trackErrors(page) };
    };
    let app: ElectronApplication | undefined;
    try {
      const first = await open();
      app = first.app;
      await expect(first.page.getByRole('heading', { level: 1, name: 'Αρχική' })).toBeVisible();
      await openFromMenu(first.page, 'Ρυθμίσεις');
      const toggle = first.page.getByRole('switch', { name: /Έλεγχος για νέα έκδοση/ });
      await expect(toggle).toHaveAttribute('aria-checked', 'false');
      // Off by default: the app has not contacted the address at all.
      expect(feed.hits()).toBe(0);
      await toggle.click();
      await expect(toggle).toHaveAttribute('aria-checked', 'true');
      await first.page.getByRole('button', { name: 'Έλεγχος τώρα' }).click();
      await expect(first.page.getByRole('status').filter({ hasText: 'Νέα έκδοση 9.9.9 διαθέσιμη.' })).toBeVisible();
      expect(feed.hits()).toBe(1);
      expectNoErrors(first.errors);
      await app.close();

      // Next start: one check, and a notice with the download button.
      const second = await open();
      app = second.app;
      const notice = second.page.getByRole('status').filter({ hasText: 'Νέα έκδοση 9.9.9 διαθέσιμη' });
      await expect(notice).toBeVisible();
      await expect(notice).toContainText('Δοκιμαστική σημείωση έκδοσης');
      expect(feed.hits()).toBe(2);
      await notice.getByRole('button', { name: 'Λήψη' }).click();
      await expect.poll(() => app!.evaluate(() => (globalThis as unknown as { opened: string[] }).opened)).toEqual(['https://example.org/SmartMilitaryScheduler-Setup.exe']);
      // The page cannot make the program open a link of its own choosing.
      expect(await second.page.evaluate(() => (window.desktop as unknown as { openUpdate: (u: string) => Promise<boolean> }).openUpdate('https://evil.example/'))).toBe(true);
      expect(await app.evaluate(() => (globalThis as unknown as { opened: string[] }).opened)).toEqual(['https://example.org/SmartMilitaryScheduler-Setup.exe', 'https://example.org/SmartMilitaryScheduler-Setup.exe']);
      expectNoErrors(second.errors);
    } finally {
      await app?.close().catch(() => {});
      await feed.close();
      await rm(profile, { recursive: true, force: true }).catch(() => {});
    }
  });
}
