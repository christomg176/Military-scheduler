import { allViolations, type ViolationCode } from './constraints';
import { buildModel, toSlotCtx, type Item, type SlotCtx } from './model';
import { buildSlot } from './slots';
import type { EngineDuty, EngineInput } from './types';

const DAY_MIN = 24 * 60;

export interface AssignmentAudit {
  assignmentId: string;
  violations: ViolationCode[];
}

/** The slot an existing assignment occupies, using its own saved times. */
function itemSlot(it: Item, duty: EngineDuty): SlotCtx {
  const base = toSlotCtx(buildSlot(duty, it.date), -1, duty);
  return {
    ...base,
    startMin: it.startMin,
    endMin: it.endMin,
    firstDay: Math.floor(it.startMin / DAY_MIN),
    lastDay: Math.floor((it.endMin - 1) / DAY_MIN),
  };
}

/**
 * Checks saved assignments inside the period against every hard rule, the
 * same rules generation obeys. Used for live conflict warnings after manual
 * edits, overrides, or later changes such as a new leave record.
 *
 * Only soldiers in `input.soldiers` are checked; pass every soldier who holds
 * an assignment in the period. `onlyIds` limits the result to some assignments.
 */
export function auditAssignments(input: EngineInput, onlyIds?: ReadonlySet<string>): AssignmentAudit[] {
  const model = buildModel({ ...input, options: { ...input.options, generate: false } });
  const opts = { exitBlocksDuty: input.options.exitBlocksDuty };
  const out: AssignmentAudit[] = [];
  for (const s of model.soldiers) {
    for (const it of s.items) {
      if (it.kind !== 'fixed') continue;
      const assignmentId = it.uid.slice(2);
      if (onlyIds && !onlyIds.has(assignmentId)) continue;
      const duty = model.dutyById.get(it.dutyId);
      // A duty missing from the catalog has no rules left except "one place at a time".
      const violations: ViolationCode[] = duty
        ? allViolations(s, itemSlot(it, duty), opts, s.items, it.uid)
        : s.items.some((o) => o.uid !== it.uid && o.startMin < it.endMin && o.endMin > it.startMin)
          ? ['overlap']
          : [];
      if (violations.length) out.push({ assignmentId, violations });
    }
  }
  return out.sort((a, b) => a.assignmentId.localeCompare(b.assignmentId));
}
