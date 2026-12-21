import type { SchedulerDB } from '../db/schema';
import type { ViolationCode } from '../engine';
import type { Assignment, Replacement } from '../validation/schemas';
import { auditPeriod, finalizedDays } from './editing';
import { assignmentsBetween } from './scheduling';

/** A saved assignment whose soldier can no longer take it (leave, exit, rules…). */
export interface NeedsReplacement {
  assignment: Assignment;
  violations: ViolationCode[];
  /** Belongs to a finalized period: cannot change until it is lifted. */
  finalized: boolean;
}

/** Assignments in [from, to] that break a hard rule, earliest first. */
export async function assignmentsNeedingReplacement(database: SchedulerDB, from: string, to: string): Promise<NeedsReplacement[]> {
  const [audit, rows, closed] = await Promise.all([auditPeriod(database, from, to), assignmentsBetween(database, from, to), finalizedDays(database, from, to)]);
  return rows
    .filter((a) => audit.has(a.id))
    .map((a) => ({ assignment: a, violations: audit.get(a.id)!, finalized: closed.has(a.date) }))
    .sort((x, y) => x.assignment.start.localeCompare(y.assignment.start) || x.assignment.dutyNameSnapshot.localeCompare(y.assignment.dutyNameSnapshot, 'el'));
}

export interface ReplacementEntry {
  record: Replacement;
  dutyName: string;
  originalName: string;
  replacementName: string;
}

/** Every recorded replacement with readable names, newest first. */
export async function replacementHistory(database: SchedulerDB): Promise<ReplacementEntry[]> {
  const [records, soldiers, duties] = await Promise.all([database.replacements.toArray(), database.soldiers.toArray(), database.duties.toArray()]);
  const soldierName = new Map(soldiers.map((s) => [s.id, s.fullName]));
  const dutyName = new Map(duties.map((d) => [d.id, d.name]));
  return records
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((record) => ({
      record,
      dutyName: dutyName.get(record.dutyId) ?? '(άγνωστη υπηρεσία)',
      originalName: soldierName.get(record.originalSoldierId) ?? '(άγνωστος)',
      replacementName: soldierName.get(record.replacementSoldierId) ?? '(άγνωστος)',
    }));
}
