import * as XLSX from 'xlsx';
import { describe, expect, it } from 'vitest';
import { autoMap, detectHeaderRow, detectKind } from '../entities';
import { parseBool, parseColor, parseDate, parseIntIn, parseTime, parseTimeRange, parseWeekdays, norm, splitList } from '../values';
import { decodeCsv, readWorkbook } from '../workbook';

const value = <T>(p: { ok: true; value: T } | { ok: false; error: string }) => (p.ok ? p.value : `ERR ${p.error}`);

describe('cell values', () => {
  it('normalises Greek text for matching', () => {
    expect(norm('  Ονοματεπώνυμο ')).toBe('ονοματεπωνυμο');
    expect(norm('ΒΑΘΜΌΣ')).toBe('βαθμοσ');
    expect(norm('Α.Μ.')).toBe('α μ');
  });

  it('reads dates in Greek and ISO order, with Excel serials', () => {
    expect(value(parseDate('2026-01-05'))).toBe('2026-01-05');
    expect(value(parseDate('5/1/2026'))).toBe('2026-01-05');
    expect(value(parseDate('05.01.26'))).toBe('2026-01-05');
    expect(value(parseDate('Δευ 05/01/2026'))).toBe('2026-01-05');
    expect(value(parseDate('2026-01-05 08:00'))).toBe('2026-01-05');
    expect(value(parseDate(46027))).toBe('2026-01-05');
    expect(parseDate('31/02/2026').ok).toBe(false);
    expect(parseDate('αύριο').ok).toBe(false);
  });

  it('reads times and time ranges', () => {
    expect(value(parseTime('8:00'))).toBe('08:00');
    expect(value(parseTime('08.30'))).toBe('08:30');
    expect(value(parseTime('2200'))).toBe('22:00');
    expect(value(parseTime(6))).toBe('06:00');
    expect(value(parseTime(0.75))).toBe('18:00');
    expect(value(parseTime('24:00'))).toBe('00:00');
    expect(parseTime('25:00').ok).toBe(false);
    expect(value(parseTimeRange('22:00 – 06:00'))).toEqual({ start: '22:00', end: '06:00' });
    expect(value(parseTimeRange('8 έως 16'))).toEqual({ start: '08:00', end: '16:00' });
    expect(parseTimeRange('08:00').ok).toBe(false);
  });

  it('reads yes/no, numbers, colours and lists', () => {
    expect(value(parseBool('Ναι'))).toBe(true);
    expect(value(parseBool('ΟΧΙ'))).toBe(false);
    expect(value(parseBool('x'))).toBe(true);
    expect(value(parseBool(0))).toBe(false);
    expect(parseBool('ίσως').ok).toBe(false);
    expect(value(parseIntIn('3', 1, 5))).toBe(3);
    expect(parseIntIn('7', 1, 5).ok).toBe(false);
    expect(parseIntIn('2.5', 1, 5).ok).toBe(false);
    expect(value(parseColor('#ABC'))).toBe('#aabbcc');
    expect(value(parseColor('2563eb'))).toBe('#2563eb');
    expect(splitList('Οδηγός, Ασυρματιστής; Πρώτες βοήθειες')).toEqual(['Οδηγός', 'Ασυρματιστής', 'Πρώτες βοήθειες']);
  });

  it('reads weekday lists', () => {
    expect(value(parseWeekdays('Καθημερινά'))).toBe('daily');
    expect(value(parseWeekdays('Δευ-Παρ'))).toEqual([1, 2, 3, 4, 5]);
    expect(value(parseWeekdays('Δευτέρα, Τετάρτη και Κυριακή'))).toEqual([1, 3, 0]);
    expect(value(parseWeekdays('Σαββατοκύριακο'))).toEqual([6, 0]);
    expect(value(parseWeekdays('Δευ-Κυρ'))).toBe('daily');
    expect(parseWeekdays('Μπλε').ok).toBe(false);
  });
});

describe('column mapping', () => {
  it('maps Greek and English headers regardless of case and accents', () => {
    expect(autoMap('soldiers', ['ΟΝΟΜΑΤΕΠΩΝΥΜΟ', 'Α.Μ.', 'βαθμος', 'Λόχος', 'Κάτι άλλο'])).toEqual(['fullName', 'militaryId', 'rank', 'department', null]);
    expect(autoMap('duties', ['Duty', 'Start time', 'End time', 'Ώρα έναρξης (ΩΩ:ΛΛ)'])).toEqual(['name', 'startTime', 'endTime', null]);
  });

  it('guesses what a sheet holds and where its header is', () => {
    expect(detectKind(['Ονοματεπώνυμο', 'Βαθμός', 'Τμήμα'], 'Φύλλο1')).toBe('soldiers');
    expect(detectKind(['Ημερομηνία', 'Υπηρεσία', 'Στρατιώτης', 'ΑΜ'], 'Φύλλο1')).toBe('assignments');
    expect(detectKind(['Στρατιώτης', 'Ημερομηνία', 'Χαρακτηρισμός'], 'Φύλλο1')).toBe('exits');
    expect(detectKind(['Στρατιώτης', 'Τύπος', 'Από', 'Έως'], 'Φύλλο1')).toBe('availability');
    expect(detectKind(['Όνομα', 'Ωράριο', 'Άτομα'], 'Υπηρεσίες')).toBe('duties');
    const rows = [['Κατάσταση προσωπικού', null], [null, null], ['Ονοματεπώνυμο', 'Βαθμός'], ['Α', 'Στρ.']];
    expect(detectHeaderRow(rows)).toBe(2);
  });
});

describe('workbook reading', () => {
  it('reads xlsx sheets, turning date cells into dates', () => {
    const ws = XLSX.utils.aoa_to_sheet([['Ημερομηνία', 'Ώρα', 'Όνομα'], [new Date(2026, 0, 5), 0.25, 'Άλφα']], { cellDates: true });
    ws.B2.z = 'hh:mm';
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Δοκιμή');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([]), 'Κενό');
    const bytes = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
    const data = readWorkbook(bytes, 'test.xlsx');
    expect(data.sheets.map((s) => s.name)).toEqual(['Δοκιμή']);
    expect(data.sheets[0].rows[1]).toEqual(['2026-01-05', '06:00', 'Άλφα']);
  });

  it('reads UTF-8 and Windows-1253 CSV, keeping day-first dates as typed', () => {
    const utf8 = new TextEncoder().encode('\uFEFFΌνομα;Ημερομηνία\nΆλφα;05/01/2026\n');
    expect(readWorkbook(utf8, 'a.csv').sheets[0].rows).toEqual([['Όνομα', 'Ημερομηνία'], ['Άλφα', '05/01/2026']]);
    // "Όνομα;Βαθμός\nΆλφα;Στρ." in Windows-1253.
    const greek: Record<string, number> = { Ό: 0xbc, Ά: 0xa2, ό: 0xfc };
    const enc = (s: string) => [...s].map((ch) => greek[ch] ?? (ch >= 'Α' && ch <= 'Ω' ? ch.charCodeAt(0) - 0x391 + 0xc1 : ch >= 'α' && ch <= 'ω' ? ch.charCodeAt(0) - 0x3b1 + 0xe1 : ch.charCodeAt(0)));
    const bytes = new Uint8Array(enc('Όνομα;Βαθμός\nΆλφα;Στρ.\n'));
    expect(decodeCsv(bytes)).toBe('Όνομα;Βαθμός\nΆλφα;Στρ.\n');
    expect(readWorkbook(bytes, 'b.csv').sheets[0].rows[1]).toEqual(['Άλφα', 'Στρ.']);
  });
});
