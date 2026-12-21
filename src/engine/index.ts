import { buildSoldierReports, fixedConflicts } from './explain';
import { soldierCost, totalCost } from './fairness';
import { collectUnfilled, computeCandidates, filledCounts } from './feasibility';
import { allPositions, greedyFill } from './greedy';
import { localSearch } from './localSearch';
import { buildModel } from './model';
import { ALGORITHM_VERSION, EngineCancelledError, type EngineAssignment, type EngineInput, type EngineOptions, type EngineResult, type RunHooks } from './types';
import { validateEngineInput } from './validate';

export * from './types';
export { rankReplacements, type ReplacementCandidate, type ReplacementTarget } from './replacement';
export { VIOLATION_LABELS, VIOLATION_REASONS, type ViolationCode } from './constraints';
export { auditAssignments, type AssignmentAudit } from './audit';
export { CRITERIA, normalizeWeights } from './fairness';
export { MAX_PERIOD_DAYS } from './validate';

export const DEFAULT_ENGINE_OPTIONS: EngineOptions = {
  seed: 1,
  lookbackDays: 30,
  exitBlocksDuty: true,
  preferStayForDuty: true,
  generate: true,
  maxPasses: 40,
  timeLimitMs: 20000,
};

/**
 * Builds a schedule (or, with `generate: false`, only evaluates the existing
 * one). Steps: validate → index → feasibility pre-pass → greedy fill →
 * local search → retry unfilled → explain. Deterministic for a given input.
 */
export function runEngine(input: EngineInput, hooks: RunHooks = {}): EngineResult {
  const now = hooks.now ?? (() => Date.now());
  const started = now();
  const report = (phase: 'prepare' | 'greedy' | 'improve' | 'finalize', percent: number) => hooks.onProgress?.({ phase, percent: Math.round(percent) });
  const cancelCheck = () => {
    if (hooks.shouldCancel?.()) throw new EngineCancelledError();
  };

  report('prepare', 0);
  validateEngineInput(input);
  const model = buildModel(input);
  computeCandidates(model);
  for (const s of model.soldiers) s.cost = soldierCost(model, s);
  const warnings = [...model.warnings, ...fixedConflicts(model)];
  report('prepare', 5);

  let initialCost = totalCost(model);
  let passes = 0;
  let improvements = 0;
  let timedOut = false;

  if (input.options.generate) {
    const positions = allPositions(model);
    report('greedy', 5);
    const missed = greedyFill(model, positions, (done, total) => {
      if (done % 32 === 0) {
        cancelCheck();
        report('greedy', 5 + (45 * done) / total);
      }
    });
    initialCost = totalCost(model);
    report('improve', 50);
    const ls = localSearch(model, {
      maxPasses: input.options.maxPasses,
      deadline: started + input.options.timeLimitMs,
      now,
      shouldCancel: hooks.shouldCancel,
      onPass: (pass) => report('improve', 50 + (45 * pass) / Math.max(1, input.options.maxPasses)),
    });
    passes = ls.passes;
    improvements = ls.improvements;
    timedOut = ls.timedOut;
    // Moves may have freed someone for a position that found nobody earlier.
    if (missed.length) greedyFill(model, missed);
    if (timedOut) warnings.push('Η βελτιστοποίηση σταμάτησε στο χρονικό όριο: το πρόγραμμα είναι έγκυρο αλλά ίσως όχι το πιο δίκαιο δυνατό.');
  }

  report('finalize', 95);
  const assignments: EngineAssignment[] = [];
  for (const s of model.soldiers) {
    for (const it of s.items) {
      if (it.kind !== 'new') continue;
      const slot = model.slots[it.slotIndex];
      assignments.push({ slotKey: slot.key, soldierId: s.soldier.id, dutyId: slot.dutyId, date: slot.date, start: slot.start, end: slot.end });
    }
  }
  const nameOf = new Map(model.soldiers.map((s) => [s.soldier.id, s.soldier.name]));
  assignments.sort((a, b) => a.start.localeCompare(b.start) || a.dutyId.localeCompare(b.dutyId) || (nameOf.get(a.soldierId) ?? '').localeCompare(nameOf.get(b.soldierId) ?? '', 'el') || a.soldierId.localeCompare(b.soldierId));

  const filled = filledCounts(model);
  const coverage = model.slots.reduce((acc, slot) => ({ required: acc.required + slot.required, filled: acc.filled + Math.min(slot.required, filled[slot.index]) }), { required: 0, filled: 0 });
  const soldierReports = buildSoldierReports(model);
  const fairnessScore = soldierReports.length ? Math.round(soldierReports.reduce((sum, r) => sum + r.score, 0) / soldierReports.length) : null;

  const result: EngineResult = {
    algorithmVersion: ALGORITHM_VERSION,
    assignments,
    unfilled: collectUnfilled(model),
    warnings,
    soldierReports,
    fairnessScore,
    coverage,
    stats: { passes, improvements, durationMs: Math.round(now() - started), timedOut, initialCost: round3(initialCost), finalCost: round3(totalCost(model)) },
  };
  report('finalize', 100);
  return result;
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}
