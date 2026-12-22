import { expect, test, type Page } from '@playwright/test';
import { generateMonth, nextMonthStart, restoreDataset } from './data';
import { expectNoErrors, trackErrors } from './helpers';

/*
 * The spec's size target in a real browser: 150 soldiers × 20 duties × 31
 * days. Times are printed and kept within generous limits.
 */

async function time(page: Page, timings: Record<string, number>, label: string, action: () => Promise<unknown>, ready: () => Promise<unknown>) {
  const t0 = Date.now();
  await action();
  await ready();
  timings[label] = Date.now() - t0;
}

function firstMondayOf(month: string): string {
  const d = new Date(`${month}T12:00:00`);
  while (d.getDay() !== 1) d.setDate(d.getDate() + 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

test('150 soldiers × 20 duties × 31 days stays fast in the browser', async ({ page }, testInfo) => {
  test.setTimeout(240_000);
  const errors = trackErrors(page);
  const timings: Record<string, number> = {};
  const start = nextMonthStart();
  const lastDay = new Date(Number(start.slice(0, 4)), Number(start.slice(5, 7)), 0).getDate();
  const end = `${start.slice(0, 8)}${lastDay}`;

  await page.goto('/');
  expect(await restoreDataset(page, testInfo, { soldiers: 150, duties: 20, from: start })).toBe(150);

  const gen = await generateMonth(page, start);
  timings['generate (worker)'] = gen.ms;
  const [filled, required] = gen.coverage.split('/').map(Number);
  expect(required).toBeGreaterThan(800);
  expect(filled / required).toBeGreaterThan(0.98);

  await time(page, timings, 'month view', () => page.goto(`/schedule?view=month&date=${start}`), () => expect(page.getByRole('button', { name: /αναθέσεις/ })).toHaveCount(lastDay));

  const monday = firstMondayOf(start);
  const grid = page.getByRole('table', { name: /Πρόγραμμα εβδομάδας/ });
  await time(page, timings, 'week grid', () => page.goto(`/schedule?view=week&date=${monday}`), () => expect(grid.getByRole('row')).toHaveCount(21));

  // An edit re-runs the live conflict audit of the visible week.
  const chips = grid.locator('button[aria-label]').filter({ hasNotText: /Κάλυψη|Προσθήκη/ }).filter({ hasText: /\d{3}$/ });
  const before = await chips.count();
  await chips.first().click();
  const dialog = page.getByRole('dialog', { name: 'Ανάθεση' });
  await dialog.getByRole('button', { name: /Διαγραφή/ }).click();
  await time(page, timings, 'delete + re-audit', () => dialog.getByRole('button', { name: 'Ναι, διαγραφή' }).click(), () => expect(chips).toHaveCount(before - 1));

  await time(page, timings, 'statistics', () => page.goto(`/statistics?from=${start}&to=${end}`), async () => {
    const table = page.getByRole('heading', { name: /Αναλυτικά ανά στρατιώτη \(150\)/ });
    await expect(table).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole('figure', { name: 'Σύνολο υπηρεσιών ανά στρατιώτη' }).locator('.recharts-bar-rectangle')).toHaveCount(150);
  });

  await time(page, timings, 'dashboard', () => page.goto('/'), () => expect(page.getByRole('heading', { name: 'Δικαιοσύνη μήνα' })).toBeVisible());

  await page.goto(`/export?from=${start}&to=${end}`);
  await time(page, timings, 'excel export', () => Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /Λήψη Excel/ }).click()]), async () => {});
  await time(page, timings, 'pdf export', () => Promise.all([page.waitForEvent('download', { timeout: 60_000 }), page.getByRole('button', { name: /Λήψη PDF/ }).click()]), async () => {});

  console.log('browser timings (ms):', JSON.stringify(timings));
  await testInfo.attach('timings.json', { body: JSON.stringify(timings, null, 2), contentType: 'application/json' });
  expect(timings['generate (worker)']).toBeLessThan(30_000);
  for (const k of ['month view', 'week grid', 'delete + re-audit', 'statistics', 'dashboard']) expect(timings[k], k).toBeLessThan(8_000);
  for (const k of ['excel export', 'pdf export']) expect(timings[k], k).toBeLessThan(30_000);
  expectNoErrors(errors);
});
