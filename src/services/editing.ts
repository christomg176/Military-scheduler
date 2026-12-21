import { logActivity } from '../db/activity';
import type { SchedulerDB } from '../db/schema';
import { auditAssignments, rankReplacements, VIOLATION_REASONS, type ReplacementCandidate, type ViolationCode } from '../engine';
import { buildSlot } from '../engine/slots';
import { addDaysIso, formatDateEl } from '../lib/dates';
import { newId, nowIso } from '../lib/ids';
import type { Assignment, Duty, FinalizedPeriod, Replacement, Soldier } from '../validation/schemas';
import { assignmentsBetween, finalizedOverlapping, loadEngineInput, loadFairnessSettings, loadSchedulingRules, weightsFromSettings } from './scheduling';

/**
 * Manual schedule editing. Every edit is a `Change`: the affected rows before
 * and after. Applying a change in reverse undoes it, so undo/redo needs no
 * per-operation code. Edits are refused on locked assignments and on
 * finalized days, and are checked against the same hard rules the engine
 * uses; breaking a rule needs an explicit override.
 */

export interface Change {
  label: string;
  /** Affected rows as they were (absent = the row did not exist). */
  before: Assignment[];
  /** Affected rows as they became (absent = the row was deleted). */
  after: Assignment[];
  /** Replacement records this change created (removed on undo, re-added on redo). */
  replacements?: Replacement[];
}

export class EditError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'EditError';
  }
}

export interface ChangeConflict {
  assignmentId: string;
  soldierId: string;
  soldierName: string;
  dutyName: string;
  date: string;
  violations: ViolationCode[];
}

/** Thrown when an edit breaks hard rules and the caller did not allow it. */
export class ConflictError extends EditError {
  constructor(public readonly conflicts: ChangeConflict[]) {
    super(`Η αλλαγή παραβιάζει κανόνες: ${conflicts.map(conflictText).join(' · ')}`);
    this.name = 'ConflictError';
  }
}

export function conflictText(c: ChangeConflict): string {
  return `${c.soldierName} — ${c.dutyName} ${formatDateEl(c.date, 'dd/MM')}: ${c.violations.map((v) => VIOLATION_REASONS[v]).join(', ')}`;
}

export interface EditOptions {
  /** Save even if hard rules are broken (the user confirmed the override). */
  allowConflicts?: boolean;
}

// ---------- Finalized periods ----------

export { finalizedOverlapping };

/** Days in [from, to] that belong to a finalized period. */
export async function finalizedDays(database: SchedulerDB, from: string, to: string): Promise<Set<string>> {
  const out = new Set<string>();
  for (const p of await finalizedOverlapping(database, from, to)) {
    for (let d = p.startDate < from ? from : p.startDate; d <= to && d <= p.endDate; d = addDaysIso(d, 1)) out.add(d);
  }
  return out;
}

async function assertNotFinalized(database: SchedulerDB, dates: string[]): Promise<void> {
  if (!dates.length) return;
  const sorted = [...dates].sort();
  const days = await finalizedDays(database, sorted[0], sorted[sorted.length - 1]);
  const hit = sorted.find((d) => days.has(d));
  if (hit) throw new EditError(`Η ημέρα ${formatDateEl(hit, 'dd/MM/yyyy')} ανήκει σε οριστικοποιημένο πρόγραμμα. Άρση της οριστικοποίησης πρώτα.`);
}

// ---------- Applying changes ----------

const sameRow = (a: Assignment, b: Assignment | undefined) => !!b && a.updatedAt === b.updatedAt && a.soldierId === b.soldierId && a.dutyId === b.dutyId && a.date === b.date && a.isLocked === b.isLocked;

/**
 * Moves the affected rows from state `from` to state `to`, atomically, after
 * checking that the database still holds `from` (nothing changed meanwhile)
 * and that no finalized day is touched. `extra` runs in the same transaction.
 */
async function transition(database: SchedulerDB, from: Assignment[], to: Assignment[], log: string, extra?: () => Promise<void>): Promise<void> {
  await database.transaction('rw', [database.assignments, database.finalizedPeriods, database.activityLog, database.schedulingHistory, database.replacements], async () => {
    await assertNotFinalized(database, [...from, ...to].map((a) => a.date));
    const ids = [...new Set([...from, ...to].map((a) => a.id))];
    const current = new Map((await database.assignments.bulkGet(ids)).filter((a): a is Assignment => !!a).map((a) => [a.id, a]));
    const fromIds = new Set(from.map((a) => a.id));
    const stale = from.some((a) => !sameRow(a, current.get(a.id))) || to.some((a) => !fromIds.has(a.id) && current.has(a.id));
    if (stale) throw new EditError('Οι αναθέσεις άλλαξαν στο μεταξύ. Ανανεώστε και δοκιμάστε ξανά.');
    const toIds = new Set(to.map((a) => a.id));
    await database.assignments.bulkDelete(from.filter((a) => !toIds.has(a.id)).map((a) => a.id));
    await database.assignments.bulkPut(to);
    await extra?.();
    await logActivity('schedule', log, database);
  });
}

/** Applies a change forward (redo) or backward (undo). */
export async function applyChange(database: SchedulerDB, change: Change, direction: 'redo' | 'undo'): Promise<void> {
  const records = change.replacements ?? [];
  if (direction === 'undo') {
    await transition(database, change.after, change.before, `Αναίρεση: ${change.label}.`, records.length ? () => database.replacements.bulkDelete(records.map((r) => r.id)) : undefined);
  } else {
    await transition(database, change.before, change.after, `Επανάληψη: ${change.label}.`, records.length ? async () => void (await database.replacements.bulkPut(records)) : undefined);
  }
}

/** Records a change made right now (rows are stamped with a fresh updatedAt). */
async function commit(database: SchedulerDB, label: string, before: Assignment[], after: Assignment[], extra?: () => Promise<void>): Promise<Change> {
  await transition(database, before, after, `${label}.`, extra);
  return { label, before, after };
}

// ---------- Conflict checks ----------

const placementKey = (a: Pick<Assignment, 'soldierId' | 'dutyId' | 'date'>) => `${a.soldierId}|${a.dutyId}|${a.date}`;

/**
 * Hard-rule violations the proposed rows would have, evaluated against every
 * other saved assignment (with `before` rows removed). Rows whose placement
 * did not change are not re-checked.
 */
export async function checkChange(database: SchedulerDB, before: Assignment[], after: Assignment[]): Promise<ChangeConflict[]> {
  const unchanged = new Set(before.map(placementKey));
  const toCheck = after.filter((a) => !unchanged.has(placementKey(a)) || !before.some((b) => b.id === a.id));
  if (!toCheck.length) return [];
  const dates = toCheck.map((a) => a.date).sort();
  const [soldiers, duties] = await Promise.all([database.soldiers.toArray(), database.duties.toArray()]);
  const removed = new Set(before.map((a) => a.id));
  const input = await loadEngineInput(database, {
    soldierIds: [...new Set(toCheck.map((a) => a.soldierId))],
    dutyIds: [],
    startDate: dates[0],
    endDate: dates[dates.length - 1],
    lookbackDays: 0,
    seed: 1,
    weights: weightsFromSettings(await loadFairnessSettings(database)),
    generate: false,
    drop: (a) => removed.has(a.id),
    extra: after,
    includeDeletedSoldiers: true,
  });
  const audit = auditAssignments(input, new Set(toCheck.map((a) => a.id)));
  const soldierName = new Map(soldiers.map((s) => [s.id, s.fullName]));
  const dutyName = new Map(duties.map((d) => [d.id, d.name]));
  const byId = new Map(toCheck.map((a) => [a.id, a]));
  return audit.map(({ assignmentId, violations }) => {
    const a = byId.get(assignmentId)!;
    return { assignmentId, soldierId: a.soldierId, soldierName: soldierName.get(a.soldierId) ?? a.soldierNameSnapshot, dutyName: dutyName.get(a.dutyId) ?? a.dutyNameSnapshot, date: a.date, violations };
  });
}

/** Live conflict warnings for every saved assignment in a period. */
export async function auditPeriod(database: SchedulerDB, from: string, to: string): Promise<Map<string, ViolationCode[]>> {
  const rows = await assignmentsBetween(database, from, to);
  if (!rows.length) return new Map();
  const input = await loadEngineInput(database, {
    soldierIds: [...new Set(rows.map((a) => a.soldierId))],
    dutyIds: [],
    startDate: from,
    endDate: to,
    lookbackDays: 0,
    seed: 1,
    weights: weightsFromSettings(await loadFairnessSettings(database)),
    generate: false,
    includeDeletedSoldiers: true,
  });
  return new Map(auditAssignments(input).map((a) => [a.assignmentId, a.violations]));
}

/**
 * Every active soldier ranked for one position, fairest first, with the
 * rules each would break. `range` is the period fairness is judged over
 * (normally the visible week or month).
 */
export async function rankCandidates(database: SchedulerDB, target: { dutyId: string; date: string; assignmentId?: string }, range: { from: string; to: string }): Promise<ReplacementCandidate[]> {
  const [soldiers, duties, fairness, rules] = await Promise.all([database.soldiers.toArray(), database.duties.toArray(), loadFairnessSettings(database), loadSchedulingRules(database)]);
  const from = target.date < range.from ? target.date : range.from;
  const to = target.date > range.to ? target.date : range.to;
  const input = await loadEngineInput(database, {
    soldierIds: soldiers.filter((s) => !s.deletedAt && s.status === 'active').map((s) => s.id),
    dutyIds: duties.filter((d) => d.isActive && !d.deletedAt && !d.isTemplate).map((d) => d.id),
    startDate: from,
    endDate: to,
    lookbackDays: rules.lookbackDays,
    seed: 1,
    weights: weightsFromSettings(fairness),
    generate: false,
  });
  return rankReplacements(input, target);
}

// ---------- Edits ----------

async function getRow(database: SchedulerDB, id: string): Promise<Assignment> {
  const row = await database.assignments.get(id);
  if (!row || row.deletedAt) throw new EditError('Η ανάθεση δεν βρέθηκε. Ίσως διαγράφηκε.');
  return row;
}

async function getSoldier(database: SchedulerDB, id: string): Promise<Soldier> {
  const s = await database.soldiers.get(id);
  if (!s || s.deletedAt) throw new EditError('Ο στρατιώτης δεν βρέθηκε.');
  return s;
}

async function getDuty(database: SchedulerDB, id: string): Promise<Duty> {
  const d = await database.duties.get(id);
  if (!d || d.deletedAt) throw new EditError('Η υπηρεσία δεν βρέθηκε.');
  return d;
}

function assertUnlocked(rows: Assignment[]): void {
  if (rows.some((r) => r.isLocked)) throw new EditError('Η ανάθεση είναι κλειδωμένη. Ξεκλειδώστε την πρώτα.');
}

async function assertNotInSlot(database: SchedulerDB, soldierId: string, dutyId: string, date: string, ignore: string[] = []): Promise<void> {
  const clash = await database.assignments.where('[date+dutyId]').equals([date, dutyId]).filter((a) => !a.deletedAt && a.soldierId === soldierId && !ignore.includes(a.id)).first();
  if (clash) throw new EditError('Ο στρατιώτης είναι ήδη σε αυτή την υπηρεσία την ίδια ημέρα.');
}

function overrideNote(notes: string, conflicts: ChangeConflict[]): string {
  if (!conflicts.length) return notes;
  const text = `Παράκαμψη κανόνων: ${[...new Set(conflicts.flatMap((c) => c.violations))].map((v) => VIOLATION_REASONS[v]).join(', ')}.`;
  return notes ? `${notes}\n${text}` : text;
}

async function guardConflicts(database: SchedulerDB, before: Assignment[], after: Assignment[], opts: EditOptions): Promise<ChangeConflict[]> {
  const conflicts = await checkChange(database, before, after);
  if (conflicts.length && !opts.allowConflicts) throw new ConflictError(conflicts);
  return conflicts;
}

const label = (duty: Pick<Duty, 'name'> | string, date: string) => `${typeof duty === 'string' ? duty : duty.name} ${formatDateEl(date, 'dd/MM')}`;

export interface AddInput {
  dutyId: string;
  date: string;
  soldierId: string;
  notes?: string;
}

/** Builds (without saving) a manual assignment row for a duty occurrence. */
export function draftAssignment(duty: Duty, soldier: Soldier, date: string, notes = ''): Assignment {
  const now = nowIso();
  const slot = buildSlot(duty, date);
  return {
    id: newId(),
    soldierId: soldier.id,
    dutyId: duty.id,
    date,
    start: slot.start,
    end: slot.end,
    isLocked: false,
    source: 'manual',
    notes,
    dutyNameSnapshot: duty.name,
    soldierNameSnapshot: soldier.fullName,
    scheduleRunId: null,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  };
}

export async function addAssignment(database: SchedulerDB, p: AddInput, opts: EditOptions = {}): Promise<Change> {
  const [duty, soldier] = await Promise.all([getDuty(database, p.dutyId), getSoldier(database, p.soldierId)]);
  await assertNotInSlot(database, soldier.id, duty.id, p.date);
  const row = draftAssignment(duty, soldier, p.date, p.notes?.trim() ?? '');
  const conflicts = await guardConflicts(database, [], [row], opts);
  row.notes = overrideNote(row.notes, conflicts);
  return commit(database, `Ανάθεση ${label(duty, p.date)}: ${soldier.fullName}${conflicts.length ? ' (παράκαμψη κανόνων)' : ''}`, [], [row]);
}

export interface ChangeSoldierOptions extends EditOptions {
  /**
   * Record the change as a replacement ("Αντικατάσταση"): the assignment is
   * marked as a replacement and a row is written to the replacement history.
   * Without it the change is a plain correction.
   */
  replacement?: { reason: string };
}

/** Gives an assignment to another soldier (same duty and day). */
export async function changeSoldier(database: SchedulerDB, assignmentId: string, soldierId: string, opts: ChangeSoldierOptions = {}): Promise<Change> {
  const row = await getRow(database, assignmentId);
  assertUnlocked([row]);
  if (row.soldierId === soldierId) throw new EditError('Ο στρατιώτης έχει ήδη αυτή την ανάθεση.');
  const soldier = await getSoldier(database, soldierId);
  await assertNotInSlot(database, soldierId, row.dutyId, row.date, [row.id]);
  const now = nowIso();
  const next: Assignment = { ...row, soldierId, soldierNameSnapshot: soldier.fullName, source: opts.replacement ? 'replacement' : 'manual', updatedAt: now };
  const conflicts = await guardConflicts(database, [row], [next], opts);
  const where = label(row.dutyNameSnapshot, row.date);
  if (!opts.replacement) {
    next.notes = overrideNote(row.notes, conflicts);
    return commit(database, `Αλλαγή στρατιώτη ${where}: ${row.soldierNameSnapshot} → ${soldier.fullName}`, [row], [next]);
  }
  const reason = opts.replacement.reason.trim();
  const original = (await database.soldiers.get(row.soldierId))?.fullName ?? row.soldierNameSnapshot;
  const note = `Αντικατάσταση του/της ${original}${reason ? `: ${reason}` : ''}.`;
  next.notes = overrideNote(row.notes ? `${row.notes}
${note}` : note, conflicts);
  const record: Replacement = { id: newId(), assignmentId: row.id, dutyId: row.dutyId, date: row.date, originalSoldierId: row.soldierId, replacementSoldierId: soldierId, reason, createdAt: now };
  const text = `Αντικατάσταση ${where}: ${original} → ${soldier.fullName}${reason ? ` (${reason})` : ''}${conflicts.length ? ' (παράκαμψη κανόνων)' : ''}`;
  const change = await commit(database, text, [row], [next], async () => {
    await database.replacements.add(record);
    await logActivity('replacement', `${text}.`, database);
  });
  return { ...change, replacements: [record] };
}

interface Plan {
  label: string;
  before: Assignment[];
  after: Assignment[];
}

async function planMove(database: SchedulerDB, assignmentId: string, to: { dutyId: string; date: string }): Promise<Plan> {
  const row = await getRow(database, assignmentId);
  assertUnlocked([row]);
  if (row.dutyId === to.dutyId && row.date === to.date) throw new EditError('Επιλέξτε διαφορετική υπηρεσία ή ημέρα.');
  const duty = await getDuty(database, to.dutyId);
  await assertNotInSlot(database, row.soldierId, duty.id, to.date, [row.id]);
  const slot = buildSlot(duty, to.date);
  const next: Assignment = { ...row, dutyId: duty.id, dutyNameSnapshot: duty.name, date: to.date, start: slot.start, end: slot.end, source: 'manual', updatedAt: nowIso() };
  return { label: `Μετακίνηση ${row.soldierNameSnapshot}: ${label(row.dutyNameSnapshot, row.date)} → ${label(duty, to.date)}`, before: [row], after: [next] };
}

async function planSwap(database: SchedulerDB, aId: string, bId: string): Promise<Plan> {
  const [a, b] = await Promise.all([getRow(database, aId), getRow(database, bId)]);
  assertUnlocked([a, b]);
  if (a.soldierId === b.soldierId) throw new EditError('Οι δύο αναθέσεις έχουν τον ίδιο στρατιώτη.');
  await assertNotInSlot(database, b.soldierId, a.dutyId, a.date, [a.id, b.id]);
  await assertNotInSlot(database, a.soldierId, b.dutyId, b.date, [a.id, b.id]);
  const now = nowIso();
  const nextA: Assignment = { ...a, soldierId: b.soldierId, soldierNameSnapshot: b.soldierNameSnapshot, source: 'manual', updatedAt: now };
  const nextB: Assignment = { ...b, soldierId: a.soldierId, soldierNameSnapshot: a.soldierNameSnapshot, source: 'manual', updatedAt: now };
  return { label: `Ανταλλαγή: ${a.soldierNameSnapshot} (${label(a.dutyNameSnapshot, a.date)}) ↔ ${b.soldierNameSnapshot} (${label(b.dutyNameSnapshot, b.date)})`, before: [a, b], after: [nextA, nextB] };
}

async function commitPlan(database: SchedulerDB, plan: Plan, opts: EditOptions): Promise<Change> {
  const conflicts = await guardConflicts(database, plan.before, plan.after, opts);
  const after = plan.after.map((r) => ({ ...r, notes: overrideNote(plan.before.find((b) => b.id === r.id)?.notes ?? r.notes, conflicts.filter((c) => c.assignmentId === r.id)) }));
  return commit(database, `${plan.label}${conflicts.length ? ' (παράκαμψη κανόνων)' : ''}`, plan.before, after);
}

export type Preview = { ok: true; conflicts: ChangeConflict[] } | { ok: false; error: string };

async function preview(database: SchedulerDB, make: () => Promise<Plan>): Promise<Preview> {
  try {
    const plan = await make();
    return { ok: true, conflicts: await checkChange(database, plan.before, plan.after) };
  } catch (e) {
    if (e instanceof EditError) return { ok: false, error: e.message };
    throw e;
  }
}

/** Moves a soldier's assignment to another duty and/or day. */
export async function moveAssignment(database: SchedulerDB, assignmentId: string, to: { dutyId: string; date: string }, opts: EditOptions = {}): Promise<Change> {
  return commitPlan(database, await planMove(database, assignmentId, to), opts);
}

export function previewMove(database: SchedulerDB, assignmentId: string, to: { dutyId: string; date: string }): Promise<Preview> {
  return preview(database, () => planMove(database, assignmentId, to));
}

/** Swaps the soldiers of two assignments. */
export async function swapSoldiers(database: SchedulerDB, aId: string, bId: string, opts: EditOptions = {}): Promise<Change> {
  return commitPlan(database, await planSwap(database, aId, bId), opts);
}

export function previewSwap(database: SchedulerDB, aId: string, bId: string): Promise<Preview> {
  return preview(database, () => planSwap(database, aId, bId));
}

export async function removeAssignments(database: SchedulerDB, ids: string[]): Promise<Change> {
  const rows = await Promise.all(ids.map((id) => getRow(database, id)));
  if (!rows.length) throw new EditError('Δεν επιλέχθηκαν αναθέσεις.');
  assertUnlocked(rows);
  const what = rows.length === 1 ? `${label(rows[0].dutyNameSnapshot, rows[0].date)}: ${rows[0].soldierNameSnapshot}` : `${rows.length} αναθέσεις`;
  return commit(database, `Διαγραφή ${what}`, rows, []);
}

export async function setLocked(database: SchedulerDB, ids: string[], locked: boolean): Promise<Change | null> {
  const rows = (await database.assignments.bulkGet(ids)).filter((a): a is Assignment => !!a && !a.deletedAt && a.isLocked !== locked);
  if (!rows.length) return null;
  const now = nowIso();
  const next = rows.map((r) => ({ ...r, isLocked: locked, updatedAt: now }));
  return commit(database, `${locked ? 'Κλείδωμα' : 'Ξεκλείδωμα'} ${rows.length} ${rows.length === 1 ? 'ανάθεσης' : 'αναθέσεων'}`, rows, next);
}

/** Saves a change computed elsewhere (e.g. a regeneration), with extra writes in the same transaction. */
export function commitChange(database: SchedulerDB, label: string, before: Assignment[], after: Assignment[], extra?: () => Promise<void>): Promise<Change> {
  return commit(database, label, before, after, extra);
}

// ---------- Finalization ----------

export async function finalizePeriod(database: SchedulerDB, from: string, to: string, notes = ''): Promise<FinalizedPeriod> {
  if (from > to) throw new EditError('Μη έγκυρη περίοδος.');
  let record!: FinalizedPeriod;
  await database.transaction('rw', [database.assignments, database.finalizedPeriods, database.activityLog], async () => {
    const rows = await assignmentsBetween(database, from, to);
    const toLock = rows.filter((a) => !a.isLocked);
    const now = nowIso();
    await database.assignments.bulkPut(toLock.map((a) => ({ ...a, isLocked: true, updatedAt: now })));
    record = { id: newId(), startDate: from, endDate: to, finalizedAt: now, lockedAssignmentIds: toLock.map((a) => a.id), notes: notes.trim() };
    await database.finalizedPeriods.add(record);
    await logActivity('schedule', `Οριστικοποίηση προγράμματος ${formatDateEl(from, 'dd/MM')}–${formatDateEl(to, 'dd/MM/yyyy')} (${rows.length} αναθέσεις).`, database);
  });
  return record;
}

/** Lifts every finalization overlapping [from, to]; unlocks only what they locked. Returns how many were lifted. */
export async function unfinalizePeriods(database: SchedulerDB, from: string, to: string): Promise<number> {
  let count = 0;
  await database.transaction('rw', [database.assignments, database.finalizedPeriods, database.activityLog], async () => {
    const periods = await finalizedOverlapping(database, from, to);
    count = periods.length;
    if (!count) return;
    const ids = [...new Set(periods.flatMap((p) => p.lockedAssignmentIds))];
    const rows = (await database.assignments.bulkGet(ids)).filter((a): a is Assignment => !!a && a.isLocked);
    const now = nowIso();
    await database.assignments.bulkPut(rows.map((a) => ({ ...a, isLocked: false, updatedAt: now })));
    await database.finalizedPeriods.bulkDelete(periods.map((p) => p.id));
    const span = `${formatDateEl(periods[0].startDate, 'dd/MM')}–${formatDateEl(periods.reduce((m, p) => (p.endDate > m ? p.endDate : m), periods[0].endDate), 'dd/MM/yyyy')}`;
    await logActivity('schedule', `Άρση οριστικοποίησης ${span}.`, database);
  });
  return count;
}
