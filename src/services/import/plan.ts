import { logActivity } from '../../db/activity';
import { describeRecurrence, emptyDutyInput, toDutyInput } from '../../db/repositories/duties';
import { emptySoldierInput, toSoldierInput } from '../../db/repositories/soldiers';
import type { SchedulerDB } from '../../db/schema';
import { dutyOccursOn, overlapsNight } from '../../engine/slots';
import { el } from '../../i18n/el';
import { addDaysIso, assignmentDays, formatDateEl } from '../../lib/dates';
import { DUTY_COLORS } from '../../lib/dutyFormat';
import { newId, nowIso } from '../../lib/ids';
import {
  dutyInputSchema,
  soldierInputSchema,
  type Assignment,
  type Availability,
  type AvailabilityType,
  type Duty,
  type DutyInput,
  type ExitRecord,
  type ExitStatus,
  type Qualification,
  type Soldier,
  type SoldierInput,
} from '../../validation/schemas';
import { draftAssignment, finalizedDays } from '../editing';
import { loadSchedulingRules } from '../scheduling';
import { kindDef, type ImportKind, type Mapping } from './entities';
import { isBlank, norm, parseBool, parseColor, parseDate, parseIntIn, parseNumberIn, parseTime, parseTimeRange, parseWeekdays, splitList, text, type Cell, type Parsed } from './values';

export type ImportMode = 'add' | 'update' | 'merge';

export const IMPORT_MODES: { value: ImportMode; label: string; help: string }[] = [
  { value: 'add', label: 'Μόνο νέες εγγραφές', help: 'Προστίθενται όσες δεν υπάρχουν. Οι υπάρχουσες μένουν όπως είναι.' },
  { value: 'update', label: 'Ενημέρωση', help: 'Προστίθενται οι νέες και οι υπάρχουσες παίρνουν τις τιμές του αρχείου (κενό κελί = κενό πεδίο).' },
  { value: 'merge', label: 'Συγχώνευση', help: 'Προστίθενται οι νέες και στις υπάρχουσες συμπληρώνονται μόνο τα κενά πεδία.' },
];

export interface ImportRequest {
  kind: ImportKind;
  fileName: string;
  /** Data rows (the header row excluded). */
  rows: Cell[][];
  mapping: Mapping;
  mode: ImportMode;
  /** Spreadsheet row number of rows[0], for messages. */
  firstRowNumber: number;
}

export type RowAction = 'create' | 'update' | 'skip' | 'error';

export interface PlannedRow {
  /** Spreadsheet row number. */
  row: number;
  label: string;
  action: RowAction;
  errors: string[];
  warnings: string[];
  /** For updates: "Βαθμός: Στρ. → Δνέας". */
  changes: string[];
  /** Why a row is skipped. */
  note?: string;
}

interface Ops {
  soldiers: Soldier[];
  qualifications: Qualification[];
  duties: Duty[];
  assignments: Assignment[];
  availability: Availability[];
  exits: ExitRecord[];
  /** Stale exit records (soft-deleted) sharing a soldier/day with a written one. */
  deleteExitIds: string[];
}

export interface ImportPlan {
  kind: ImportKind;
  mode: ImportMode;
  rows: PlannedRow[];
  counts: Record<RowAction, number>;
  /** Qualifications that the import creates. */
  newQualifications: string[];
  /** Affected days, for the follow-up conflict check (assignments, availability, exits). */
  dateRange: { from: string; to: string } | null;
  ops: Ops;
}

// ---------- helpers ----------

const ok = <T>(value: T): Parsed<T> => ({ ok: true, value });
const fail = <T>(error: string): Parsed<T> => ({ ok: false, error });

function show(v: unknown): string {
  if (v === null || v === undefined || v === '') return '—';
  if (typeof v === 'boolean') return v ? 'ναι' : 'όχι';
  if (Array.isArray(v)) return v.length ? v.join(', ') : '—';
  return String(v);
}

const isEmptyValue = (v: unknown) => v === null || v === undefined || v === '' || v === false || (Array.isArray(v) && v.length === 0);

/** One editable field: how to parse a cell and where the value goes. */
interface Spec<I> {
  key: string;
  label: string;
  parse: (c: Cell) => Parsed<unknown>;
  get: (i: I) => unknown;
  set: (i: I, v: unknown) => void;
  /** Value a blank cell writes in update mode. */
  empty: unknown;
  /** Never cleared by a blank cell. */
  required?: boolean;
  /** Text for change lists; defaults to show(get()). */
  display?: (i: I) => string;
  /** Leave out of change lists (another spec shows the same thing). */
  noDiff?: boolean;
}

/**
 * Builds the record a row describes. create: defaults + the row; update: the
 * row's values (blank = cleared); merge: only fields that are empty now.
 */
function buildInput<I>(specs: Spec<I>[], cells: Map<string, Cell>, base: I, existing: boolean, mode: ImportMode): { input: I; errors: string[]; changes: string[] } {
  const input = structuredClone(base);
  const errors: string[] = [];
  for (const spec of specs) {
    if (!cells.has(spec.key)) continue;
    const c = cells.get(spec.key)!;
    if (isBlank(c)) {
      if (existing && mode === 'update' && !spec.required) spec.set(input, structuredClone(spec.empty));
      continue;
    }
    const p = spec.parse(c);
    if (!p.ok) {
      errors.push(`${spec.label}: ${p.error}`);
      continue;
    }
    if (existing && mode === 'merge' && !isEmptyValue(spec.get(base))) continue;
    // The matching name typed in other case/accents keeps the saved spelling.
    if (existing && spec.required && typeof p.value === 'string' && norm(p.value) === norm(spec.get(base))) continue;
    spec.set(input, p.value);
  }
  const changes: string[] = [];
  if (existing) {
    for (const spec of specs) {
      if (spec.noDiff || JSON.stringify(spec.get(base)) === JSON.stringify(spec.get(input))) continue;
      const fmt = spec.display ?? ((i: I) => show(spec.get(i)));
      changes.push(`${spec.label}: ${fmt(base)} → ${fmt(input)}`);
    }
  }
  return { input, errors, changes };
}

function zodErrors(issues: { path: PropertyKey[]; message: string }[]): string[] {
  return issues.map((i) => i.message);
}

/** Row cells by field key, from the column mapping. */
function rowCells(row: Cell[], mapping: Mapping): Map<string, Cell> {
  const out = new Map<string, Cell>();
  mapping.forEach((key, col) => {
    if (key) out.set(key, row[col] ?? null);
  });
  return out;
}

class SoldierFinder {
  private byName = new Map<string, Soldier[]>();
  private byMil = new Map<string, Soldier[]>();
  constructor(soldiers: Soldier[]) {
    // Live soldiers first, so they win over deleted ones with the same name.
    const sorted = [...soldiers].sort((a, b) => Number(!!a.deletedAt) - Number(!!b.deletedAt));
    for (const s of sorted) {
      const push = (m: Map<string, Soldier[]>, k: string) => k && m.set(k, [...(m.get(k) ?? []), s]);
      push(this.byName, norm(s.fullName));
      push(this.byMil, norm(s.militaryId));
    }
  }

  find(name: Cell | undefined, militaryId: Cell | undefined, allowDeleted: boolean): Parsed<Soldier> {
    const pick = (list: Soldier[] | undefined) => (list ?? []).filter((s) => allowDeleted || !s.deletedAt);
    if (!isBlank(militaryId ?? null)) {
      const hits = pick(this.byMil.get(norm(militaryId)));
      if (hits.length) return ok(hits.find((s) => !s.deletedAt) ?? hits[0]);
      if (isBlank(name ?? null)) return fail(`Δεν βρέθηκε στρατιώτης με αριθμό μητρώου «${text(militaryId)}».`);
    }
    if (isBlank(name ?? null)) return fail('Λείπει ο στρατιώτης.');
    const hits = pick(this.byName.get(norm(name)));
    const live = hits.filter((s) => !s.deletedAt);
    if (live.length > 1) return fail(`Υπάρχουν ${live.length} στρατιώτες με το όνομα «${text(name)}»· προσθέστε στήλη αριθμού μητρώου.`);
    if (live.length === 1) return ok(live[0]);
    if (hits.length) return ok(hits[0]);
    return fail(`Άγνωστος στρατιώτης «${text(name)}». Προσθέστε τον πρώτα (ή εισάγετε πρώτα το φύλλο στρατιωτών).`);
  }
}

const AVAILABILITY_WORDS: [string, AvailabilityType][] = [
  ['μη διαθεσ', 'unavailable'],
  ['unavailable', 'unavailable'],
  ['κωλυμα', 'unavailable'],
  ['περιορισ', 'restricted'],
  ['restricted', 'restricted'],
  ['αναρρωτ', 'medical'],
  ['ασθεν', 'medical'],
  ['ιατρ', 'medical'],
  ['medical', 'medical'],
  ['sick', 'medical'],
  ['αλλ', 'other'],
  ['other', 'other'],
  ['απουσ', 'absence'],
  ['absence', 'absence'],
  ['αδει', 'leave'],
  ['leave', 'leave'],
];

export function parseAvailabilityType(c: Cell): Parsed<AvailabilityType> {
  const t = norm(c);
  for (const [word, type] of AVAILABILITY_WORDS) if (t.includes(word)) return ok(type);
  return fail(`Άγνωστος τύπος («${text(c)}»): άδεια, αναρρωτική, απουσία, μη διαθέσιμος, περιορισμός ή άλλο`);
}

export function parseExitStatus(c: Cell): Parsed<ExitStatus> {
  const t = norm(c);
  if (['ε', 'e', 'εξοδουχοσ', 'εξοδοσ', 'εξοδο', 'exit'].includes(t)) return ok('exit');
  if (['α', 'a', 'αδειουχοσ', 'αδεια', 'stay', 'leave'].includes(t)) return ok('stay');
  return fail(`Άγνωστος χαρακτηρισμός («${text(c)}»): Ε (Εξοδούχος) ή Α (Αδειούχος)`);
}

function emptyOps(): Ops {
  return { soldiers: [], qualifications: [], duties: [], assignments: [], availability: [], exits: [], deleteExitIds: [] };
}

interface KindResult {
  rows: PlannedRow[];
  ops: Ops;
  newQualifications: string[];
  dates: string[];
}

type RowInput = { row: number; cells: Map<string, Cell> };

// ---------- soldiers ----------

async function planSoldiers(database: SchedulerDB, rows: RowInput[], mode: ImportMode): Promise<KindResult> {
  const [soldiers, quals] = await Promise.all([database.soldiers.toArray(), database.qualifications.toArray()]);
  const live = soldiers.filter((s) => !s.deletedAt);
  const ops = emptyOps();
  const qualByName = new Map(quals.filter((q) => !q.deletedAt).map((q) => [norm(q.name), q]));
  const qualName = new Map(quals.map((q) => [q.id, q.name]));
  const newQuals: string[] = [];
  const qualId = (name: string): string => {
    const k = norm(name);
    let q = qualByName.get(k);
    if (!q) {
      const now = nowIso();
      q = { id: newId(), name: name.trim(), description: '', createdAt: now, updatedAt: now, deletedAt: null };
      qualByName.set(k, q);
      qualName.set(q.id, q.name);
      ops.qualifications.push(q);
      newQuals.push(q.name);
    }
    return q.id;
  };

  const specs: Spec<SoldierInput>[] = [
    { key: 'fullName', label: 'Ονοματεπώνυμο', parse: (c) => ok(text(c)), get: (i) => i.fullName, set: (i, v) => (i.fullName = v as string), empty: '', required: true },
    { key: 'militaryId', label: 'Αριθμός μητρώου', parse: (c) => ok(text(c)), get: (i) => i.militaryId, set: (i, v) => (i.militaryId = v as string), empty: '' },
    { key: 'rank', label: 'Βαθμός', parse: (c) => ok(text(c)), get: (i) => i.rank, set: (i, v) => (i.rank = v as string), empty: '' },
    { key: 'specialty', label: 'Ειδικότητα', parse: (c) => ok(text(c)), get: (i) => i.specialty, set: (i, v) => (i.specialty = v as string), empty: '' },
    { key: 'department', label: 'Τμήμα', parse: (c) => ok(text(c)), get: (i) => i.department, set: (i, v) => (i.department = v as string), empty: '' },
    {
      key: 'status',
      label: 'Κατάσταση',
      parse: (c) => {
        const b = parseBool(c);
        return b.ok ? ok(b.value ? 'active' : 'inactive') : fail('Αναμένεται ενεργός ή ανενεργός');
      },
      get: (i) => i.status,
      set: (i, v) => (i.status = v as SoldierInput['status']),
      empty: 'active',
      display: (i) => (i.status === 'active' ? 'ενεργός' : 'ανενεργός'),
    },
    {
      key: 'qualifications',
      label: 'Προσόντα',
      parse: (c) => ok({ names: splitList(c) }),
      get: (i) => i.qualificationIds,
      // Names become ids (new qualifications are created) only when the value is used.
      set: (i, v) => (i.qualificationIds = Array.isArray(v) ? [] : [...new Set((v as { names: string[] }).names.map(qualId))]),
      empty: [],
      display: (i) => show(i.qualificationIds.map((id) => qualName.get(id) ?? id)),
    },
    { key: 'noNight', label: 'Χωρίς νυχτερινές', parse: parseBool, get: (i) => i.restrictions.noNight, set: (i, v) => (i.restrictions.noNight = v as boolean), empty: false },
    { key: 'noWeekend', label: 'Χωρίς Σαββατοκύριακο', parse: parseBool, get: (i) => i.restrictions.noWeekend, set: (i, v) => (i.restrictions.noWeekend = v as boolean), empty: false },
    { key: 'maxPerWeek', label: 'Μέγιστες υπηρεσίες / εβδομάδα', parse: (c) => parseIntIn(c, 1, 7), get: (i) => i.restrictions.maxPerWeek, set: (i, v) => (i.restrictions.maxPerWeek = v as number | null), empty: null },
    { key: 'notes', label: 'Σημειώσεις', parse: (c) => ok(text(c)), get: (i) => i.notes, set: (i, v) => (i.notes = v as string), empty: '' },
  ];

  const byMil = new Map<string, Soldier[]>();
  const byName = new Map<string, Soldier[]>();
  for (const s of live) {
    if (s.militaryId) byMil.set(norm(s.militaryId), [...(byMil.get(norm(s.militaryId)) ?? []), s]);
    byName.set(norm(s.fullName), [...(byName.get(norm(s.fullName)) ?? []), s]);
  }
  const seen = new Map<string, number>();
  const out: PlannedRow[] = [];
  const now = nowIso();

  for (const { row, cells } of rows) {
    // "Επώνυμο" + "Όνομα" stand in for a missing full-name column.
    if (isBlank(cells.get('fullName') ?? null) && (cells.has('lastName') || cells.has('firstName'))) {
      const joined = [text(cells.get('lastName') ?? null), text(cells.get('firstName') ?? null)].filter(Boolean).join(' ');
      cells.set('fullName', joined || null);
    }
    const name = text(cells.get('fullName') ?? null);
    const mil = text(cells.get('militaryId') ?? null);
    const planned: PlannedRow = { row, label: name || '—', action: 'error', errors: [], warnings: [], changes: [] };
    out.push(planned);
    if (!name) {
      planned.errors.push('Λείπει το ονοματεπώνυμο.');
      continue;
    }
    const key = mil ? `m:${norm(mil)}` : `n:${norm(name)}`;
    if (seen.has(key)) {
      planned.errors.push(`Διπλή εγγραφή: ίδιος στρατιώτης με τη γραμμή ${seen.get(key)}.`);
      continue;
    }
    seen.set(key, row);

    const milHits = mil ? (byMil.get(norm(mil)) ?? []) : [];
    const nameHits = byName.get(norm(name)) ?? [];
    const matches = milHits.length ? milHits : nameHits.filter((s) => !mil || !s.militaryId || norm(s.militaryId) === norm(mil));
    if (matches.length > 1) {
      planned.errors.push(`Υπάρχουν ${matches.length} στρατιώτες με το όνομα «${name}»· προσθέστε στήλη αριθμού μητρώου.`);
      continue;
    }
    const existing = matches[0];
    if (existing && mode === 'add') {
      planned.action = 'skip';
      planned.note = 'Υπάρχει ήδη.';
      continue;
    }
    const base = existing ? toSoldierInput(existing) : emptySoldierInput();
    const quals = ops.qualifications.length;
    const { input, errors, changes } = buildInput(specs, cells, base, !!existing, mode);
    const parsed = soldierInputSchema.safeParse(input);
    if (errors.length || !parsed.success) {
      planned.errors.push(...errors, ...(parsed.success ? [] : zodErrors(parsed.error.issues)));
      // Qualifications created for a row that fails are not kept.
      for (const q of ops.qualifications.splice(quals)) {
        qualByName.delete(norm(q.name));
        newQuals.splice(newQuals.indexOf(q.name), 1);
      }
      continue;
    }
    for (const q of ops.qualifications.slice(quals)) planned.warnings.push(`Νέο προσόν: ${q.name}`);
    if (existing) {
      if (!changes.length) {
        planned.action = 'skip';
        planned.note = 'Χωρίς αλλαγές.';
        continue;
      }
      planned.action = 'update';
      planned.changes = changes;
      ops.soldiers.push({ ...existing, ...parsed.data, updatedAt: now });
    } else {
      planned.action = 'create';
      ops.soldiers.push({ ...parsed.data, id: newId(), createdAt: now, updatedAt: now, deletedAt: null });
    }
  }
  return { rows: out, ops, newQualifications: newQuals, dates: [] };
}

// ---------- duties ----------

async function planDuties(database: SchedulerDB, rows: RowInput[], mode: ImportMode): Promise<KindResult> {
  const duties = await database.duties.toArray();
  const live = duties.filter((d) => !d.deletedAt && !d.isTemplate);
  const byName = new Map(live.map((d) => [norm(d.name), d]));
  const ops = emptyOps();
  const now = nowIso();
  let colorIndex = duties.length;

  const textSpec = (key: string, label: string, field: 'name' | 'category' | 'description' | 'notes', required = false): Spec<DutyInput> => ({
    key,
    label,
    parse: (c) => ok(text(c)),
    get: (i) => i[field],
    set: (i, v) => (i[field] = v as string),
    empty: '',
    required,
  });
  const specs: Spec<DutyInput>[] = [
    textSpec('name', 'Όνομα', 'name', true),
    textSpec('category', 'Κατηγορία', 'category'),
    { key: 'startTime', label: 'Ώρα έναρξης', parse: parseTime, get: (i) => i.startTime, set: (i, v) => (i.startTime = v as string), empty: '', required: true },
    { key: 'endTime', label: 'Ώρα λήξης', parse: parseTime, get: (i) => i.endTime, set: (i, v) => (i.endTime = v as string), empty: '', required: true },
    {
      key: 'hours',
      label: 'Ωράριο',
      parse: parseTimeRange,
      get: (i) => `${i.startTime}-${i.endTime}`,
      set: (i, v) => {
        const r = v as { start: string; end: string };
        i.startTime = r.start;
        i.endTime = r.end;
      },
      empty: null,
      required: true,
      noDiff: true,
    },
    { key: 'requiredPersonnel', label: 'Άτομα', parse: (c) => parseIntIn(c, 1, 50), get: (i) => i.requiredPersonnel, set: (i, v) => (i.requiredPersonnel = v as number), empty: 1 },
    { key: 'difficulty', label: 'Δυσκολία', parse: (c) => parseIntIn(c, 1, 5), get: (i) => i.difficulty, set: (i, v) => (i.difficulty = v as number), empty: 3 },
    { key: 'importance', label: 'Σημασία', parse: (c) => parseIntIn(c, 1, 5), get: (i) => i.importance, set: (i, v) => (i.importance = v as number), empty: 3 },
    { key: 'isNight', label: 'Νυχτερινή', parse: parseBool, get: (i) => i.isNight, set: (i, v) => (i.isNight = v as boolean), empty: false },
    { key: 'isWeekend', label: 'Μετρά ως Σαββατοκύριακο', parse: parseBool, get: (i) => i.isWeekend, set: (i, v) => (i.isWeekend = v as boolean), empty: false },
    { key: 'restBefore', label: 'Ανάπαυση πριν', parse: (c) => parseNumberIn(c, 0, 72), get: (i) => i.minRestBeforeHours, set: (i, v) => (i.minRestBeforeHours = v as number), empty: 0 },
    { key: 'restAfter', label: 'Ανάπαυση μετά', parse: (c) => parseNumberIn(c, 0, 72), get: (i) => i.minRestAfterHours, set: (i, v) => (i.minRestAfterHours = v as number), empty: 0 },
    {
      key: 'days',
      label: 'Ημέρες',
      // Weekdays, or a single date ("Μία φορά: 05/01/2026").
      parse: (c) => {
        const w = parseWeekdays(c);
        if (w.ok) return w;
        const d = parseDate(c);
        return d.ok ? ok({ once: d.value }) : w;
      },
      get: (i) => i.recurrence,
      set: (i, v) => (i.recurrence = v === 'daily' ? { kind: 'daily' } : Array.isArray(v) ? { kind: 'weekdays', days: v as number[] } : { kind: 'once', date: (v as { once: string }).once }),
      empty: { kind: 'daily' },
      display: (i) => describeRecurrence(i.recurrence),
    },
    { key: 'color', label: 'Χρώμα', parse: parseColor, get: (i) => i.color, set: (i, v) => (i.color = v as string), empty: '#4f7a5f' },
    { key: 'isActive', label: 'Ενεργή', parse: parseBool, get: (i) => i.isActive, set: (i, v) => (i.isActive = v as boolean), empty: true },
    textSpec('description', 'Περιγραφή', 'description'),
    textSpec('notes', 'Σημειώσεις', 'notes'),
  ];

  const seen = new Map<string, number>();
  const out: PlannedRow[] = [];
  for (const { row, cells } of rows) {
    const name = text(cells.get('name') ?? null);
    const planned: PlannedRow = { row, label: name || '—', action: 'error', errors: [], warnings: [], changes: [] };
    out.push(planned);
    if (!name) {
      planned.errors.push('Λείπει το όνομα της υπηρεσίας.');
      continue;
    }
    const key = norm(name);
    if (seen.has(key)) {
      planned.errors.push(`Διπλή εγγραφή: ίδια υπηρεσία με τη γραμμή ${seen.get(key)}.`);
      continue;
    }
    seen.set(key, row);
    const existing = byName.get(key);
    if (existing && mode === 'add') {
      planned.action = 'skip';
      planned.note = 'Υπάρχει ήδη.';
      continue;
    }
    const base = existing ? toDutyInput(existing) : { ...emptyDutyInput(), startTime: '', endTime: '' };
    const { input, errors, changes } = buildInput(specs, cells, base, !!existing, mode);
    if (!existing) {
      if (!input.startTime || !input.endTime) errors.push('Λείπει το ωράριο (ώρα έναρξης και λήξης).');
      else if (isBlank(cells.get('isNight') ?? null)) input.isNight = overlapsNight(input.startTime, input.endTime);
      if (isBlank(cells.get('color') ?? null)) input.color = DUTY_COLORS[colorIndex++ % DUTY_COLORS.length];
    }
    const parsed = errors.length ? null : dutyInputSchema.safeParse(input);
    if (!parsed || !parsed.success) {
      planned.errors.push(...errors, ...(parsed && !parsed.success ? zodErrors(parsed.error.issues) : []));
      continue;
    }
    if (existing) {
      if (!changes.length) {
        planned.action = 'skip';
        planned.note = 'Χωρίς αλλαγές.';
        continue;
      }
      planned.action = 'update';
      planned.changes = changes;
      ops.duties.push({ ...existing, ...parsed.data, updatedAt: now });
    } else {
      planned.action = 'create';
      ops.duties.push({ ...parsed.data, id: newId(), createdAt: now, updatedAt: now, deletedAt: null });
    }
  }
  return { rows: out, ops, newQualifications: [], dates: [] };
}

// ---------- assignments ----------

async function planAssignments(database: SchedulerDB, rows: RowInput[], mode: ImportMode): Promise<KindResult> {
  const [soldiers, duties] = await Promise.all([database.soldiers.toArray(), database.duties.toArray()]);
  const finder = new SoldierFinder(soldiers);
  const dutyByName = new Map<string, Duty>();
  // Live duties win over deleted ones with the same name.
  for (const d of [...duties].filter((d) => !d.isTemplate).sort((a, b) => Number(!a.deletedAt) - Number(!b.deletedAt))) dutyByName.set(norm(d.name), d);

  const parsedDates = rows.map((r) => parseDate(r.cells.get('date') ?? null));
  const dates = parsedDates.filter((p) => p.ok).map((p) => (p as { value: string }).value).sort();
  const from = dates[0];
  const to = dates[dates.length - 1];
  const [saved, finalized] = from
    ? await Promise.all([database.assignments.where('date').between(from, to, true, true).filter((a) => !a.deletedAt).toArray(), finalizedDays(database, from, to)])
    : [[], new Set<string>()];
  const bySlotSoldier = new Map(saved.map((a) => [`${a.dutyId}|${a.date}|${a.soldierId}`, a]));
  const perSlot = new Map<string, number>();
  for (const a of saved) perSlot.set(`${a.dutyId}|${a.date}`, (perSlot.get(`${a.dutyId}|${a.date}`) ?? 0) + 1);

  const ops = emptyOps();
  const now = nowIso();
  const seen = new Map<string, number>();
  const out: PlannedRow[] = [];
  rows.forEach(({ row, cells }, idx) => {
    const dateP = parsedDates[idx];
    const dutyCell = cells.get('duty') ?? null;
    const soldierP = finder.find(cells.get('soldier'), cells.get('militaryId'), true);
    const planned: PlannedRow = {
      row,
      label: [dateP.ok ? formatDateEl(dateP.value, 'dd/MM/yyyy') : text(cells.get('date') ?? null), text(dutyCell), soldierP.ok ? soldierP.value.fullName : text(cells.get('soldier') ?? null)].filter(Boolean).join(' · '),
      action: 'error',
      errors: [],
      warnings: [],
      changes: [],
    };
    out.push(planned);
    if (!dateP.ok) planned.errors.push(`Ημερομηνία: ${dateP.error}`);
    const duty = isBlank(dutyCell) ? undefined : dutyByName.get(norm(dutyCell));
    if (isBlank(dutyCell)) planned.errors.push('Λείπει η υπηρεσία.');
    else if (!duty) planned.errors.push(`Άγνωστη υπηρεσία «${text(dutyCell)}». Προσθέστε την πρώτα στις υπηρεσίες.`);
    if (!soldierP.ok) planned.errors.push(soldierP.error);
    const lockedCell = cells.get('locked') ?? null;
    const lockedP = isBlank(lockedCell) ? ok(false) : parseBool(lockedCell);
    if (!lockedP.ok) planned.errors.push(`Κλειδωμένη: ${lockedP.error}`);
    if (planned.errors.length || !dateP.ok || !duty || !soldierP.ok || !lockedP.ok) return;
    const date = dateP.value;
    const soldier = soldierP.value;
    if (finalized.has(date)) {
      planned.errors.push(`Η ${formatDateEl(date, 'dd/MM/yyyy')} ανήκει σε οριστικοποιημένο πρόγραμμα.`);
      return;
    }
    const key = `${duty.id}|${date}|${soldier.id}`;
    if (seen.has(key)) {
      planned.errors.push(`Διπλή εγγραφή: ίδια με τη γραμμή ${seen.get(key)}.`);
      return;
    }
    seen.set(key, row);
    const notes = text(cells.get('notes') ?? null);
    const existing = bySlotSoldier.get(key);
    if (existing) {
      if (mode === 'add') {
        planned.action = 'skip';
        planned.note = 'Υπάρχει ήδη.';
        return;
      }
      let nextNotes = existing.notes;
      let nextLocked = existing.isLocked;
      if (mode === 'update') {
        if (cells.has('notes')) nextNotes = notes;
        if (cells.has('locked')) nextLocked = lockedP.value;
      } else {
        if (!existing.notes && notes) nextNotes = notes;
        if (!existing.isLocked && lockedP.value) nextLocked = true;
      }
      if (nextNotes !== existing.notes) planned.changes.push(`Σημειώσεις: ${show(existing.notes)} → ${show(nextNotes)}`);
      if (nextLocked !== existing.isLocked) planned.changes.push(`Κλειδωμένη: ${show(existing.isLocked)} → ${show(nextLocked)}`);
      if (!planned.changes.length) {
        planned.action = 'skip';
        planned.note = 'Χωρίς αλλαγές.';
        return;
      }
      planned.action = 'update';
      ops.assignments.push({ ...existing, notes: nextNotes, isLocked: nextLocked, updatedAt: now });
      return;
    }
    if (soldier.deletedAt) planned.warnings.push('Διαγραμμένος στρατιώτης: καταχωρείται μόνο ως ιστορικό.');
    if (duty.deletedAt || !duty.isActive) planned.warnings.push('Ανενεργή ή διαγραμμένη υπηρεσία: καταχωρείται ως ιστορικό.');
    else if (!dutyOccursOn(duty, date)) planned.warnings.push('Η υπηρεσία δεν εκτελείται κανονικά αυτή την ημέρα.');
    const slot = `${duty.id}|${date}`;
    const filled = (perSlot.get(slot) ?? 0) + 1;
    perSlot.set(slot, filled);
    if (filled > duty.requiredPersonnel) planned.warnings.push(`Περισσότερα άτομα από τα απαιτούμενα (${filled}/${duty.requiredPersonnel}).`);
    planned.action = 'create';
    ops.assignments.push({ ...draftAssignment(duty, soldier, date, notes), source: 'import', isLocked: lockedP.value });
  });
  return { rows: out, ops, newQualifications: [], dates };
}

// ---------- availability ----------

async function planAvailability(database: SchedulerDB, rows: RowInput[], mode: ImportMode): Promise<KindResult> {
  const [soldiers, records, duties] = await Promise.all([database.soldiers.toArray(), database.availability.toArray(), database.duties.toArray()]);
  const finder = new SoldierFinder(soldiers);
  const live = records.filter((r) => !r.deletedAt);
  const dutyById = new Map(duties.map((d) => [d.id, d]));
  const ops = emptyOps();
  const now = nowIso();
  const seen = new Map<string, number>();
  const out: PlannedRow[] = [];
  const dates: string[] = [];

  for (const { row, cells } of rows) {
    const soldierP = finder.find(cells.get('soldier'), cells.get('militaryId'), false);
    const typeCell = cells.get('type') ?? null;
    const typeP = isBlank(typeCell) ? fail<AvailabilityType>('Λείπει ο τύπος.') : parseAvailabilityType(typeCell);
    const startP = parseDate(cells.get('startDate') ?? null);
    const endCell = cells.get('endDate') ?? null;
    const endP = isBlank(endCell) ? startP : parseDate(endCell);
    const planned: PlannedRow = {
      row,
      label: [soldierP.ok ? soldierP.value.fullName : text(cells.get('soldier') ?? null), typeP.ok ? el.availability[typeP.value] : '', startP.ok ? formatDateEl(startP.value, 'dd/MM/yyyy') : ''].filter(Boolean).join(' · '),
      action: 'error',
      errors: [],
      warnings: [],
      changes: [],
    };
    out.push(planned);
    if (!soldierP.ok) planned.errors.push(soldierP.error);
    if (!typeP.ok) planned.errors.push(typeP.error);
    if (!startP.ok) planned.errors.push(`Από: ${startP.error}`);
    else if (!endP.ok) planned.errors.push(`Έως: ${endP.error}`);
    else if (endP.value < startP.value) planned.errors.push('Η λήξη είναι πριν από την έναρξη.');
    if (planned.errors.length || !soldierP.ok || !typeP.ok || !startP.ok || !endP.ok) continue;
    const soldier = soldierP.value;
    const [startDate, endDate, type] = [startP.value, endP.value, typeP.value];
    const key = `${soldier.id}|${type}|${startDate}|${endDate}`;
    if (seen.has(key)) {
      planned.errors.push(`Διπλή εγγραφή: ίδια με τη γραμμή ${seen.get(key)}.`);
      continue;
    }
    seen.set(key, row);
    dates.push(startDate, endDate);
    const reason = text(cells.get('reason') ?? null);
    const mine = live.filter((r) => r.soldierId === soldier.id);
    const existing = mine.find((r) => r.type === type && r.startDate === startDate && r.endDate === endDate);
    if (existing) {
      if (mode === 'add') {
        planned.action = 'skip';
        planned.note = 'Υπάρχει ήδη.';
        continue;
      }
      const next = mode === 'update' ? (cells.has('reason') ? reason : existing.reason) : existing.reason || reason;
      if (next === existing.reason) {
        planned.action = 'skip';
        planned.note = 'Χωρίς αλλαγές.';
        continue;
      }
      planned.action = 'update';
      planned.changes.push(`Αιτιολογία: ${show(existing.reason)} → ${show(next)}`);
      ops.availability.push({ ...existing, reason: next, updatedAt: now });
      continue;
    }
    if (mine.some((r) => r.startDate <= endDate && r.endDate >= startDate)) planned.warnings.push('Επικαλύπτεται με υπάρχουσα εγγραφή του στρατιώτη.');
    const blocked = (await database.assignments.where('soldierId').equals(soldier.id).filter((a) => !a.deletedAt).toArray()).filter((a) => {
      if (!assignmentDays(a).some((d) => d >= startDate && d <= endDate)) return false;
      if (type !== 'restricted') return true;
      const d = dutyById.get(a.dutyId);
      return !!d && (d.isNight || d.difficulty >= 4);
    });
    if (blocked.length) planned.warnings.push(`Έχει ${blocked.length} ${blocked.length === 1 ? 'υπηρεσία' : 'υπηρεσίες'} σε αυτές τις ημέρες: θα χρειαστεί αντικατάσταση.`);
    planned.action = 'create';
    ops.availability.push({ id: newId(), soldierId: soldier.id, type, startDate, endDate, reason, createdAt: now, updatedAt: now, deletedAt: null });
  }
  return { rows: out, ops, newQualifications: [], dates };
}

// ---------- exits ----------

async function planExits(database: SchedulerDB, rows: RowInput[], mode: ImportMode): Promise<KindResult> {
  const [soldiers, rules] = await Promise.all([database.soldiers.toArray(), loadSchedulingRules(database)]);
  const finder = new SoldierFinder(soldiers);
  const parsedDates = rows.map((r) => parseDate(r.cells.get('date') ?? null));
  const dates = parsedDates.filter((p) => p.ok).map((p) => (p as { value: string }).value).sort();
  const from = dates[0];
  const to = dates[dates.length - 1];
  const [records, assignments, availability] = from
    ? await Promise.all([
        database.exitRecords.where('date').between(from, to, true, true).toArray(),
        // A duty that starts the day before can run into the first day.
        database.assignments.where('date').between(addDaysIso(from, -1), to, true, true).filter((a) => !a.deletedAt).toArray(),
        database.availability.filter((a) => !a.deletedAt && a.type !== 'restricted' && a.startDate <= to && a.endDate >= from).toArray(),
      ])
    : [[], [], []];
  const recordsByKey = new Map<string, ExitRecord[]>();
  for (const r of records) recordsByKey.set(`${r.soldierId}|${r.date}`, [...(recordsByKey.get(`${r.soldierId}|${r.date}`) ?? []), r]);
  const dutyDays = new Set<string>();
  for (const a of assignments) for (const d of assignmentDays(a)) dutyDays.add(`${a.soldierId}|${d}`);

  const ops = emptyOps();
  const now = nowIso();
  const seen = new Map<string, number>();
  const out: PlannedRow[] = [];
  rows.forEach(({ row, cells }, idx) => {
    const soldierP = finder.find(cells.get('soldier'), cells.get('militaryId'), false);
    const dateP = parsedDates[idx];
    const statusCell = cells.get('status') ?? null;
    const statusP = isBlank(statusCell) ? fail<ExitStatus>('Λείπει ο χαρακτηρισμός.') : parseExitStatus(statusCell);
    const planned: PlannedRow = {
      row,
      label: [soldierP.ok ? soldierP.value.fullName : text(cells.get('soldier') ?? null), dateP.ok ? formatDateEl(dateP.value, 'dd/MM/yyyy') : '', statusP.ok ? (statusP.value === 'exit' ? 'Εξοδούχος' : 'Αδειούχος') : ''].filter(Boolean).join(' · '),
      action: 'error',
      errors: [],
      warnings: [],
      changes: [],
    };
    out.push(planned);
    if (!soldierP.ok) planned.errors.push(soldierP.error);
    if (!dateP.ok) planned.errors.push(`Ημερομηνία: ${dateP.error}`);
    if (!statusP.ok) planned.errors.push(statusP.error);
    if (!soldierP.ok || !dateP.ok || !statusP.ok) return;
    const soldier = soldierP.value;
    const date = dateP.value;
    const status = statusP.value;
    const key = `${soldier.id}|${date}`;
    if (seen.has(key)) {
      planned.errors.push(`Διπλή εγγραφή: ίδιος στρατιώτης και ημέρα με τη γραμμή ${seen.get(key)}.`);
      return;
    }
    seen.set(key, row);
    const all = recordsByKey.get(key) ?? [];
    const existing = all.find((r) => !r.deletedAt);
    if (existing) {
      if (mode !== 'update' || existing.status === status) {
        planned.action = 'skip';
        planned.note = existing.status === status ? 'Υπάρχει ήδη.' : `Υπάρχει ήδη χαρακτηρισμός (${existing.status === 'exit' ? 'Εξοδούχος' : 'Αδειούχος'}).`;
        return;
      }
      planned.action = 'update';
      planned.changes.push(`Χαρακτηρισμός: ${existing.status === 'exit' ? 'Εξοδούχος' : 'Αδειούχος'} → ${status === 'exit' ? 'Εξοδούχος' : 'Αδειούχος'}`);
      ops.exits.push({ ...existing, status, updatedAt: now });
    } else {
      planned.action = 'create';
      ops.exits.push({ id: newId(), soldierId: soldier.id, date, status, notes: '', createdAt: now, updatedAt: now, deletedAt: null });
    }
    ops.deleteExitIds.push(...all.filter((r) => r.deletedAt || (existing && r.id !== existing.id)).map((r) => r.id));
    if (dutyDays.has(key) && (status === 'stay' || rules.exitBlocksDuty)) planned.warnings.push('Έχει υπηρεσία εκείνη την ημέρα: θα χρειαστεί αντικατάσταση.');
    if (availability.some((a) => a.soldierId === soldier.id && a.startDate <= date && a.endDate >= date)) planned.warnings.push('Είναι σε άδεια ή απουσία εκείνη την ημέρα.');
  });
  return { rows: out, ops, newQualifications: [], dates };
}

// ---------- entry points ----------

const PLANNERS: Record<ImportKind, (database: SchedulerDB, rows: RowInput[], mode: ImportMode) => Promise<KindResult>> = {
  soldiers: planSoldiers,
  duties: planDuties,
  assignments: planAssignments,
  availability: planAvailability,
  exits: planExits,
};

/** Works out what the import would do, without writing anything. */
export async function planImport(database: SchedulerDB, req: ImportRequest): Promise<ImportPlan> {
  const rows: RowInput[] = [];
  req.rows.forEach((cells, i) => {
    const mapped = rowCells(cells, req.mapping);
    // Rows with nothing in the mapped columns are ignored silently.
    if ([...mapped.values()].every(isBlank)) return;
    rows.push({ row: req.firstRowNumber + i, cells: mapped });
  });
  const result = await PLANNERS[req.kind](database, rows, req.mode);
  const counts: Record<RowAction, number> = { create: 0, update: 0, skip: 0, error: 0 };
  for (const r of result.rows) counts[r.action]++;
  const sorted = [...result.dates].sort();
  return {
    kind: req.kind,
    mode: req.mode,
    rows: result.rows,
    counts,
    newQualifications: result.newQualifications,
    dateRange: sorted.length ? { from: sorted[0], to: sorted[sorted.length - 1] } : null,
    ops: result.ops,
  };
}

export interface ImportResult {
  plan: ImportPlan;
  created: number;
  updated: number;
}

/**
 * Plans again and writes, in one transaction, so what is saved is exactly
 * what the data allows at that moment. Rows with errors are left out.
 */
export async function runImport(database: SchedulerDB, req: ImportRequest): Promise<ImportResult> {
  const tables = [database.soldiers, database.qualifications, database.duties, database.assignments, database.availability, database.exitRecords, database.finalizedPeriods, database.appSettings, database.activityLog];
  return database.transaction('rw', tables, async () => {
    const plan = await planImport(database, req);
    const { ops } = plan;
    if (ops.qualifications.length) await database.qualifications.bulkPut(ops.qualifications);
    if (ops.soldiers.length) await database.soldiers.bulkPut(ops.soldiers);
    if (ops.duties.length) await database.duties.bulkPut(ops.duties);
    if (ops.assignments.length) await database.assignments.bulkPut(ops.assignments);
    if (ops.availability.length) await database.availability.bulkPut(ops.availability);
    if (ops.deleteExitIds.length) await database.exitRecords.bulkDelete(ops.deleteExitIds);
    if (ops.exits.length) await database.exitRecords.bulkPut(ops.exits);
    const { create, update, skip, error } = plan.counts;
    if (create + update > 0) {
      const extra = plan.newQualifications.length ? `, ${plan.newQualifications.length} νέα προσόντα` : '';
      await logActivity(
        'import',
        `Εισαγωγή (${kindDef(req.kind).label}) από «${req.fileName}»: ${create} νέες, ${update} ενημερώσεις${extra}, ${skip} παραλείφθηκαν, ${error} με σφάλματα.`,
        database,
      );
    }
    return { plan, created: create, updated: update };
  });
}

/** The request for one sheet, given the header row the user confirmed (0-based). */
export function sheetRequest(sheet: { rows: Cell[][] }, o: { kind: ImportKind; headerRow: number; mapping: Mapping; mode: ImportMode; fileName: string }): ImportRequest {
  return { kind: o.kind, fileName: o.fileName, mode: o.mode, mapping: o.mapping, rows: sheet.rows.slice(o.headerRow + 1), firstRowNumber: o.headerRow + 2 };
}
