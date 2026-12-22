import { writeFile } from 'node:fs/promises';
import { expect, type Page, type TestInfo } from '@playwright/test';
import { largeDataset } from '../src/test/largeDataset';

/** First day of next month, local time ("YYYY-MM-DD"). */
export function nextMonthStart(): string {
  const d = new Date();
  const m = new Date(d.getFullYear(), d.getMonth() + 1, 1);
  return `${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, '0')}-01`;
}

/**
 * Loads a generated dataset into the app the way a user would: a backup file
 * restored from Ρυθμίσεις. Returns the number of soldiers.
 */
export async function restoreDataset(page: Page, testInfo: TestInfo, opts: { soldiers: number; duties: number; from: string }): Promise<number> {
  const d = largeDataset({ ...opts, days: 31 });
  const file = testInfo.outputPath('backup.json');
  await writeFile(
    file,
    JSON.stringify({
      format: 'military-scheduler-backup',
      schemaVersion: 2,
      exportedAt: new Date().toISOString(),
      data: { soldiers: d.soldiers, duties: d.duties, availability: d.availability, exitRecords: d.exitRecords, fairnessSettings: d.fairnessSettings },
    }),
  );
  await page.goto('/settings');
  await page.getByTestId('backup-file').setInputFiles(file);
  const dialog = page.getByRole('dialog', { name: 'Επαναφορά δεδομένων' });
  await dialog.getByRole('button', { name: 'Επαναφορά από αντίγραφο' }).click();
  await expect(page.getByText('Η επαναφορά ολοκληρώθηκε.')).toBeVisible();
  return d.soldiers.length;
}

/** Runs the Νέο πρόγραμμα wizard for a month and saves it; returns the generation time in ms. */
export async function generateMonth(page: Page, start: string): Promise<{ ms: number; coverage: string }> {
  await page.goto('/schedule/new');
  await page.getByRole('radio', { name: 'Μηνιαίο' }).click();
  await page.getByLabel(/^Έναρξη/).fill(start);
  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: /Επόμενο/ }).click();
  const t0 = Date.now();
  await page.getByRole('button', { name: /Δημιουργία προγράμματος/ }).click();
  await expect(page.getByRole('heading', { name: 'Προεπισκόπηση προγράμματος' })).toBeVisible({ timeout: 60_000 });
  const ms = Date.now() - t0;
  const coverage = (await page.getByText('Κάλυψη θέσεων', { exact: true }).locator('xpath=preceding-sibling::*[1]').textContent()) ?? '';
  await page.getByRole('button', { name: /Αποθήκευση προγράμματος/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Πρόγραμμα' })).toBeVisible({ timeout: 30_000 });
  return { ms, coverage };
}
