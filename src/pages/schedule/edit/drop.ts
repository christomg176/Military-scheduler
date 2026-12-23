import { db } from '../../../db/schema';
import { moveAssignment, swapSoldiers, type Change, type EditOptions } from '../../../services/editing';

/** What a drag and drop asks for: move a name to another cell, or swap two names. */
export type DropPlan =
  | { kind: 'move'; id: string; to: { dutyId: string; date: string }; label: string }
  | { kind: 'swap'; a: string; b: string; label: string };

export const DROP_SUCCESS: Record<DropPlan['kind'], string> = {
  move: 'Η ανάθεση μετακινήθηκε.',
  swap: 'Η ανταλλαγή ολοκληρώθηκε.',
};

export function applyDrop(plan: DropPlan, opts: EditOptions = {}): Promise<Change> {
  return plan.kind === 'move' ? moveAssignment(db, plan.id, plan.to, opts) : swapSoldiers(db, plan.a, plan.b, opts);
}
