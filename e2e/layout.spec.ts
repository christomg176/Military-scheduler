import { expect, test } from '@playwright/test';
import { generateMonth, nextMonthStart, restoreDataset } from './data';
import { expectNoErrors, trackErrors } from './helpers';

/*
 * Runs on every screen project (phone, tablet, desktop, wide desktop). Wide
 * content (schedule grids, tables) may scroll inside its own box; the page
 * itself never scrolls sideways.
 */

const PAGES = [
  ['/', 'Αρχική'],
  ['/soldiers', 'Στρατιώτες'],
  ['/duties', 'Υπηρεσίες'],
  ['/qualifications', 'Προσόντα'],
  ['/schedule', 'Πρόγραμμα'],
  ['/schedule?view=day', 'Πρόγραμμα'],
  ['/schedule?view=month', 'Πρόγραμμα'],
  ['/schedule/new', 'Νέο πρόγραμμα'],
  ['/fairness', 'Κριτήρια δικαιοσύνης'],
  ['/statistics', 'Στατιστικά'],
  ['/availability', 'Άδειες & απουσίες'],
  ['/exits', 'Εξοδούχοι / Αδειούχοι'],
  ['/replacements', 'Αντικαταστάσεις'],
  ['/history', 'Ιστορικό'],
  ['/import', 'Εισαγωγή από Excel'],
  ['/export', 'Εξαγωγή'],
  ['/settings', 'Ρυθμίσεις'],
] as const;

test('every page fits the screen; navigation works', async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  const errors = trackErrors(page);
  const start = nextMonthStart();
  await page.goto('/');
  await restoreDataset(page, testInfo, { soldiers: 24, duties: 8, from: start });
  await generateMonth(page, start);

  const overflowing: string[] = [];
  for (const [path, title] of PAGES) {
    const url = path.startsWith('/schedule?') ? `${path}&date=${start}` : path === '/statistics' ? `${path}?from=${start}&to=${start.slice(0, 8)}28` : path;
    await page.goto(url);
    await expect(page.getByRole('heading', { level: 1, name: title, exact: true })).toBeVisible();
    await page.waitForLoadState('networkidle');
    const { scroll, width } = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, width: window.innerWidth }));
    if (scroll > width + 1) overflowing.push(`${url}: ${scroll}px > ${width}px`);
    await page.screenshot({ path: testInfo.outputPath(`${url.replace(/[/?=&]+/g, '_') || 'home'}.png`), fullPage: true });
  }
  expect(overflowing, overflowing.join('\n')).toEqual([]);

  await page.goto('/');
  if ((page.viewportSize()?.width ?? 0) >= 1024) {
    // Desktop: permanent sidebar, no menu button.
    await expect(page.getByRole('button', { name: 'Μενού' })).toBeHidden();
    await page.getByRole('navigation').getByRole('link', { name: 'Στρατιώτες', exact: true }).click();
  } else {
    // Phone/tablet: drawer opens, navigates and closes itself.
    await page.getByRole('button', { name: 'Μενού' }).click();
    await page.getByRole('link', { name: 'Στρατιώτες', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Κλείσιμο' })).toBeHidden();
  }
  await expect(page.getByRole('heading', { level: 1, name: 'Στρατιώτες' })).toBeVisible();

  expectNoErrors(errors);
});
