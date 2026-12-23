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

/**
 * Navigates with the menu as a user would: the sidebar when the window is at
 * least 1024px wide, otherwise the «Μενού» button and its side menu (small
 * screens, e.g. the 1024×768 screen of GitHub's Windows machines).
 */
export async function openFromMenu(page: Page, label: string): Promise<void> {
  const link = page.getByRole('navigation').getByRole('link', { name: label, exact: true });
  const menuButton = page.getByRole('button', { name: 'Μενού', exact: true });
  await expect(link.or(menuButton).first()).toBeVisible();
  if (!(await link.isVisible())) await menuButton.click();
  await link.click();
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
