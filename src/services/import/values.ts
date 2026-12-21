/**
 * Cell value parsing for imports. Cells arrive as string | number | boolean |
 * null (dates already turned into "YYYY-MM-DD" text by the workbook reader).
 * Every parser accepts the forms people actually type in Greek spreadsheets.
 */

export type Cell = string | number | boolean | null;

export type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };

const ok = <T>(value: T): Parsed<T> => ({ ok: true, value });
const fail = <T>(error: string): Parsed<T> => ({ ok: false, error });

/** Lower case, no accents, final sigma folded, punctuation collapsed to single spaces. */
export function norm(v: unknown): string {
  return String(v ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/ς/g, 'σ')
    .replace(/[^\p{L}\p{N}#]+/gu, ' ')
    .trim();
}

export function isBlank(c: Cell | undefined): boolean {
  return c === null || c === undefined || (typeof c === 'string' && c.trim() === '');
}

/** Cell as trimmed text. 12.0 → "12", true → "ναι". */
export function text(c: Cell | undefined): string {
  if (c === null || c === undefined) return '';
  if (typeof c === 'boolean') return c ? 'ναι' : 'όχι';
  if (typeof c === 'number') return String(c);
  return c.trim();
}

const TRUE_WORDS = new Set(['ναι', 'ν', 'yes', 'y', 'true', '1', 'x', '✓', '✔', 'ok', 'nai', 'ισχυει', 'ενεργη', 'ενεργοσ', 'ενεργο']);
const FALSE_WORDS = new Set(['οχι', 'ο', 'no', 'n', 'false', '0', '-', 'ochi', 'oxi', 'ανενεργη', 'ανενεργοσ', 'ανενεργο']);

export function parseBool(c: Cell): Parsed<boolean> {
  if (typeof c === 'boolean') return ok(c);
  if (typeof c === 'number') return c === 1 || c === 0 ? ok(c === 1) : fail('Αναμένεται ναι ή όχι');
  const raw = text(c);
  if (raw === '✓' || raw === '✔') return ok(true);
  const t = norm(raw);
  if (TRUE_WORDS.has(t)) return ok(true);
  if (FALSE_WORDS.has(t) || raw === '-') return ok(false);
  return fail(`Αναμένεται ναι ή όχι («${raw}»)`);
}

export function parseIntIn(c: Cell, min: number, max: number): Parsed<number> {
  const raw = text(c).replace(',', '.');
  const n = typeof c === 'number' ? c : Number(raw);
  if (!Number.isFinite(n) || !Number.isInteger(n)) return fail(`Αναμένεται ακέραιος αριθμός («${text(c)}»)`);
  if (n < min || n > max) return fail(`Αναμένεται αριθμός ${min}–${max} («${n}»)`);
  return ok(n);
}

export function parseNumberIn(c: Cell, min: number, max: number): Parsed<number> {
  const n = typeof c === 'number' ? c : Number(text(c).replace(',', '.'));
  if (!Number.isFinite(n)) return fail(`Αναμένεται αριθμός («${text(c)}»)`);
  if (n < min || n > max) return fail(`Αναμένεται αριθμός ${min}–${max} («${n}»)`);
  return ok(n);
}

const pad = (n: number) => String(n).padStart(2, '0');

function hm(h: number, m: number): Parsed<string> {
  if (h === 24 && m === 0) return ok('00:00');
  if (h < 0 || h > 23 || m < 0 || m > 59) return fail('Μη έγκυρη ώρα');
  return ok(`${pad(h)}:${pad(m)}`);
}

/** "8:00", "08.30", "0830", "8", "08:00:00", Excel day fractions (0.5 = 12:00). */
export function parseTime(c: Cell): Parsed<string> {
  if (typeof c === 'number') {
    if (c >= 0 && c < 1) {
      const minutes = Math.round(c * 24 * 60) % (24 * 60);
      return hm(Math.floor(minutes / 60), minutes % 60);
    }
    if (Number.isInteger(c) && c >= 0 && c <= 24) return hm(c, 0);
    if (Number.isInteger(c) && c >= 100 && c <= 2400) return hm(Math.floor(c / 100), c % 100);
    return fail(`Μη έγκυρη ώρα («${c}»)`);
  }
  const raw = text(c);
  let m = /^(\d{1,2})[:.](\d{2})(?:[:.]\d{2})?$/.exec(raw);
  if (m) return hm(Number(m[1]), Number(m[2]));
  m = /^(\d{1,2})$/.exec(raw);
  if (m) return hm(Number(m[1]), 0);
  m = /^(\d{2})(\d{2})$/.exec(raw);
  if (m) return hm(Number(m[1]), Number(m[2]));
  return fail(`Μη έγκυρη ώρα («${raw}»), π.χ. 08:00`);
}

/** "08:00-16:00", "22:00 – 06:00", "8 έως 16". Equal times = a 24-hour duty. */
export function parseTimeRange(c: Cell): Parsed<{ start: string; end: string }> {
  const raw = text(c);
  const parts = raw.split(/\s*(?:-|–|—|έως|εως|to)\s*/i).filter(Boolean);
  if (parts.length !== 2) return fail(`Μη έγκυρο ωράριο («${raw}»), π.χ. 08:00-16:00`);
  const s = parseTime(parts[0]);
  const e = parseTime(parts[1]);
  if (!s.ok) return s;
  if (!e.ok) return e;
  return ok({ start: s.value, end: e.value });
}

function validDate(y: number, m: number, d: number): Parsed<string> {
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return fail('Μη υπαρκτή ημερομηνία');
  return ok(`${y}-${pad(m)}-${pad(d)}`);
}

/** Excel serial day number → "YYYY-MM-DD" (1900 date system). */
export function excelSerialToIso(serial: number): string {
  const ms = Math.round((serial - 25569) * 86400000);
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

/**
 * "2026-01-05", "5/1/2026", "05-01-26", "5.1.2026" (day first, Greek order),
 * with an optional time after the date; Excel serial numbers.
 */
export function parseDate(c: Cell): Parsed<string> {
  if (typeof c === 'number') {
    if (c > 20000 && c < 80000) return ok(excelSerialToIso(Math.floor(c)));
    return fail(`Μη έγκυρη ημερομηνία («${c}»)`);
  }
  const raw = text(c).replace(/^[^\d]+/, '');
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T].*)?$/.exec(raw);
  if (m) return validDate(Number(m[1]), Number(m[2]), Number(m[3]));
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})(?:\s.*)?$/.exec(raw);
  if (m) {
    const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    return validDate(y, Number(m[2]), Number(m[1]));
  }
  return fail(`Μη έγκυρη ημερομηνία («${text(c)}»), π.χ. 05/01/2026`);
}

const DAY_PREFIX: [string, number][] = [
  ['κυρ', 0], ['δευ', 1], ['τρι', 2], ['τετ', 3], ['πεμ', 4], ['παρ', 5], ['σαβ', 6],
  ['sun', 0], ['mon', 1], ['tue', 2], ['wed', 3], ['thu', 4], ['fri', 5], ['sat', 6],
];
/** Monday-first order, used to expand ranges such as "Δευ-Παρ". */
const WEEK = [1, 2, 3, 4, 5, 6, 0];

function dayOf(token: string): number | null {
  const t = norm(token);
  for (const [p, d] of DAY_PREFIX) if (t.startsWith(p)) return d;
  return null;
}

/** "καθημερινά" → 'daily'; "Δευ-Παρ", "Δευτέρα, Τετάρτη", "Σαββατοκύριακο" → weekday numbers (0 = Κυριακή). */
export function parseWeekdays(c: Cell): Parsed<'daily' | number[]> {
  const raw = text(c);
  const t = norm(raw);
  if (['καθημερινα', 'καθε μερα', 'καθε ημερα', 'ολεσ', 'ολεσ οι ημερεσ', 'daily', 'every day', 'all'].includes(t)) return ok('daily');
  if (['εργασιμεσ', 'καθημερινεσ', 'weekdays'].includes(t)) return ok([1, 2, 3, 4, 5]);
  if (['σαββατοκυριακο', 'σκ', 'σ κ', 'weekend'].includes(t)) return ok([6, 0]);
  const days = new Set<number>();
  for (const part of raw.split(/[,;/+\n]|\s+και\s+/)) {
    const p = part.trim();
    if (!p) continue;
    const range = p.split(/\s*(?:-|–|—|έως|εως)\s*/);
    if (range.length === 2) {
      const a = dayOf(range[0]);
      const b = dayOf(range[1]);
      if (a === null || b === null) return fail(`Άγνωστη ημέρα («${p}»)`);
      const i = WEEK.indexOf(a);
      const j = WEEK.indexOf(b);
      if (i > j) return fail(`Μη έγκυρο εύρος ημερών («${p}»)`);
      for (let k = i; k <= j; k++) days.add(WEEK[k]);
    } else {
      const d = dayOf(p);
      if (d === null) return fail(`Άγνωστη ημέρα («${p}»)`);
      days.add(d);
    }
  }
  if (!days.size) return fail('Δεν βρέθηκαν ημέρες');
  return days.size === 7 ? ok('daily') : ok(WEEK.filter((d) => days.has(d)));
}

export function parseColor(c: Cell): Parsed<string> {
  const raw = text(c).toLowerCase();
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/.exec(raw);
  if (!m) return fail(`Μη έγκυρο χρώμα («${text(c)}»), π.χ. #2563eb`);
  const hex = m[1].length === 3 ? m[1].split('').map((x) => x + x).join('') : m[1];
  return ok(`#${hex}`);
}

/** Splits a list cell: "Οδηγός, Ασυρματιστής; Πρώτες βοήθειες". */
export function splitList(c: Cell): string[] {
  return text(c)
    .split(/[,;\n/]/)
    .map((s) => s.trim())
    .filter(Boolean);
}
