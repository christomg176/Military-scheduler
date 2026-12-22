import { expect, type Page } from '@playwright/test';

/** Collects uncaught errors and console errors; assert with `expectNoErrors`. */
export function trackErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console: ${m.text()}`);
  });
  return errors;
}

export function expectNoErrors(errors: string[]): void {
  expect(errors, errors.join('\n')).toEqual([]);
}

/** Navigates with the sidebar (desktop) as a user would. */
export async function openFromMenu(page: Page, label: string): Promise<void> {
  await page.getByRole('navigation').getByRole('link', { name: label, exact: true }).click();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
}

export async function addSoldier(page: Page, name: string): Promise<void> {
  await page.getByRole('button', { name: /Νέος στρατιώτης/ }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel(/Ονοματεπώνυμο/).fill(name);
  await dialog.getByRole('button', { name: 'Αποθήκευση' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('link', { name, exact: true })).toBeVisible();
}
