import type { AvailabilityType, ExitStatus, FairnessCriterion, SoldierRestrictions } from '../validation/schemas';
import type { SlotDuty } from './slots';

/**
 * Engine data contracts. The engine is pure TypeScript: no DOM, no Dexie.
 * The service layer builds an `EngineInput` from the database and saves the
 * `EngineResult`; the same input/output also crosses the Web Worker boundary,
 * so everything here must be structured-clone friendly (plain objects only).
 */

export const ALGORITHM_VERSION = 'greedy-ls/1';

/** Difficulty at or above this counts as "difficult"; at or below EASY_MAX as "easy". */
export const DIFFICULT_MIN = 4;
export const EASY_MAX = 2;

export interface EngineSoldier {
  id: string;
  name: string;
  active: boolean;
  /** Empty = eligible for every duty. */
  eligibleDutyIds: string[];
  excludedDutyIds: string[];
  qualificationIds: string[];
  restrictions: SoldierRestrictions;
}

export interface EngineDuty extends SlotDuty {
  minRestBeforeHours: number;
  minRestAfterHours: number;
  /** Empty = every soldier eligible. */
  eligibleSoldierIds: string[];
  excludedSoldierIds: string[];
  /** Only live qualification ids: the service drops deleted ones. */
  requiredQualificationIds: string[];
  rotation: { avoidRepeatDays: number; mandatory: boolean };
}

export interface EngineAvailability {
  soldierId: string;
  startDate: string;
  endDate: string;
  type: AvailabilityType;
}

export interface EngineExit {
  soldierId: string;
  date: string;
  status: ExitStatus;
}

/**
 * An assignment that already exists and is kept. Inside the period it counts
 * toward load and fills its slot; outside the period it only matters for
 * rest/overlap/rotation rules and historical load.
 */
export interface ExistingAssignment {
  id: string;
  soldierId: string;
  dutyId: string;
  date: string;
  start: string;
  end: string;
  locked: boolean;
}

/** Fairness weights in percent (0–100). Disabled criteria are passed as 0. */
export type Weights = Record<FairnessCriterion, number>;

export interface EngineOptions {
  /** Seed for tie-breaking. Same input + same seed = same schedule. */
  seed: number;
  /** Days before the period whose assignments count as historical load. 0 = ignore history. */
  lookbackDays: number;
  /** An Εξοδούχος cannot take a duty touching their exit day. */
  exitBlocksDuty: boolean;
  /** Soldiers marked Αδειούχος on a day get a small preference for that day's duties. */
  preferStayForDuty: boolean;
  /** false = only evaluate the existing assignments (fairness report), never add. */
  generate: boolean;
  /** Upper bound on local-search passes. */
  maxPasses: number;
  /** Safety net; when hit the best schedule so far is returned with a warning. */
  timeLimitMs: number;
}

export interface EngineInput {
  startDate: string;
  endDate: string;
  /** The pool of soldiers that may receive new assignments. */
  soldiers: EngineSoldier[];
  /** Catalog of every known duty, including deleted/inactive ones (for history lookups). */
  duties: EngineDuty[];
  /** Which duties to schedule in this run. */
  dutyIds: string[];
  /**
   * Optional: only these slots (`dutyId|date`) are scheduled; the rest of the
   * period counts toward fairness but gets no new assignments. Used by partial
   * regeneration of a day, a duty or a selection.
   */
  slotKeys?: string[];
  availability: EngineAvailability[];
  exits: EngineExit[];
  existing: ExistingAssignment[];
  weights: Weights;
  options: EngineOptions;
}

export interface EngineProgress {
  phase: 'prepare' | 'greedy' | 'improve' | 'finalize';
  /** 0–100 */
  percent: number;
}

export interface RunHooks {
  onProgress?: (p: EngineProgress) => void;
  /** Polled during long loops; returning true aborts with `EngineCancelledError`. */
  shouldCancel?: () => boolean;
  /** Clock override for tests. */
  now?: () => number;
}

export interface EngineAssignment {
  slotKey: string;
  soldierId: string;
  dutyId: string;
  date: string;
  start: string;
  end: string;
}

export interface ReasonCount {
  code: string;
  label: string;
  count: number;
}

export interface UnfilledSlot {
  slotKey: string;
  dutyId: string;
  dutyName: string;
  date: string;
  start: string;
  end: string;
  required: number;
  filled: number;
  /** Soldiers who could still have taken it (normally 0). */
  available: number;
  reasons: ReasonCount[];
  /** e.g. "Πύλη 12/01: απαιτούνται 2, διαθέσιμοι 1 — σε άδεια/απουσία: 3, μη επιλέξιμοι: 2" */
  message: string;
}

export interface SoldierReport {
  soldierId: string;
  name: string;
  total: number;
  difficult: number;
  easy: number;
  night: number;
  weekend: number;
  hours: number;
  /** Assignments that existed before this run (locked or kept). */
  fixed: number;
  periodDays: number;
  availableDays: number;
  historyCount: number;
  /** Fair-share expectation for the total, given availability. */
  expectedTotal: number;
  /** 0–100, 100 = exactly the fair share. */
  score: number;
  explanations: string[];
}

export interface EngineStats {
  passes: number;
  improvements: number;
  durationMs: number;
  timedOut: boolean;
  initialCost: number;
  finalCost: number;
}

export interface EngineResult {
  algorithmVersion: string;
  /** New assignments only (existing ones are unchanged). */
  assignments: EngineAssignment[];
  unfilled: UnfilledSlot[];
  warnings: string[];
  soldierReports: SoldierReport[];
  /** Average soldier score, null when no soldiers. */
  fairnessScore: number | null;
  coverage: { required: number; filled: number };
  stats: EngineStats;
}

export class EngineCancelledError extends Error {
  constructor() {
    super('Η δημιουργία ακυρώθηκε.');
    this.name = 'EngineCancelledError';
  }
}

export class EngineInputError extends Error {
  constructor(public readonly problems: string[]) {
    super(`Μη έγκυρα δεδομένα προγραμματισμού: ${problems.join('· ')}`);
    this.name = 'EngineInputError';
  }
}
