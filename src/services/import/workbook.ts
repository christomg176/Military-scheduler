import * as XLSX from 'xlsx';
import { excelSerialToIso, type Cell } from './values';

export interface SheetData {
  name: string;
  /** Rows of cells, padded to the same width; trailing empty rows removed. */
  rows: Cell[][];
}

export interface WorkbookData {
  fileName: string;
  sheets: SheetData[];
}

export const ACCEPTED_FILES = '.xlsx,.xls,.xlsm,.csv';

const pad = (n: number) => String(n).padStart(2, '0');

/** Excel date/time cell → text: "YYYY-MM-DD", "HH:mm" or "YYYY-MM-DD HH:mm". */
function dateCellText(serial: number): string {
  const whole = Math.floor(serial);
  const minutes = Math.round((serial - whole) * 24 * 60) % (24 * 60);
  const time = `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
  if (whole === 0) return time;
  const date = excelSerialToIso(whole);
  return minutes === 0 ? date : `${date} ${time}`;
}

function cellValue(cell: XLSX.CellObject | undefined): Cell {
  if (!cell || cell.v === undefined || cell.v === null) return null;
  if (cell.t === 'e') return null;
  if (cell.t === 'n' && typeof cell.v === 'number' && cell.z && XLSX.SSF.is_date(cell.z)) return dateCellText(cell.v);
  if (cell.t === 'd' && cell.v instanceof Date) {
    const d = cell.v;
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }
  if (typeof cell.v === 'string') return cell.v.trim() === '' ? null : cell.v.trim();
  if (typeof cell.v === 'number' || typeof cell.v === 'boolean') return cell.v;
  return String(cell.v);
}

function sheetRows(ws: XLSX.WorkSheet): Cell[][] {
  const ref = ws['!ref'];
  if (!ref) return [];
  const range = XLSX.utils.decode_range(ref);
  const rows: Cell[][] = [];
  for (let r = range.s.r; r <= range.e.r; r++) {
    const row: Cell[] = [];
    for (let c = range.s.c; c <= range.e.c; c++) row.push(cellValue(ws[XLSX.utils.encode_cell({ r, c })] as XLSX.CellObject | undefined));
    rows.push(row);
  }
  while (rows.length && rows[rows.length - 1].every((c) => c === null)) rows.pop();
  // Drop empty columns on the right.
  let width = 0;
  for (const row of rows) for (let c = row.length - 1; c >= width; c--) if (row[c] !== null) width = c + 1;
  return rows.map((row) => row.slice(0, width));
}

/** CSV bytes → text: UTF-8 (with or without BOM), else Windows-1253 (Greek Excel). */
export function decodeCsv(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^\uFEFF/, '');
  } catch {
    return new TextDecoder('windows-1253').decode(bytes);
  }
}

/** Reads xlsx / xls / csv bytes. Nothing leaves the device. */
export function readWorkbook(data: ArrayBuffer | Uint8Array, fileName: string): WorkbookData {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  const isCsv = /\.(csv|txt)$/i.test(fileName);
  const wb = isCsv
    ? // raw: keep text as typed, so "05/01/2026" is not read as a US date.
      XLSX.read(decodeCsv(bytes), { type: 'string', raw: true })
    : XLSX.read(bytes, { type: 'array', cellNF: true, cellDates: false });
  const sheets = wb.SheetNames.map((name) => ({ name, rows: sheetRows(wb.Sheets[name]) })).filter((s) => s.rows.length > 0);
  return { fileName, sheets };
}
