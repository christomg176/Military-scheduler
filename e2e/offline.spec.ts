import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { addSoldier, expectNoErrors, openFromMenu, trackErrors } from './helpers';

test('installs, then works fully offline (reload, deep links, lazy pages, PDF)', async ({ page, context }) => {
  const errors = trackErrors(page);
  await page.goto('/');
  await expect(page.getByText('Η εφαρμογή είναι έτοιμη να λειτουργεί και χωρίς σύνδεση.')).toBeVisible({ timeout: 30_000 });
  // The worker controls pages loaded after its installation.
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);

  const manifest = await page.evaluate(async () => (await fetch('/manifest.webmanifest')).json());
  expect(manifest).toMatchObject({ name: 'Πρόγραμμα Υπηρεσιών', lang: 'el', display: 'standalone' });

  await openFromMenu(page, 'Στρατιώτες');
  await addSoldier(page, 'Εκτός Σύνδεσης Δοκιμή');

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'Στρατιώτες' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Εκτός Σύνδεσης Δοκιμή' })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Χωρίς σύνδεση' }).first()).toBeVisible();

  // A deep link that was never visited, served by the navigation fallback.
  await page.goto('/statistics');
  await expect(page.getByRole('heading', { level: 1, name: 'Στατιστικά' })).toBeVisible();

  // Every lazily loaded page comes from the precache.
  for (const label of ['Πρόγραμμα', 'Νέο πρόγραμμα', 'Κριτήρια δικαιοσύνης', 'Άδειες & απουσίες', 'Εξοδούχοι / Αδειούχοι', 'Αντικαταστάσεις', 'Υπηρεσίες', 'Προσόντα', 'Εισαγωγή από Excel', 'Ιστορικό', 'Ρυθμίσεις', 'Εξαγωγή Excel / PDF']) {
    await openFromMenu(page, label);
  }
  // pdfmake and the Greek fonts load offline too.
  const [pdf] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /Λήψη PDF/ }).click()]);
  expect((await readFile(await pdf.path())).subarray(0, 5).toString()).toBe('%PDF-');

  expectNoErrors(errors.filter((e) => !/net::ERR_INTERNET_DISCONNECTED/.test(e)));
});
