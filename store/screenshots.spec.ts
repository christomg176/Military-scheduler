import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron as electron, expect, test, type Page } from '@playwright/test';
import { largeDataset } from '../src/test/largeDataset';
import { openFromMenu } from '../e2e/helpers';

/*
 * Screenshots for the Microsoft Store listing: the real Windows app (from
 * source) at 1920×1080, with a fictitious sample unit. Run with
 * `npm run store:screenshots` → release/store-screenshots/*.png.
 */

const OUT = join(import.meta.dirname, '..', 'release', 'store-screenshots');
const WIDTH = 1920;
const HEIGHT = 1080;

/** First day of this month, local time ("YYYY-MM-DD"): the sample month includes today. */
function monthStart(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
}

/** Closes the notifications (a click closes one) so they are not in the picture. */
async function closeToasts(page: Page): Promise<void> {
  const toasts = page.locator('[aria-live="polite"] > button');
  while ((await toasts.count()) > 0) await toasts.first().click().catch(() => undefined);
}

test('Microsoft Store screenshots', async () => {
  test.setTimeout(300_000);
  const profile = await mkdtemp(join(tmpdir(), 'ms-store-'));
  const app = await electron.launch({ args: ['.'], env: { ...process.env, MS_TEST_USER_DATA: profile, MS_TEST_DOWNLOAD_DIR: profile, MS_UPDATE_FEED: '' } });
  try {
    const page: Page = await app.firstWindow();
    await app.evaluate(({ BrowserWindow }, [w, h]) => {
      const win = BrowserWindow.getAllWindows()[0];
      win.unmaximize();
      win.setContentSize(w, h);
    }, [WIDTH, HEIGHT]);
    await expect.poll(() => page.evaluate(() => [window.innerWidth, window.innerHeight])).toEqual([WIDTH, HEIGHT]);
    await expect(page.getByRole('heading', { level: 1, name: 'Αρχική' })).toBeVisible();

    // A fictitious unit: 32 soldiers, 8 duties, some leave and Εξοδούχοι, restored from a backup file.
    const start = monthStart();
    const d = largeDataset({ soldiers: 32, duties: 8, from: start, days: 31 });
    const backup = join(profile, 'sample.json');
    await writeFile(
      backup,
      JSON.stringify({
        format: 'military-scheduler-backup',
        schemaVersion: 2,
        exportedAt: new Date().toISOString(),
        data: { soldiers: d.soldiers, duties: d.duties, availability: d.availability, exitRecords: d.exitRecords, fairnessSettings: d.fairnessSettings },
      }),
    );
    await openFromMenu(page, 'Ρυθμίσεις');
    await page.getByTestId('backup-file').setInputFiles(backup);
    await page.getByRole('dialog', { name: 'Επαναφορά δεδομένων' }).getByRole('button', { name: 'Επαναφορά από αντίγραφο' }).click();
    await expect(page.getByText('Η επαναφορά ολοκληρώθηκε.')).toBeVisible();
    // A backup, so the home page shows no "no backup yet" reminder.
    await page.getByRole('button', { name: /Εξαγωγή αντιγράφου/ }).first().click();
    await expect.poll(async () => (await readdir(profile)).some((f) => f.endsWith('.json') && f !== 'sample.json'), { timeout: 15_000 }).toBe(true);

    // A month's schedule, through the wizard.
    await openFromMenu(page, 'Πρόγραμμα');
    await page.getByRole('link', { name: /Νέο πρόγραμμα/ }).or(page.getByRole('button', { name: /Νέο πρόγραμμα/ })).first().click();
    await page.getByRole('radio', { name: 'Μηνιαίο' }).click();
    await page.getByLabel(/^Έναρξη/).fill(start);
    for (let i = 0; i < 3; i++) await page.getByRole('button', { name: /Επόμενο/ }).click();
    await page.getByRole('button', { name: /Δημιουργία προγράμματος/ }).click();
    await expect(page.getByRole('heading', { name: 'Προεπισκόπηση προγράμματος' })).toBeVisible({ timeout: 60_000 });
    const shot = async (name: string) => {
      await closeToasts(page);
      // Let charts finish drawing.
      await page.waitForTimeout(800);
      await closeToasts(page);
      await page.screenshot({ path: join(OUT, `${name}.png`) });
    };
    await shot('3-new-schedule-preview');
    await page.getByRole('button', { name: /Αποθήκευση προγράμματος/ }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Πρόγραμμα' })).toBeVisible({ timeout: 30_000 });
    await page.getByRole('tab', { name: 'Εβδομάδα' }).click();
    // This week, inside the sample month (its first week can start in the previous month).
    await page.getByRole('button', { name: 'Σήμερα', exact: true }).click();
    await shot('2-schedule');

    await openFromMenu(page, 'Αρχική');
    await shot('1-home');
    await openFromMenu(page, 'Στατιστικά');
    await shot('4-statistics');
    await openFromMenu(page, 'Στρατιώτες');
    await shot('5-soldiers');
  } finally {
    await app.close();
    await rm(profile, { recursive: true, force: true });
  }
});
