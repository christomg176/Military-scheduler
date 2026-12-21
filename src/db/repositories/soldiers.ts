import { logActivity } from '../activity';
import { db as defaultDb, type SchedulerDB } from '../schema';
import { ValidationError } from '../../lib/errors';
import { newId, nowIso } from '../../lib/ids';
import { issuesToFieldErrors, soldierInputSchema, type Soldier, type SoldierInput } from '../../validation/schemas';

function validate(input: unknown): SoldierInput {
  const r = soldierInputSchema.safeParse(input);
  if (!r.success) throw new ValidationError(issuesToFieldErrors(r.error));
  return r.data;
}

export function emptySoldierInput(): SoldierInput {
  return {
    fullName: '',
    militaryId: '',
    rank: '',
    specialty: '',
    department: '',
    status: 'active',
    notes: '',
    eligibleDutyIds: [],
    excludedDutyIds: [],
    qualificationIds: [],
    restrictions: { noNight: false, noWeekend: false, maxPerWeek: null, blockedWeekdays: [] },
  };
}

export function toSoldierInput(s: Soldier): SoldierInput {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { id, createdAt, updatedAt, deletedAt, ...rest } = s;
  return rest;
}

export async function createSoldier(input: unknown, database: SchedulerDB = defaultDb): Promise<Soldier> {
  const data = validate(input);
  const now = nowIso();
  const soldier: Soldier = { ...data, id: newId(), createdAt: now, updatedAt: now, deletedAt: null };
  await database.soldiers.add(soldier);
  await logActivity('soldier', `Προσθήκη στρατιώτη: ${soldier.fullName}`, database);
  return soldier;
}

export async function updateSoldier(id: string, input: unknown, database: SchedulerDB = defaultDb): Promise<Soldier> {
  const existing = await database.soldiers.get(id);
  if (!existing) throw new Error('Ο στρατιώτης δεν βρέθηκε');
  const data = validate(input);
  const updated: Soldier = { ...existing, ...data, updatedAt: nowIso() };
  await database.soldiers.put(updated);
  await logActivity('soldier', `Ενημέρωση στρατιώτη: ${updated.fullName}`, database);
  return updated;
}

export async function setSoldierStatus(id: string, status: Soldier['status'], database: SchedulerDB = defaultDb): Promise<void> {
  const s = await database.soldiers.get(id);
  if (!s) return;
  await database.soldiers.update(id, { status, updatedAt: nowIso() });
  await logActivity('soldier', `${status === 'active' ? 'Ενεργοποίηση' : 'Απενεργοποίηση'} στρατιώτη: ${s.fullName}`, database);
}

/** Soft delete: hidden from lists and scheduling, assignments and history are kept. */
export async function deleteSoldier(id: string, database: SchedulerDB = defaultDb): Promise<void> {
  const s = await database.soldiers.get(id);
  if (!s) return;
  await database.soldiers.update(id, { deletedAt: nowIso(), status: 'inactive', updatedAt: nowIso() });
  await logActivity('soldier', `Διαγραφή στρατιώτη: ${s.fullName} (το ιστορικό διατηρείται)`, database);
}

export async function restoreSoldier(id: string, database: SchedulerDB = defaultDb): Promise<void> {
  const s = await database.soldiers.get(id);
  if (!s) return;
  await database.soldiers.update(id, { deletedAt: null, updatedAt: nowIso() });
  await logActivity('soldier', `Επαναφορά στρατιώτη: ${s.fullName}`, database);
}

/** Common Greek Army ranks, offered as suggestions (free text is still allowed). Ordered low to high. */
export const RANK_SUGGESTIONS = [
  'Στρατιώτης',
  'Υποδεκανέας',
  'Δεκανέας',
  'Λοχίας',
  'Επιλοχίας',
  'Αρχιλοχίας',
  'Ανθυπασπιστής',
  'Ανθυπολοχαγός',
  'Υπολοχαγός',
  'Λοχαγός',
] as const;

/** Sort key: known ranks by seniority, unknown ranks after them alphabetically. */
export function rankOrder(rank: string): number {
  const i = (RANK_SUGGESTIONS as readonly string[]).indexOf(rank.trim());
  return i === -1 ? RANK_SUGGESTIONS.length : i;
}
