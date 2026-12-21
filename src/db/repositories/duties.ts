import { logActivity } from '../activity';
import { db as defaultDb, type SchedulerDB } from '../schema';
import { DEFAULT_DUTY_SEEDS, buildDefaultDuty } from '../seed';
import { ValidationError } from '../../lib/errors';
import { newId, nowIso } from '../../lib/ids';
import { dutyInputSchema, issuesToFieldErrors, type Duty, type DutyInput } from '../../validation/schemas';

function validate(input: unknown): DutyInput {
  const r = dutyInputSchema.safeParse(input);
  if (!r.success) throw new ValidationError(issuesToFieldErrors(r.error));
  return r.data;
}

export function emptyDutyInput(): DutyInput {
  return {
    name: '',
    description: '',
    category: '',
    color: '#4f7a5f',
    isDefault: false,
    isActive: true,
    requiredPersonnel: 1,
    startTime: '08:00',
    endTime: '16:00',
    difficulty: 3,
    importance: 3,
    isNight: false,
    isWeekend: false,
    minRestBeforeHours: 0,
    minRestAfterHours: 0,
    eligibleSoldierIds: [],
    excludedSoldierIds: [],
    requiredQualificationIds: [],
    rotation: { avoidRepeatDays: 2, mandatory: false },
    recurrence: { kind: 'daily' },
    parentId: null,
    isTemplate: false,
    notes: '',
  };
}

export function toDutyInput(d: Duty): DutyInput {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { id, createdAt, updatedAt, deletedAt, ...rest } = d;
  return rest;
}

export async function createDuty(input: unknown, database: SchedulerDB = defaultDb): Promise<Duty> {
  const data = validate(input);
  const now = nowIso();
  const duty: Duty = { ...data, id: newId(), createdAt: now, updatedAt: now, deletedAt: null };
  await database.duties.add(duty);
  await logActivity('duty', `${duty.isTemplate ? 'Νέο πρότυπο' : 'Νέα υπηρεσία'}: ${duty.name}`, database);
  return duty;
}

export async function updateDuty(id: string, input: unknown, database: SchedulerDB = defaultDb): Promise<Duty> {
  const existing = await database.duties.get(id);
  if (!existing) throw new Error('Η υπηρεσία δεν βρέθηκε');
  const data = validate(input);
  // Whether a duty came from the default library is fixed at creation.
  const updated: Duty = { ...existing, ...data, isDefault: existing.isDefault, updatedAt: nowIso() };
  await database.duties.put(updated);
  await logActivity('duty', `Ενημέρωση υπηρεσίας: ${updated.name}`, database);
  return updated;
}

export async function setDutyActive(id: string, isActive: boolean, database: SchedulerDB = defaultDb): Promise<void> {
  const d = await database.duties.get(id);
  if (!d) return;
  await database.duties.update(id, { isActive, updatedAt: nowIso() });
  await logActivity('duty', `${isActive ? 'Ενεργοποίηση' : 'Απενεργοποίηση'} υπηρεσίας: ${d.name}`, database);
}

/**
 * Creates an independent copy (a "variation") of a duty, e.g. "Πύλη" → "Πύλη Βράδυ".
 * The copy is always a custom duty with its own scheduling settings.
 */
export async function duplicateDuty(
  id: string,
  overrides: Partial<DutyInput> = {},
  database: SchedulerDB = defaultDb,
): Promise<Duty> {
  const src = await database.duties.get(id);
  if (!src) throw new Error('Η υπηρεσία δεν βρέθηκε');
  return createDuty(
    {
      ...toDutyInput(src),
      name: `${src.name} (αντίγραφο)`,
      category: src.category || src.name,
      isDefault: false,
      isTemplate: false,
      parentId: src.id,
      ...overrides,
    },
    database,
  );
}

/** Saves a duty's settings as a reusable template (templates are never scheduled). */
export function saveAsTemplate(id: string, name?: string, database: SchedulerDB = defaultDb): Promise<Duty> {
  return database.duties.get(id).then((src) => {
    if (!src) throw new Error('Η υπηρεσία δεν βρέθηκε');
    return duplicateDuty(id, { name: name ?? `Πρότυπο: ${src.name}`, isTemplate: true, isActive: false }, database);
  });
}

/** Creates a new custom duty from a template. */
export function createFromTemplate(templateId: string, name: string, database: SchedulerDB = defaultDb): Promise<Duty> {
  return duplicateDuty(templateId, { name, isTemplate: false, isActive: true }, database);
}

/** Soft delete. Assignments referencing the duty stay in history. */
export async function deleteDuty(id: string, database: SchedulerDB = defaultDb): Promise<void> {
  const d = await database.duties.get(id);
  if (!d) return;
  await database.duties.update(id, { deletedAt: nowIso(), isActive: false, updatedAt: nowIso() });
  await logActivity('duty', `Διαγραφή υπηρεσίας: ${d.name} (το ιστορικό διατηρείται)`, database);
}

export async function restoreDuty(id: string, database: SchedulerDB = defaultDb): Promise<void> {
  const d = await database.duties.get(id);
  if (!d) return;
  await database.duties.update(id, { deletedAt: null, updatedAt: nowIso() });
  await logActivity('duty', `Επαναφορά υπηρεσίας: ${d.name}`, database);
}

/** Re-adds default duties whose names are missing from the live library. Returns how many were added. */
export async function restoreDefaultLibrary(database: SchedulerDB = defaultDb): Promise<number> {
  const live = await database.duties.filter((d) => d.isDefault && !d.deletedAt).toArray();
  const names = new Set(live.map((d) => d.name));
  const missing = DEFAULT_DUTY_SEEDS.filter((s) => !names.has(s.name));
  if (missing.length) {
    await database.duties.bulkAdd(missing.map((s) => buildDefaultDuty(s)));
    await logActivity('duty', `Επαναφορά ${missing.length} προεπιλεγμένων υπηρεσιών`, database);
  }
  return missing.length;
}

export const WEEKDAY_SHORT = ['Κυρ', 'Δευ', 'Τρι', 'Τετ', 'Πεμ', 'Παρ', 'Σαβ'] as const;
/** Monday-first display order of JS weekday numbers. */
export const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0] as const;

export function describeRecurrence(r: Duty['recurrence']): string {
  switch (r.kind) {
    case 'daily':
      return 'Καθημερινά';
    case 'weekdays':
      return WEEK_ORDER.filter((d) => r.days.includes(d)).map((d) => WEEKDAY_SHORT[d]).join(', ');
    case 'once': {
      const [y, m, d] = r.date.split('-');
      return `Μία φορά: ${d}/${m}/${y}`;
    }
  }
}
