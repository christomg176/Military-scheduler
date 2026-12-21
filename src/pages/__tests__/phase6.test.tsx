import { readFileSync } from 'node:fs';
import { screen } from '@testing-library/react';
import * as XLSX from 'xlsx';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../../db/schema';
import { renderApp, resetAppDb } from '../../test/render';
import { makeAssignment, makeDuty, makeSoldier } from '../../test/factories';

vi.mock('../../services/export/pdfFonts', () => {
  // import.meta.url is not a file URL under jsdom: resolve from the project root.
  const dir = `${process.cwd()}/src/services/export/fonts/`;
  return { loadPdfFonts: async () => ({ regular: new Uint8Array(readFileSync(`${dir}NotoSans-Regular.ttf`)), bold: new Uint8Array(readFileSync(`${dir}NotoSans-Bold.ttf`)) }) };
});

function xlsxFile(rows: (string | number)[][], name = 'prosopiko.xlsx', sheet = 'Φύλλο1'): File {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), sheet);
  const bytes = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  return new File([bytes], name, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

const downloads: string[] = [];
beforeEach(async () => {
  await resetAppDb();
  downloads.length = 0;
  URL.createObjectURL = vi.fn(() => 'blob:test');
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    downloads.push(this.download);
  });
});
afterEach(() => vi.restoreAllMocks());

describe('import wizard', () => {
  it('imports soldiers from an Excel file: detect, map, review, confirm', async () => {
    const { user } = renderApp('/import?kind=soldiers');
    const file = xlsxFile([
      ['Κατάσταση προσωπικού'],
      ['Ονοματεπώνυμο', 'Βαθμός', 'Λόχος', 'Άσχετη στήλη'],
      ['Άλφα Εισαγωγής', 'Στρ.', 'Α Λόχος', 'x'],
      ['Βήτα Εισαγωγής', 'Δνέας', 'Β Λόχος', 'y'],
      ['', 'Στρ.', '', ''],
    ]);
    await user.upload(await screen.findByTestId('import-file'), file);

    // Step 2: the header row (2) and the kind are found automatically.
    expect(await screen.findByText('Αρχείο: prosopiko.xlsx')).toBeInTheDocument();
    expect(screen.getByLabelText('Γραμμή επικεφαλίδων')).toHaveValue(2);
    expect(screen.getByRole('option', { name: 'Στρατιώτες (αναγνωρίστηκε)' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Επόμενο/ }));

    // Step 3: columns mapped, the unknown one ignored.
    expect(screen.getByLabelText('Πεδίο για τη στήλη Λόχος')).toHaveValue('department');
    expect(screen.getByLabelText('Πεδίο για τη στήλη Άσχετη στήλη')).toHaveValue('');
    await user.click(screen.getByRole('button', { name: /Επόμενο/ }));

    // Step 4: review.
    expect(await screen.findByText('Νέες: 2')).toBeInTheDocument();
    expect(screen.getByText('Σφάλματα: 1')).toBeInTheDocument();
    expect(screen.getByText('Λείπει το ονοματεπώνυμο.')).toBeInTheDocument();
    expect(await db.soldiers.count()).toBe(0);
    await user.click(screen.getByRole('button', { name: 'Εισαγωγή (2)' }));

    expect(await screen.findByText('Η εισαγωγή ολοκληρώθηκε')).toBeInTheDocument();
    const saved = await db.soldiers.toArray();
    expect(saved.map((s) => [s.fullName, s.rank, s.department]).sort()).toEqual([
      ['Άλφα Εισαγωγής', 'Στρ.', 'Α Λόχος'],
      ['Βήτα Εισαγωγής', 'Δνέας', 'Β Λόχος'],
    ]);
    expect((await db.activityLog.toArray()).at(-1)?.message).toMatch(/^Εισαγωγή \(Στρατιώτες\) από «prosopiko\.xlsx»: 2 νέες/);
    expect(screen.getByRole('link', { name: 'Μετάβαση: Στρατιώτες' })).toHaveAttribute('href', '/soldiers');
  });

  it('blocks the next step until required columns are mapped, and updates existing rows on request', async () => {
    await db.soldiers.add(makeSoldier({ fullName: 'Άλφα Εισαγωγής', rank: 'Στρ.' }));
    const { user } = renderApp('/import');
    await user.upload(await screen.findByTestId('import-file'), xlsxFile([['Στήλη Α', 'Βαθμός'], ['Άλφα Εισαγωγής', 'Δνέας']]));
    await screen.findByText(/^Αρχείο:/);
    await user.selectOptions(screen.getByLabelText('Τι περιέχει'), 'soldiers');
    await user.click(screen.getByRole('button', { name: /Επόμενο/ }));

    expect(screen.getByRole('alert')).toHaveTextContent('Αντιστοιχίστε τη στήλη «Ονοματεπώνυμο»');
    expect(screen.getByRole('button', { name: /Επόμενο/ })).toBeDisabled();
    await user.selectOptions(screen.getByLabelText('Πεδίο για τη στήλη Στήλη Α'), 'fullName');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Επόμενο/ }));

    expect(await screen.findByText('Παράλειψη: 1')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Εισαγωγή (0)' })).toBeDisabled();
    await user.click(screen.getByRole('radio', { name: /Ενημέρωση/ }));
    expect(await screen.findByText('Βαθμός: Στρ. → Δνέας')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Εισαγωγή (1)' }));
    await screen.findByText('Η εισαγωγή ολοκληρώθηκε');
    expect((await db.soldiers.toArray())[0].rank).toBe('Δνέας');
  });

  it('downloads a template', async () => {
    const { user } = renderApp('/import?kind=duties');
    await user.click(await screen.findByRole('button', { name: /Λήψη προτύπου/ }));
    expect(downloads).toEqual(['protypo-eisagogis-duties.xlsx']);
  });
});

describe('export page', () => {
  async function seed() {
    const s = makeSoldier({ fullName: 'Άλφα Εξαγωγής' });
    const d = makeDuty({ name: 'Πύλη Εξαγωγής' });
    await db.soldiers.add(s);
    await db.duties.add(d);
    await db.assignments.add(makeAssignment(s, d, '2026-01-05'));
  }

  it('creates the Excel file for the chosen period and logs it', async () => {
    await seed();
    const { user } = renderApp('/export?from=2026-01-05&to=2026-01-11');
    expect(await screen.findByText('1 αναθέσεις στην περίοδο 05/01–11/01/2026.')).toBeInTheDocument();
    await user.click(screen.getByRole('switch', { name: /Στρατιώτες/ }));
    await user.click(screen.getByRole('button', { name: /Λήψη Excel/ }));
    expect(await screen.findByText('Το αρχείο Excel δημιουργήθηκε.', {}, { timeout: 15000 })).toBeInTheDocument();
    expect(downloads).toEqual(['programma-ypiresion_2026-01-05_2026-01-11.xlsx']);
    expect((await db.activityLog.toArray()).at(-1)?.message).toBe('Εξαγωγή Excel 05/01–11/01/2026: Πρόγραμμα (πίνακας), Αναθέσεις (λίστα), Ανά στρατιώτη, Στρατιώτες.');
  }, 20000);

  it('creates the PDF and keeps its texts for next time', async () => {
    await seed();
    const { user } = renderApp('/export?from=2026-01-05&to=2026-01-11');
    const subtitle = await screen.findByLabelText('Υπότιτλος');
    await user.type(subtitle, 'Τμήμα Δοκιμής');
    await user.selectOptions(screen.getByLabelText('Διάταξη'), 'daily');
    await user.click(screen.getByRole('button', { name: /Λήψη PDF/ }));
    expect(await screen.findByText('Το PDF δημιουργήθηκε.', {}, { timeout: 20000 })).toBeInTheDocument();
    expect(downloads).toEqual(['programma-ypiresion_2026-01-05_2026-01-11.pdf']);
    const saved = await db.appSettings.get('pdfOptions');
    expect(saved?.value).toMatchObject({ subtitle: 'Τμήμα Δοκιμής', layout: 'daily' });
  }, 30000);

  it('refuses a reversed period', async () => {
    const { user } = renderApp('/export?from=2026-01-11&to=2026-01-05');
    expect(await screen.findByText('Η λήξη πρέπει να είναι μετά την έναρξη.')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: /Λήψη Excel/ })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Αυτή η εβδομάδα' }));
    expect(screen.getByRole('button', { name: /Λήψη Excel/ })).toBeEnabled();
  });

  it('is reachable from the schedule with the period filled in', async () => {
    renderApp('/schedule?view=week&date=2026-01-07');
    const nav = await screen.findByRole('link', { name: /Εξαγωγή$/ });
    expect(nav).toHaveAttribute('href', '/export?from=2026-01-05&to=2026-01-11');
    expect(screen.getAllByRole('link', { name: /Εισαγωγή από Excel/ })[0]).toHaveAttribute('href', '/import');
  });
});
