import ExcelJS from 'exceljs';
import { formatDateEl, isWeekendDate } from '../../lib/dates';
import { describeRecurrence } from '../../db/repositories/duties';
import { templateHeaders } from '../import/entities';
import { contrastText, EXCEL_SHEETS, SOURCE_LABEL, tint, type ExcelSheet, type ExportData } from './data';


const argb = (hex: string) => `FF${hex.replace('#', '').toUpperCase()}`;
const fill = (hex: string): ExcelJS.Fill => ({ type: 'pattern', pattern: 'solid', fgColor: { argb: argb(hex) } });
const BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
};
const HEADER_FILL = '#334155';
const WEEKEND_FILL = '#fef9c3';
const GAP_FILL = '#fee2e2';
const yesNo = (v: boolean) => (v ? 'ναι' : 'όχι');

/** Excel stores dates as serial days; a UTC midnight Date avoids time-zone shifts. */
function excelDate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function headerRow(ws: ExcelJS.Worksheet, values: string[], rowNumber = 1): ExcelJS.Row {
  const row = ws.getRow(rowNumber);
  row.values = values;
  row.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  row.alignment = { vertical: 'middle', wrapText: true };
  row.eachCell((c) => {
    c.fill = fill(HEADER_FILL);
    c.border = BORDER;
  });
  return row;
}

/** Freeze the header, add filter buttons and sensible widths. */
function finishTable(ws: ExcelJS.Worksheet, columns: number, headerAt: number, widths: number[], frozenColumns = 0) {
  ws.views = [{ state: 'frozen', xSplit: frozenColumns, ySplit: headerAt }];
  ws.autoFilter = { from: { row: headerAt, column: 1 }, to: { row: headerAt, column: columns } };
  widths.forEach((w, i) => (ws.getColumn(i + 1).width = w));
}

function scheduleSheet(wb: ExcelJS.Workbook, data: ExportData) {
  const ws = wb.addWorksheet('Πρόγραμμα', { pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
  const rows = data.grid.rows;
  const columns = 2 + rows.length;
  ws.mergeCells(1, 1, 1, Math.max(columns, 2));
  const title = ws.getCell(1, 1);
  title.value = `Πρόγραμμα υπηρεσιών ${formatDateEl(data.from, 'dd/MM/yyyy')} – ${formatDateEl(data.to, 'dd/MM/yyyy')}`;
  title.font = { bold: true, size: 14 };
  ws.getCell(2, 1).value = `Δημιουργήθηκε ${formatDateEl(data.generatedAt.slice(0, 10), 'dd/MM/yyyy')} · ${data.rows.length} αναθέσεις${data.unfilled ? ` · ${data.unfilled} κενές θέσεις` : ''}`;
  ws.getCell(2, 1).font = { size: 9, color: { argb: 'FF64748B' } };

  const head = headerRow(ws, ['Ημερομηνία', 'Ημέρα', ...rows.map((r) => (r.time ? `${r.name}\n${r.time}` : r.name))], 3);
  head.height = 32;
  rows.forEach((r, i) => {
    const c = head.getCell(3 + i);
    c.fill = fill(r.color);
    c.font = { bold: true, color: { argb: argb(contrastText(r.color)) } };
    c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  });

  data.grid.dates.forEach((date, di) => {
    const row = ws.getRow(4 + di);
    const weekend = isWeekendDate(date);
    row.getCell(1).value = excelDate(date);
    row.getCell(1).numFmt = 'dd/mm/yyyy';
    row.getCell(2).value = formatDateEl(date, 'EEEE');
    let lines = 1;
    rows.forEach((r, i) => {
      const cell = r.cells[date];
      const c = row.getCell(3 + i);
      const names = cell.entries.map((e) => e.label);
      const gap = Math.max(0, cell.required - names.length);
      if (gap) names.push(`— κενό (${gap}) —`);
      c.value = names.join('\n');
      lines = Math.max(lines, names.length);
      c.alignment = { vertical: 'top', wrapText: true };
      if (gap) {
        c.fill = fill(GAP_FILL);
        c.font = { color: { argb: 'FFB91C1C' } };
      } else if (cell.required === 0 && !cell.entries.length) c.fill = fill('#f1f5f9');
      else if (weekend) c.fill = fill(WEEKEND_FILL);
    });
    for (let col = 1; col <= columns; col++) row.getCell(col).border = BORDER;
    if (weekend) [1, 2].forEach((col) => (row.getCell(col).fill = fill(WEEKEND_FILL)));
    row.height = Math.max(18, lines * 15);
  });
  finishTable(ws, columns, 3, [12, 12, ...rows.map(() => 24)], 2);
}

function listSheet(wb: ExcelJS.Workbook, data: ExportData) {
  const ws = wb.addWorksheet('Αναθέσεις');
  const headers = ['Ημερομηνία', 'Ημέρα', 'Υπηρεσία', 'Έναρξη', 'Λήξη', 'Στρατιώτης', 'ΑΜ', 'Βαθμός', 'Προέλευση', 'Κλειδωμένη', 'Σημειώσεις'];
  headerRow(ws, headers);
  data.rows.forEach((r, i) => {
    const row = ws.getRow(2 + i);
    row.values = [excelDate(r.date), formatDateEl(r.date, 'EEE'), r.dutyName, r.start, r.end, r.soldierName, r.militaryId, r.rank, SOURCE_LABEL[r.source], yesNo(r.locked), r.notes];
    row.getCell(1).numFmt = 'dd/mm/yyyy';
    row.getCell(3).fill = fill(tint(r.color, 0.7));
    row.eachCell({ includeEmpty: true }, (c) => (c.border = BORDER));
  });
  finishTable(ws, headers.length, 1, [12, 7, 24, 8, 8, 26, 10, 10, 14, 11, 30]);
}

function perSoldierSheet(wb: ExcelJS.Workbook, data: ExportData) {
  const ws = wb.addWorksheet('Ανά στρατιώτη');
  const headers = ['Στρατιώτης', 'Βαθμός', 'Τμήμα', 'Σύνολο', 'Δίκαιο μερίδιο', 'Δύσκολες', 'Εύκολες', 'Νυχτερινές', 'Σαββατοκύριακο', 'Ώρες', 'Διαθέσιμες ημέρες', 'Δικαιοσύνη (0-100)', 'Επεξήγηση'];
  headerRow(ws, headers);
  data.report.forEach((r, i) => {
    const row = ws.getRow(2 + i);
    row.values = [r.name, r.rank, r.department, r.total, Math.round(r.expectedTotal * 10) / 10, r.difficult, r.easy, r.night, r.weekend, Math.round(r.hours * 10) / 10, `${r.availableDays}/${r.periodDays}`, r.score, r.explanations.join(' ')];
    row.eachCell({ includeEmpty: true }, (c) => (c.border = BORDER));
    row.getCell(13).alignment = { wrapText: true, vertical: 'top' };
  });
  const last = 1 + data.report.length;
  if (data.report.length) {
    // Score: red (unfair) → yellow → green (fair share). Totals: darker = more duties.
    ws.addConditionalFormatting({
      ref: `L2:L${last}`,
      rules: [{ type: 'colorScale', priority: 1, cfvo: [{ type: 'num', value: 0 }, { type: 'num', value: 70 }, { type: 'num', value: 100 }], color: [{ argb: 'FFF8696B' }, { argb: 'FFFFEB84' }, { argb: 'FF63BE7B' }] }],
    });
    ws.addConditionalFormatting({
      ref: `D2:D${last}`,
      rules: [{ type: 'colorScale', priority: 2, cfvo: [{ type: 'min' }, { type: 'max' }], color: [{ argb: 'FFFFFFFF' }, { argb: 'FFF4A261' }] }],
    });
  }
  finishTable(ws, headers.length, 1, [26, 10, 14, 9, 13, 10, 9, 11, 15, 8, 16, 17, 60], 1);
}

function soldiersSheet(wb: ExcelJS.Workbook, data: ExportData) {
  const ws = wb.addWorksheet('Στρατιώτες');
  const headers = templateHeaders('soldiers');
  headerRow(ws, headers);
  data.soldiers.forEach((s, i) => {
    const row = ws.getRow(2 + i);
    row.values = [
      s.fullName,
      s.militaryId,
      s.rank,
      s.specialty,
      s.department,
      s.status === 'active' ? 'ενεργός' : 'ανενεργός',
      s.qualificationIds.map((id) => data.qualificationNames.get(id)).filter(Boolean).join(', '),
      yesNo(s.restrictions.noNight),
      yesNo(s.restrictions.noWeekend),
      s.restrictions.maxPerWeek ?? '',
      s.notes,
    ];
    row.eachCell({ includeEmpty: true }, (c) => (c.border = BORDER));
  });
  finishTable(ws, headers.length, 1, [26, 12, 10, 16, 16, 12, 26, 12, 14, 14, 30], 1);
}

function dutiesSheet(wb: ExcelJS.Workbook, data: ExportData) {
  const ws = wb.addWorksheet('Υπηρεσίες');
  const headers = templateHeaders('duties');
  headerRow(ws, headers);
  data.duties.forEach((d, i) => {
    const row = ws.getRow(2 + i);
    row.values = [d.name, d.category, d.startTime, d.endTime, d.requiredPersonnel, d.difficulty, d.importance, yesNo(d.isNight), yesNo(d.isWeekend), d.minRestBeforeHours, d.minRestAfterHours, describeRecurrence(d.recurrence), d.color, yesNo(d.isActive), d.description];
    row.eachCell({ includeEmpty: true }, (c) => (c.border = BORDER));
    const color = row.getCell(13);
    color.fill = fill(d.color);
    color.font = { color: { argb: argb(contrastText(d.color)) } };
  });
  finishTable(ws, headers.length, 1, [24, 14, 12, 12, 8, 13, 13, 11, 22, 18, 18, 20, 10, 9, 30], 1);
}

const BUILDERS: Record<ExcelSheet, (wb: ExcelJS.Workbook, data: ExportData) => void> = {
  schedule: scheduleSheet,
  list: listSheet,
  perSoldier: perSoldierSheet,
  soldiers: soldiersSheet,
  duties: dutiesSheet,
};

/** A styled .xlsx with the chosen sheets, in the order of EXCEL_SHEETS. */
export async function buildExcel(data: ExportData, sheets: ExcelSheet[]): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Πρόγραμμα Υπηρεσιών';
  wb.created = new Date(data.generatedAt);
  for (const { value } of EXCEL_SHEETS) if (sheets.includes(value)) BUILDERS[value](wb, data);
  const buffer = await wb.xlsx.writeBuffer();
  return new Uint8Array(buffer as ArrayBuffer);
}
