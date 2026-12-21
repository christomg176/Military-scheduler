import { checkAll, VIOLATION_REASONS, type ViolationCode } from './constraints';
import { periodCounts, soldierCost } from './fairness';
import { buildModel, insertSorted, makeSlotItem, toSlotCtx, type SlotCtx } from './model';
import { buildSlot } from './slots';
import type { EngineInput } from './types';

export interface ReplacementCandidate {
  soldierId: string;
  name: string;
  feasible: boolean;
  violation: ViolationCode | null;
  /** Greek reason when not feasible. */
  reason: string | null;
  /** Increase in fairness cost if this soldier takes the duty (lower = fairer). */
  costIncrease: number;
  /** Duties the soldier already has in the period. */
  periodTotal: number;
}

export interface ReplacementTarget {
  dutyId: string;
  date: string;
  /** The assignment being replaced; it is treated as removed. */
  assignmentId?: string;
}

/**
 * Ranks every pool soldier for one duty occurrence: feasible soldiers first,
 * fairest first. Uses the same rules and cost model as schedule generation.
 */
export function rankReplacements(input: EngineInput, target: ReplacementTarget): ReplacementCandidate[] {
  const model = buildModel({
    ...input,
    dutyIds: [...new Set([...input.dutyIds, target.dutyId])],
    existing: input.existing.filter((a) => a.id !== target.assignmentId),
    options: { ...input.options, generate: false },
  });
  const duty = model.dutyById.get(target.dutyId);
  if (!duty) return [];
  const slot: SlotCtx = model.slotByKey.get(`${target.dutyId}|${target.date}`) ?? toSlotCtx(buildSlot(duty, target.date), -1, duty);
  const opts = { exitBlocksDuty: input.options.exitBlocksDuty };

  const ranked = model.soldiers.map((s) => {
    s.cost = soldierCost(model, s);
    const violation = checkAll(s, slot, opts);
    const items = insertSorted(s.items, makeSlotItem(slot, s.soldier.id, 'candidate'));
    return {
      tieRank: s.tieRank,
      candidate: {
        soldierId: s.soldier.id,
        name: s.soldier.name,
        feasible: violation === null,
        violation,
        reason: violation ? VIOLATION_REASONS[violation] : null,
        costIncrease: Math.round((soldierCost(model, s, items) - s.cost) * 1000) / 1000,
        periodTotal: periodCounts(s).total,
      } satisfies ReplacementCandidate,
    };
  });

  ranked.sort((a, b) => {
    if (a.candidate.feasible !== b.candidate.feasible) return a.candidate.feasible ? -1 : 1;
    if (a.candidate.feasible) return a.candidate.costIncrease - b.candidate.costIncrease || a.tieRank - b.tieRank;
    return a.candidate.name.localeCompare(b.candidate.name, 'el');
  });
  return ranked.map((r) => r.candidate);
}
