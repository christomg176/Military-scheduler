import { readFile } from 'node:fs/promises';
import ExcelJS from 'exceljs';
import { expect, test } from '@playwright/test';
import { addSoldier, expectNoErrors, openFromMenu, trackErrors } from './helpers';

const SOLDIERS = ['Δοκιμάκης Άλφα', 'Δοκιμάκης Βήτα', 'Δοκιμάκης Γάμμα', 'Δοκιμάκης Δέλτα'];
const DUTY = 'Σκοπιά Δοκιμής';

function nextMonday(): string {
  const d = new Date();
  d.setDate(d.getDate() + (((8 - d.getDay()) % 7) || 7));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

test('soldiers → duty → generate → edit → export → statistics', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Αρχική' })).toBeVisible();

  // Soldiers
  await openFromMenu(page, 'Στρατιώτες');
  for (const name of SOLDIERS) await addSoldier(page, name);

  // A custom duty (new duties are active)
  await openFromMenu(page, 'Υπηρεσίες');
  await page.getByRole('button', { name: /ΝΕΑ ΥΠΗΡΕΣΙΑ/ }).click();
  const dutyDialog = page.getByRole('dialog');
  await dutyDialog.getByLabel(/Όνομα υπηρεσίας/).fill(DUTY);
  await dutyDialog.getByLabel('Κατηγορία', { exact: true }).fill('Φρουρά');
  await dutyDialog.getByLabel('Ώρα έναρξης', { exact: true }).fill('08:00');
  await dutyDialog.getByLabel('Ώρα λήξης', { exact: true }).fill('20:00');
  await dutyDialog.getByRole('button', { name: 'Αποθήκευση' }).click();
  await expect(dutyDialog).toBeHidden();

  // Generate a week
  await openFromMenu(page, 'Νέο πρόγραμμα');
  // Next Monday, so the generated week is exactly the week the grid shows.
  await page.getByLabel(/^Έναρξη/).fill(nextMonday());
  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: /Επόμενο/ }).click();
  await page.getByRole('button', { name: /Δημιουργία προγράμματος/ }).click();
  await expect(page.getByRole('heading', { name: 'Προεπισκόπηση προγράμματος' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('Κάλυψη θέσεων').locator('xpath=preceding-sibling::*[1]')).toHaveText('7/7');
  await page.getByRole('button', { name: /Αποθήκευση προγράμματος/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Πρόγραμμα' })).toBeVisible();

  // Edit: delete an assignment, undo it, then lock it
  const grid = page.getByRole('table', { name: /Πρόγραμμα εβδομάδας/ });
  const chips = grid.getByRole('button', { name: new RegExp(`^(${SOLDIERS.join('|')})$`) });
  await expect(chips).toHaveCount(7);
  const first = chips.first();
  const name = (await first.textContent())!.trim();
  await first.click();
  let dialog = page.getByRole('dialog', { name: 'Ανάθεση' });
  await dialog.getByRole('button', { name: /Διαγραφή/ }).click();
  await dialog.getByRole('button', { name: 'Ναι, διαγραφή' }).click();
  await expect(chips).toHaveCount(6);
  await page.getByRole('button', { name: /^Αναίρεση/ }).click();
  await expect(chips).toHaveCount(7);
  await grid.getByRole('button', { name, exact: true }).first().click();
  dialog = page.getByRole('dialog', { name: 'Ανάθεση' });
  await dialog.getByRole('button', { name: /Κλείδωμα/ }).click();
  await expect(dialog.getByRole('button', { name: /Ξεκλείδωμα/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();

  // Drag and drop with the mouse: one name dropped on another swaps the two soldiers.
  const cells = grid.locator('[data-drop-cell]');
  await expect(cells).toHaveCount(7);
  const names = (await cells.allTextContents()).map((t) => t.trim());
  const [a, b] = (() => {
    for (let i = 6; i > 1; i--) for (let j = i - 1; j > 0; j--) if (names[i] !== names[j]) return [j, i];
    throw new Error(`no two different soldiers: ${names.join(', ')}`);
  })();
  await cells.nth(a).getByRole('button', { name: names[a], exact: true }).dragTo(cells.nth(b).getByRole('button', { name: names[b], exact: true }));
  // A swap that breaks a rest rule asks first; confirm the override then.
  const swapDialog = page.getByRole('dialog', { name: 'Ανταλλαγή' });
  if (await swapDialog.waitFor({ state: 'visible', timeout: 1500 }).then(() => true, () => false)) {
    await swapDialog.getByRole('checkbox').check();
    await swapDialog.getByRole('button', { name: 'Ανταλλαγή' }).click();
  }
  await expect(cells.nth(a)).toHaveText(names[b]);
  await expect(cells.nth(b)).toHaveText(names[a]);
  await page.getByRole('button', { name: /^Αναίρεση/ }).click();
  await expect(cells.nth(a)).toHaveText(names[a]);
  await expect(cells.nth(b)).toHaveText(names[b]);

  // Export the week shown
  await page.getByRole('link', { name: 'Εξαγωγή', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Εξαγωγή' })).toBeVisible();
  await expect(page.getByText(/7 αναθέσεις στην περίοδο/)).toBeVisible();

  const [xlsx] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /Λήψη Excel/ }).click()]);
  expect(xlsx.suggestedFilename()).toMatch(/^programma-ypiresion_\d{4}-\d{2}-\d{2}_\d{4}-\d{2}-\d{2}\.xlsx$/);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load((await readFile(await xlsx.path())) as unknown as ArrayBuffer);
  expect(wb.worksheets.map((w) => w.name)).toContain('Αναθέσεις');
  expect(wb.getWorksheet('Αναθέσεις')!.rowCount).toBe(8); // header + 7

  const [pdf] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /Λήψη PDF/ }).click()]);
  expect(pdf.suggestedFilename()).toMatch(/\.pdf$/);
  const bytes = await readFile(await pdf.path());
  expect(bytes.subarray(0, 5).toString()).toBe('%PDF-');
  expect(bytes.toString('latin1')).toContain('NotoSans');

  // Statistics for the same week draw real SVG charts (one bar per soldier)
  const url = new URL(page.url());
  await page.goto(`/statistics?from=${url.searchParams.get('from')}&to=${url.searchParams.get('to')}`);
  await expect(page.getByRole('heading', { level: 1, name: 'Στατιστικά' })).toBeVisible();
  await expect(page.getByRole('figure', { name: 'Σύνολο υπηρεσιών ανά στρατιώτη' }).locator('.recharts-bar-rectangle')).toHaveCount(4);
  await expect(page.getByText('Αναθέσεις').locator('xpath=preceding-sibling::*[1]')).toHaveText('7');

  expectNoErrors(errors);
});
