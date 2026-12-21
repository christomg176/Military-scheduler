import { checkDynamic } from './constraints';
import { soldierCost } from './fairness';
import { insertSorted, makeSlotItem, type Model, type SlotCtx, type SoldierCtx } from './model';

export const EPS = 1e-9;

export interface Position {
  slot: SlotCtx;
  /** Position index inside the slot (0-based, among open positions). */
  pos: number;
}

export function positionUid(p: Position): string {
  return `n:${p.slot.index}:${p.pos}`;
}

/**
 * Order: scarce slots first (few candidates per open position), then
 * chronological. Scarce slots get first pick of the soldiers who can do them.
 */
export function greedyOrder(model: Model): SlotCtx[] {
  const bucket = (s: SlotCtx) => Math.min(3, Math.floor(s.candidates.length / Math.max(1, s.open)));
  return model.slots
    .filter((s) => s.open > 0)
    .sort((a, b) => bucket(a) - bucket(b) || a.startMin - b.startMin || (a.dutyId < b.dutyId ? -1 : a.dutyId > b.dutyId ? 1 : 0));
}

/** Best candidate for a position: lowest marginal cost, ties broken by the seeded order. */
export function bestCandidate(model: Model, p: Position): { soldier: SoldierCtx; cost: number } | null {
  const uid = positionUid(p);
  let best: { soldier: SoldierCtx; cost: number; delta: number } | null = null;
  for (const idx of p.slot.candidates) {
    const s = model.soldiers[idx];
    if (checkDynamic(s, p.slot) !== null) continue;
    const items = insertSorted(s.items, makeSlotItem(p.slot, s.soldier.id, uid));
    const cost = soldierCost(model, s, items);
    const delta = cost - s.cost;
    if (!best || delta < best.delta - EPS || (Math.abs(delta - best.delta) <= EPS && s.tieRank < best.soldier.tieRank)) {
      best = { soldier: s, cost, delta };
    }
  }
  return best && { soldier: best.soldier, cost: best.cost };
}

export function place(model: Model, p: Position, s: SoldierCtx, cost?: number): void {
  s.items = insertSorted(s.items, makeSlotItem(p.slot, s.soldier.id, positionUid(p)));
  s.cost = cost ?? soldierCost(model, s);
}

/** Fills positions one by one. Returns the positions that found nobody. */
export function greedyFill(model: Model, positions: Position[], tick?: (done: number, total: number) => void): Position[] {
  const missed: Position[] = [];
  positions.forEach((p, i) => {
    const best = bestCandidate(model, p);
    if (best) place(model, p, best.soldier, best.cost);
    else missed.push(p);
    tick?.(i + 1, positions.length);
  });
  return missed;
}

export function allPositions(model: Model): Position[] {
  const out: Position[] = [];
  for (const slot of greedyOrder(model)) for (let pos = 0; pos < slot.open; pos++) out.push({ slot, pos });
  return out;
}
