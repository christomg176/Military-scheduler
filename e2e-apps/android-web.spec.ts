import { spawn, type ChildProcess } from 'node:child_process';
import { devices, expect, test } from '@playwright/test';
import { addSoldier, expectNoErrors, trackErrors } from '../e2e/helpers';

/*
 * The Android app's web part (dist-android, what the APK carries), on a phone
 * screen in Chromium. The native shell (WebView, share sheet) needs a real
 * device or an emulator; this checks everything the web part decides: it
 * starts, has no service worker or install offer, talks to no one, keeps
 * data, and shows the Android texts.
 */

const PORT = 4184;
// 127.0.0.1, not localhost: on Windows localhost can mean ::1 or 127.0.0.1, and
// under load Node's fetch may give up on the one the server does not listen on.
const BASE = `http://127.0.0.1:${PORT}`;
let server: ChildProcess;

test.use({ ...devices['Pixel 7'] });

test.beforeAll(async () => {
  server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--mode', 'android', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort', '--bypass-lock'], { stdio: 'ignore' });
  await expect.poll(() => fetch(BASE).then((r) => r.ok, () => false), { timeout: 30_000 }).toBe(true);
});
test.afterAll(() => {
  server?.kill();
});

test('Android build: starts on a phone screen, no service worker, no outside requests, Android texts', async ({ page }) => {
  const errors = trackErrors(page);
  const outside: string[] = [];
  page.on('request', (r) => {
    if (!r.url().startsWith(BASE) && !/^(blob|data):/.test(r.url())) outside.push(r.url());
  });
  await page.goto(BASE);
  await expect(page.getByRole('heading', { level: 1, name: 'Αρχική' })).toBeVisible();
  expect(await page.evaluate(() => navigator.serviceWorker.getRegistrations().then((r) => r.length))).toBe(0);
  expect((await fetch(`${BASE}/manifest.webmanifest`)).headers.get('content-type')).not.toContain('manifest');

  await page.getByRole('button', { name: 'Μενού' }).click();
  await page.getByRole('link', { name: 'Ρυθμίσεις', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Εφαρμογή Android' })).toBeVisible();
  await expect(page.getByText(/Αν απεγκαταστήσετε την εφαρμογή ή διαγράψετε τα δεδομένα της/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Αίτημα μόνιμης αποθήκευσης' })).toBeHidden();

  await page.getByRole('button', { name: 'Μενού' }).click();
  await page.getByRole('link', { name: 'Στρατιώτες', exact: true }).click();
  await addSoldier(page, 'Δοκιμαστικός Android');
  await page.reload();
  await expect(page.getByRole('link', { name: 'Δοκιμαστικός Android', exact: true })).toBeVisible();

  // The automatic copy on the device lists today's copy with the new soldier, and can be restored.
  await page.getByRole('button', { name: 'Μενού' }).click();
  await page.getByRole('link', { name: 'Ρυθμίσεις', exact: true }).click();
  const auto = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Αυτόματα αντίγραφα στη συσκευή' }) });
  await expect(auto.getByText(/1 στρατιώτες · \d+ υπηρεσίες · 0 αναθέσεις/)).toBeVisible();
  await auto.getByRole('button', { name: 'Επαναφορά' }).click();
  const confirm = page.getByRole('dialog', { name: 'Επαναφορά από αυτόματο αντίγραφο' });
  await confirm.getByRole('button', { name: 'Επαναφορά' }).click();
  await expect(page.getByText('Η επαναφορά ολοκληρώθηκε.')).toBeVisible();

  // The mobile menu closes with Escape (what Android's back button sends).
  await page.getByRole('button', { name: 'Μενού' }).click();
  await expect(page.locator('[data-drawer]')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-drawer]')).toHaveCount(0);

  expect(outside).toEqual([]);
  expectNoErrors(errors);
});
