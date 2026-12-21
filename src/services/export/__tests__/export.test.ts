// @vitest-environment node
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { freshDb } from '../../../test/db';
import { makeAssignment, makeDuty, makeSoldier } from '../../../test/factories';
import { autoMap, detectKind } from '../../import/entities';
import { planImport, runImport, sheetRequest } from '../../import/plan';
import { readWorkbook } from '../../import/workbook';
import { contrastText, loadExportData, tint } from '../data';
import { buildExcel } from '../excel';
import { buildPdfDefinition, DEFAULT_PDF_OPTIONS, renderPdf } from '../pdf';

async function world() {
  const db = await freshDb();
  const a = makeSoldier({ fullName: 'Άλφα Δοκιμαστικός', militaryId: 'Τ-1', rank: 'Στρ.' });
  const b = makeSoldier({ fullName: 'Βήτα Δοκιμαστικός' });
  const gate = makeDuty({ name: 'Πύλη Δοκιμής', color: '#dc2626', requiredPersonnel: 1 });
  const office = makeDuty({ name: 'Γραφείο Δοκιμής', color: '#fde68a', startTime: '09:00', endTime: '14:00', recurrence: { kind: 'weekdays', days: [1, 3] } });
  await db.soldiers.bulkAdd([a, b]);
  await db.duties.bulkAdd([gate, office]);
  await db.assignments.bulkAdd([
    makeAssignment(a, gate, '2026-01-05', { notes: 'σημείωση' }),
    makeAssignment(b, office, '2026-01-05', { isLocked: true }),
    makeAssignment(b, gate, '2026-01-06'),
  ]);
  return { db, a, b, gate, office };
}

const FONT_DIR = fileURLToPath(new URL('../fonts/', import.meta.url));
const fonts = { regular: new Uint8Array(readFileSync(`${FONT_DIR}NotoSans-Regular.ttf`)), bold: new Uint8Array(readFileSync(`${FONT_DIR}NotoSans-Bold.ttf`)) };

describe('colour helpers', () => {
  it('picks readable text and tints', () => {
    expect(contrastText('#dc2626')).toBe('#ffffff');
    expect(contrastText('#fde68a')).toBe('#0f172a');
    expect(tint('#000000', 0.5)).toBe('#808080');
  });
});

describe('Excel export', () => {
  it('writes styled sheets with frozen headers, filters and duty colours', async () => {
    const { db } = await world();
    const data = await loadExportData(db, '2026-01-05', '2026-01-07');
    expect(data.rows).toHaveLength(3);
    expect(data.unfilled).toBe(2); // gate on 7/01, office on 7/01 (Wednesday)

    const bytes = await buildExcel(data, ['schedule', 'list', 'perSoldier', 'soldiers', 'duties']);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(bytes.buffer as ArrayBuffer);
    expect(wb.worksheets.map((w) => w.name)).toEqual(['Πρόγραμμα', 'Αναθέσεις', 'Ανά στρατιώτη', 'Στρατιώτες', 'Υπηρεσίες']);

    const grid = wb.getWorksheet('Πρόγραμμα')!;
    expect(grid.getCell('A1').value).toBe('Πρόγραμμα υπηρεσιών 05/01/2026 – 07/01/2026');
    expect(grid.views[0]).toMatchObject({ state: 'frozen', xSplit: 2, ySplit: 3 });
    expect(grid.autoFilter).toBeTruthy();
    // Gate starts 08:00, office 09:00: columns C and D.
    expect(grid.getCell('C3').value).toBe('Πύλη Δοκιμής\n08:00–16:00');
    expect((grid.getCell('C3').fill as ExcelJS.FillPattern).fgColor?.argb).toBe('FFDC2626');
    expect(grid.getCell('C4').value).toBe('Άλφα Δοκιμαστικός');
    expect(grid.getCell('C6').value).toBe('— κενό (1) —');
    expect((grid.getCell('C6').fill as ExcelJS.FillPattern).fgColor?.argb).toBe('FFFEE2E2');

    const list = wb.getWorksheet('Αναθέσεις')!;
    expect(list.getRow(1).values).toEqual([undefined, 'Ημερομηνία', 'Ημέρα', 'Υπηρεσία', 'Έναρξη', 'Λήξη', 'Στρατιώτης', 'ΑΜ', 'Βαθμός', 'Προέλευση', 'Κλειδωμένη', 'Σημειώσεις']);
    expect(list.views[0]).toMatchObject({ state: 'frozen', ySplit: 1 });

    const per = wb.getWorksheet('Ανά στρατιώτη')!;
    expect(per.getCell('A2').value).toBe('Άλφα Δοκιμαστικός');
    expect(per.getCell('D2').value).toBe(1);
  });

  it('the exported sheets import back: schedule list, soldiers, duties', async () => {
    const { db, a, b, gate, office } = await world();
    const bytes = await buildExcel(await loadExportData(db, '2026-01-05', '2026-01-07'), ['list', 'soldiers', 'duties']);
    const book = readWorkbook(bytes, 'export.xlsx');
    const sheet = (name: string) => book.sheets.find((s) => s.name === name)!;
    expect(detectKind(sheet('Αναθέσεις').rows[0], 'Αναθέσεις')).toBe('assignments');
    expect(detectKind(sheet('Στρατιώτες').rows[0], 'Στρατιώτες')).toBe('soldiers');
    expect(detectKind(sheet('Υπηρεσίες').rows[0], 'Υπηρεσίες')).toBe('duties');

    // Same database: nothing new, nothing to change.
    for (const [name, kind] of [['Στρατιώτες', 'soldiers'], ['Υπηρεσίες', 'duties'], ['Αναθέσεις', 'assignments']] as const) {
      const s = sheet(name);
      const plan = await planImport(db, sheetRequest(s, { kind, headerRow: 0, mapping: autoMap(kind, s.rows[0]), mode: 'update', fileName: 'export.xlsx' }));
      expect(plan.rows.flatMap((r) => r.errors)).toEqual([]);
      expect(plan.counts).toMatchObject({ create: 0, update: 0 });
    }

    // A fresh database rebuilt from the export.
    const fresh = await freshDb();
    for (const [name, kind] of [['Στρατιώτες', 'soldiers'], ['Υπηρεσίες', 'duties'], ['Αναθέσεις', 'assignments']] as const) {
      const s = sheet(name);
      const result = await runImport(fresh, sheetRequest(s, { kind, headerRow: 0, mapping: autoMap(kind, s.rows[0]), mode: 'add', fileName: 'export.xlsx' }));
      expect(result.plan.rows.flatMap((r) => r.errors)).toEqual([]);
    }
    const soldiers = await fresh.soldiers.toArray();
    expect(soldiers.map((s) => s.fullName).sort()).toEqual([a.fullName, b.fullName].sort());
    expect(soldiers.find((s) => s.fullName === a.fullName)).toMatchObject({ militaryId: 'Τ-1', rank: 'Στρ.' });
    const duties = await fresh.duties.toArray();
    expect(duties.find((d) => d.name === office.name)).toMatchObject({ startTime: '09:00', endTime: '14:00', color: '#fde68a', recurrence: { kind: 'weekdays', days: [1, 3] } });
    const rows = (await fresh.assignments.toArray()).map((x) => [x.date, x.dutyNameSnapshot, x.soldierNameSnapshot, x.isLocked, x.notes]).sort();
    expect(rows).toEqual(
      [
        ['2026-01-05', gate.name, a.fullName, false, 'σημείωση'],
        ['2026-01-05', office.name, b.fullName, true, ''],
        ['2026-01-06', gate.name, b.fullName, false, ''],
      ].sort(),
    );
  });
});

describe('PDF export', () => {
  it('lays out the grid with gaps, signatures and the summary', async () => {
    const { db } = await world();
    const data = await loadExportData(db, '2026-01-05', '2026-01-07');
    const def = buildPdfDefinition(data, { ...DEFAULT_PDF_OPTIONS, subtitle: 'Μονάδα Δοκιμής', includeSummary: true, signatures: ['Ο Συντάξας', ' ', 'Θεωρήθηκε'] });
    const json = JSON.stringify(def.content);
    expect(json).toContain('Πρόγραμμα υπηρεσιών');
    expect(json).toContain('Μονάδα Δοκιμής');
    expect(json).toContain('Περίοδος: 05/01/2026 – 07/01/2026 · Κενές θέσεις: 2');
    expect(json).toContain('"text":"κενό"');
    expect(json).toContain('Ο Συντάξας');
    expect(json).toContain('Σύνοψη ανά στρατιώτη');
    expect(def.pageOrientation).toBe('landscape');
    expect(def.defaultStyle).toMatchObject({ font: 'NotoSans' });
  });

  it('renders a real PDF with the Greek font embedded, in both layouts', async () => {
    const { db } = await world();
    const data = await loadExportData(db, '2026-01-05', '2026-01-11');
    for (const layout of ['grid', 'daily'] as const) {
      const bytes = await renderPdf(buildPdfDefinition(data, { ...DEFAULT_PDF_OPTIONS, layout, orientation: 'portrait' }), fonts);
      const text = new TextDecoder('latin1').decode(bytes);
      expect(text.startsWith('%PDF-')).toBe(true);
      expect(text).toContain('NotoSans');
      expect(bytes.length).toBeGreaterThan(5000);
    }
  });
});
