import { logActivity } from '../activity';
import { db as defaultDb, type SchedulerDB } from '../schema';
import { el } from '../../i18n/el';
import { assignmentDays, formatDateEl } from '../../lib/dates';
import { ValidationError } from '../../lib/errors';
import { newId, nowIso } from '../../lib/ids';
import { availabilityInputSchema, issuesToFieldErrors, type Assignment, type Availability, type AvailabilityType } from '../../validation/schemas';

/** Difficulty from which a duty counts as difficult (same threshold as the engine). */
const DIFFICULT_MIN = 4;

function validate(input: unknown) {
  const r = availabilityInputSchema.safeParse(input);
  if (!r.success) throw new ValidationError(issuesToFieldErrors(r.error));
  return r.data;
}

async function soldierName(database: SchedulerDB, soldierId: string): Promise<string> {
  const s = await database.soldiers.get(soldierId);
  if (!s || s.deletedAt) throw new ValidationError({ soldierId: 'Επιλέξτε στρατιώτη.' });
  return s.fullName;
}

const span = (a: Pick<Availability, 'startDate' | 'endDate'>) =>
  a.startDate === a.endDate ? formatDateEl(a.startDate, 'dd/MM/yyyy') : `${formatDateEl(a.startDate, 'dd/MM')}–${formatDateEl(a.endDate, 'dd/MM/yyyy')}`;

export async function createAvailability(input: unknown, database: SchedulerDB = defaultDb): Promise<Availability> {
  const data = validate(input);
  const name = await soldierName(database, data.soldierId);
  const now = nowIso();
  const row: Availability = { ...data, reason: data.reason.trim(), id: newId(), createdAt: now, updatedAt: now, deletedAt: null };
  await database.availability.add(row);
  await logActivity('availability', `${el.availability[row.type]}: ${name}, ${span(row)}.`, database);
  return row;
}

export async function updateAvailability(id: string, input: unknown, database: SchedulerDB = defaultDb): Promise<void> {
  const data = validate(input);
  const current = await database.availability.get(id);
  if (!current || current.deletedAt) throw new ValidationError({ _: 'Η εγγραφή δεν βρέθηκε.' });
  const name = await soldierName(database, data.soldierId);
  await database.availability.update(id, { ...data, reason: data.reason.trim(), updatedAt: nowIso() });
  await logActivity('availability', `Αλλαγή διαθεσιμότητας: ${name}, ${el.availability[data.type]} ${span(data)}.`, database);
}

/** Soft delete: the record disappears from lists and scheduling but stays in backups. */
export async function deleteAvailability(id: string, database: SchedulerDB = defaultDb): Promise<void> {
  const row = await database.availability.get(id);
  if (!row || row.deletedAt) return;
  await database.availability.update(id, { deletedAt: nowIso(), updatedAt: nowIso() });
  const s = await database.soldiers.get(row.soldierId);
  await logActivity('availability', `Διαγραφή διαθεσιμότητας: ${s?.fullName ?? ''}, ${el.availability[row.type]} ${span(row)}.`, database);
}

/** Live (not deleted) records that share at least one day with [from, to]. */
export async function availabilityBetween(database: SchedulerDB, from: string, to: string): Promise<Availability[]> {
  return database.availability.where('startDate').belowOrEqual(to).filter((a) => !a.deletedAt && a.endDate >= from).toArray();
}

/**
 * Saved assignments the soldier holds on the given days that such a record
 * would block: every duty for an absence, only night or difficult duties for
 * a temporary restriction.
 */
export async function blockedAssignments(database: SchedulerDB, p: { soldierId: string; startDate: string; endDate: string; type: AvailabilityType }): Promise<Assignment[]> {
  if (!p.soldierId || p.endDate < p.startDate) return [];
  const [rows, duties] = await Promise.all([database.assignments.where('soldierId').equals(p.soldierId).filter((a) => !a.deletedAt).toArray(), database.duties.toArray()]);
  const dutyById = new Map(duties.map((d) => [d.id, d]));
  return rows
    .filter((a) => assignmentDays(a).some((d) => d >= p.startDate && d <= p.endDate))
    .filter((a) => {
      if (p.type !== 'restricted') return true;
      const d = dutyById.get(a.dutyId);
      return !!d && (d.isNight || d.difficulty >= DIFFICULT_MIN);
    })
    .sort((a, b) => a.start.localeCompare(b.start));
}
