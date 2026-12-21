import { logActivity } from '../db/activity';
import type { SchedulerDB } from '../db/schema';
import { DEFAULT_APP_SETTINGS, DEFAULT_FAIRNESS, buildDefaultFairness } from '../db/seed';
import { getSetting } from '../db/settings';
import { DEFAULT_ENGINE_OPTIONS, runEngine, type EngineDuty, type EngineInput, type EngineResult, type EngineSoldier, type Weights } from '../engine';
import { CRITERIA } from '../engine/fairness';
import { addDaysIso, formatDateEl } from '../lib/dates';
import { newId, nowIso } from '../lib/ids';
import type { Assignment, Duty, FairnessSetting, FinalizedPeriod, SchedulingHistory, Soldier } from '../validation/schemas';
import type { Change } from './editing';

/** replace = unlocked assignments of the chosen duties in the period are regenerated; keep = only gaps are filled. */
export type GenerationMode = 'replace' | 'keep';

export interface GenerationParams {
  startDate: string;
  endDate: string;
  soldierIds: string[];
  dutyIds: string[];
  lookbackDays: number;
  seed: number;
  mode: GenerationMode;
  weights: Weights;
}

export interface SchedulingRules {
  exitBlocksDuty: boolean;
  preferStayForDuty: boolean;
  lookbackDays: number;
}

/** Context loaded around the period: rest rules look this far beyond its edges. */
const CONTEXT_DAYS = 7;

export async function loadFairnessSettings(database: SchedulerDB): Promise<FairnessSetting[]> {
  const rows = new Map((await database.fairnessSettings.toArray()).map((r) => [r.id, r]));
  return buildDefaultFairness().map((d) => rows.get(d.id) ?? d);
}

/** Disabled criteria count as weight 0. */
export function weightsFromSettings(rows: FairnessSetting[]): Weights {
  const w = { ...DEFAULT_FAIRNESS };
  for (const c of CRITERIA) {
    const r = rows.find((x) => x.id === c);
    if (r) w[c] = r.enabled ? r.weight : 0;
  }
  return w;
}

export async function saveFairnessSettings(database: SchedulerDB, rows: FairnessSetting[]): Promise<void> {
  await database.fairnessSettings.bulkPut(rows.map((r) => ({ id: r.id, weight: Math.max(0, Math.min(100, Math.round(r.weight))), enabled: r.enabled })));
}

export async function loadSchedulingRules(database: SchedulerDB): Promise<SchedulingRules> {
  const [exitBlocksDuty, preferStayForDuty, lookbackDays] = await Promise.all([
    getSetting<boolean>('exitBlocksDuty', DEFAULT_APP_SETTINGS.exitBlocksDuty, database),
    getSetting<boolean>('preferStayForDuty', DEFAULT_APP_SETTINGS.preferStayForDuty, database),
    getSetting<number>('lookbackDays', DEFAULT_APP_SETTINGS.lookbackDays, database),
  ]);
  return { exitBlocksDuty, preferStayForDuty, lookbackDays };
}

export function toEngineSoldier(s: Soldier): EngineSoldier {
  return {
    id: s.id,
    name: s.fullName,
    active: s.status === 'active' && !s.deletedAt,
    eligibleDutyIds: s.eligibleDutyIds,
    excludedDutyIds: s.excludedDutyIds,
    qualificationIds: s.qualificationIds,
    restrictions: s.restrictions,
  };
}

/** Requirements on deleted qualifications are ignored (nobody could ever meet them). */
export function toEngineDuty(d: Duty, liveQualificationIds: Set<string>): EngineDuty {
  return {
    id: d.id,
    name: d.name,
    category: d.category,
    isActive: d.isActive,
    deletedAt: d.deletedAt,
    isTemplate: d.isTemplate,
    requiredPersonnel: d.requiredPersonnel,
    startTime: d.startTime,
    endTime: d.endTime,
    difficulty: d.difficulty,
    importance: d.importance,
    isNight: d.isNight,
    isWeekend: d.isWeekend,
    recurrence: d.recurrence,
    minRestBeforeHours: d.minRestBeforeHours,
    minRestAfterHours: d.minRestAfterHours,
    eligibleSoldierIds: d.eligibleSoldierIds,
    excludedSoldierIds: d.excludedSoldierIds,
    requiredQualificationIds: d.requiredQualificationIds.filter((q) => liveQualificationIds.has(q)),
    rotation: d.rotation,
  };
}

/** Assignments the given run would delete and regenerate (replace mode). */
export function isReplaceable(a: Assignment, p: Pick<GenerationParams, 'startDate' | 'endDate' | 'dutyIds' | 'mode'>): boolean {
  return p.mode === 'replace' && !a.isLocked && a.date >= p.startDate && a.date <= p.endDate && p.dutyIds.includes(a.dutyId);
}

export async function assignmentsBetween(database: SchedulerDB, from: string, to: string): Promise<Assignment[]> {
  return database.assignments.where('date').between(from, to, true, true).filter((a) => !a.deletedAt).toArray();
}

/** Finalized periods that share at least one day with [from, to]. */
export async function finalizedOverlapping(database: SchedulerDB, from: string, to: string): Promise<FinalizedPeriod[]> {
  const rows = await database.finalizedPeriods.where('startDate').belowOrEqual(to).filter((p) => p.endDate >= from).toArray();
  return rows.sort((a, b) => a.startDate.localeCompare(b.startDate));
}

export async function existingInPeriod(database: SchedulerDB, startDate: string, endDate: string, dutyIds: string[]): Promise<{ total: number; locked: number }> {
  const rows = (await assignmentsBetween(database, startDate, endDate)).filter((a) => dutyIds.includes(a.dutyId));
  return { total: rows.length, locked: rows.filter((a) => a.isLocked).length };
}

export interface InputOptions {
  /** Pool of soldiers that may receive assignments. */
  soldierIds: string[];
  dutyIds: string[];
  startDate: string;
  endDate: string;
  lookbackDays: number;
  seed: number;
  weights: Weights;
  generate: boolean;
  /** Assignments to leave out (they are about to be replaced). */
  drop?: (a: Assignment) => boolean;
  /** Hypothetical rows to add (used to check an edit before saving it). */
  extra?: Assignment[];
  /** Keep soft-deleted soldiers in the pool (conflict checks of history). */
  includeDeletedSoldiers?: boolean;
  /** Restrict generation to these slots (`dutyId|date`). */
  slotKeys?: string[];
}

export function toExisting(a: Assignment): EngineInput['existing'][number] {
  return { id: a.id, soldierId: a.soldierId, dutyId: a.dutyId, date: a.date, start: a.start, end: a.end, locked: a.isLocked };
}

/** Reads everything the engine needs around a period from the database. */
export async function loadEngineInput(database: SchedulerDB, o: InputOptions): Promise<EngineInput> {
  const rules = await loadSchedulingRules(database);
  const historyFrom = addDaysIso(o.startDate, -Math.max(o.lookbackDays, CONTEXT_DAYS));
  const contextTo = addDaysIso(o.endDate, CONTEXT_DAYS);
  const pool = new Set(o.soldierIds);
  const [soldiers, duties, qualifications, availability, exits, assignments] = await Promise.all([
    database.soldiers.toArray(),
    database.duties.toArray(),
    database.qualifications.toArray(),
    database.availability.where('startDate').belowOrEqual(addDaysIso(o.endDate, 1)).filter((a) => !a.deletedAt && a.endDate >= addDaysIso(o.startDate, -1)).toArray(),
    database.exitRecords.where('date').between(addDaysIso(o.startDate, -1), addDaysIso(o.endDate, 1), true, true).filter((e) => !e.deletedAt).toArray(),
    assignmentsBetween(database, historyFrom, contextTo),
  ]);
  const liveQualifications = new Set(qualifications.filter((q) => !q.deletedAt).map((q) => q.id));
  const drop = o.drop ?? (() => false);
  const extraIds = new Set((o.extra ?? []).map((a) => a.id));

  return {
    startDate: o.startDate,
    endDate: o.endDate,
    soldiers: soldiers.filter((s) => pool.has(s.id) && (o.includeDeletedSoldiers || !s.deletedAt)).map(toEngineSoldier),
    duties: duties.map((d) => toEngineDuty(d, liveQualifications)),
    dutyIds: o.dutyIds,
    ...(o.slotKeys ? { slotKeys: o.slotKeys } : {}),
    availability: availability.filter((a) => pool.has(a.soldierId)).map(({ soldierId, startDate, endDate, type }) => ({ soldierId, startDate, endDate, type })),
    exits: exits.filter((e) => pool.has(e.soldierId)).map(({ soldierId, date, status }) => ({ soldierId, date, status })),
    existing: [...assignments.filter((a) => !drop(a) && !extraIds.has(a.id)), ...(o.extra ?? [])].map(toExisting),
    weights: o.weights,
    options: {
      ...DEFAULT_ENGINE_OPTIONS,
      seed: o.seed,
      lookbackDays: o.lookbackDays,
      exitBlocksDuty: rules.exitBlocksDuty,
      preferStayForDuty: rules.preferStayForDuty,
      generate: o.generate,
    },
  };
}

/** Engine input for a generation run, read from the database. */
export function buildEngineInput(database: SchedulerDB, p: GenerationParams): Promise<EngineInput> {
  return loadEngineInput(database, { ...p, generate: true, drop: (a) => isReplaceable(a, p) });
}

export interface SaveOutcome {
  runId: string;
  added: number;
  removed: number;
  /** For undo/redo. */
  change: Change;
}

/**
 * Writes a generated schedule in one transaction: removes the replaced
 * assignments (replace mode), adds the new ones and records the run.
 */
export async function saveGeneratedSchedule(database: SchedulerDB, p: GenerationParams, result: EngineResult): Promise<SaveOutcome> {
  const runId = newId();
  const now = nowIso();
  let doomed: Assignment[] = [];
  let rows: Assignment[] = [];
  await database.transaction('rw', [database.assignments, database.soldiers, database.duties, database.schedulingHistory, database.activityLog, database.finalizedPeriods], async () => {
    const finalized = await finalizedOverlapping(database, p.startDate, p.endDate);
    if (finalized.length) throw new Error(`Η περίοδος περιλαμβάνει οριστικοποιημένο πρόγραμμα (${formatDateEl(finalized[0].startDate, 'dd/MM')}–${formatDateEl(finalized[0].endDate, 'dd/MM/yyyy')}).`);
    if (p.mode === 'replace') {
      doomed = (await assignmentsBetween(database, p.startDate, p.endDate)).filter((a) => isReplaceable(a, p));
      await database.assignments.bulkDelete(doomed.map((a) => a.id));
    }
    const ids = [...new Set(result.assignments.map((a) => a.soldierId))];
    const soldiers = new Map((await database.soldiers.bulkGet(ids)).filter((s): s is Soldier => !!s).map((s) => [s.id, s]));
    const duties = new Map((await database.duties.bulkGet([...new Set(result.assignments.map((a) => a.dutyId))])).filter((d): d is Duty => !!d).map((d) => [d.id, d]));
    rows = result.assignments.map((a): Assignment => ({
      id: newId(),
      soldierId: a.soldierId,
      dutyId: a.dutyId,
      date: a.date,
      start: a.start,
      end: a.end,
      isLocked: false,
      source: 'auto',
      notes: '',
      dutyNameSnapshot: duties.get(a.dutyId)?.name ?? '',
      soldierNameSnapshot: soldiers.get(a.soldierId)?.fullName ?? '',
      scheduleRunId: runId,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    }));
    await database.assignments.bulkAdd(rows);
    const summary = `${rows.length} αναθέσεις · κάλυψη ${result.coverage.filled}/${result.coverage.required}${result.fairnessScore != null ? ` · δικαιοσύνη ${result.fairnessScore}/100` : ''}`;
    const history: SchedulingHistory = {
      id: runId,
      periodStart: p.startDate,
      periodEnd: p.endDate,
      generationDate: now,
      algorithmVersion: result.algorithmVersion,
      fairnessScore: result.fairnessScore,
      configurationSnapshot: {
        mode: p.mode,
        soldierIds: p.soldierIds,
        dutyIds: p.dutyIds,
        lookbackDays: p.lookbackDays,
        seed: p.seed,
        weights: p.weights,
        coverage: result.coverage,
        unfilled: result.unfilled.length,
        warnings: result.warnings,
        stats: result.stats,
        removed: doomed.length,
      },
      summary,
    };
    await database.schedulingHistory.add(history);
    await logActivity('schedule', `Πρόγραμμα ${formatDateEl(p.startDate, 'dd/MM')}–${formatDateEl(p.endDate, 'dd/MM/yyyy')}: ${summary}.`, database);
  });
  const label = `Πρόγραμμα ${formatDateEl(p.startDate, 'dd/MM')}–${formatDateEl(p.endDate, 'dd/MM/yyyy')}`;
  return { runId, added: rows.length, removed: doomed.length, change: { label, before: doomed, after: rows } };
}

/**
 * Fairness of what is already scheduled in a period (nothing is generated).
 * Covers active soldiers plus anyone holding an assignment in the period.
 */
export async function buildFairnessReport(database: SchedulerDB, startDate: string, endDate: string): Promise<EngineResult> {
  const [soldiers, duties, inPeriod, fairness, rules] = await Promise.all([
    database.soldiers.toArray(),
    database.duties.toArray(),
    assignmentsBetween(database, startDate, endDate),
    loadFairnessSettings(database),
    loadSchedulingRules(database),
  ]);
  const holding = new Set(inPeriod.map((a) => a.soldierId));
  const soldierIds = soldiers.filter((s) => !s.deletedAt && (s.status === 'active' || holding.has(s.id))).map((s) => s.id);
  const dutyIds = duties.filter((d) => d.isActive && !d.deletedAt && !d.isTemplate).map((d) => d.id);
  const input = await loadEngineInput(database, { soldierIds, dutyIds, startDate, endDate, lookbackDays: rules.lookbackDays, seed: 1, weights: weightsFromSettings(fairness), generate: false });
  return runEngine(input);
}
