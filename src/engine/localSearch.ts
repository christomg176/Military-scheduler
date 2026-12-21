import { checkDynamic } from './constraints';
import { soldierCost } from './fairness';
import { EPS } from './greedy';
import { compareItems, insertSorted, makeSlotItem, removeUid, type Item, type Model, type SlotCtx, type SoldierCtx } from './model';
import { EngineCancelledError } from './types';

/** Swaps are only tried between slots this many days apart (keeps a pass cheap). */
export const SWAP_WINDOW_DAYS = 3;

interface Placed {
  uid: string;
  slot: SlotCtx;
  owner: SoldierCtx;
}

export interface LocalSearchOptions {
  maxPasses: number;
  deadline: number;
  now: () => number;
  shouldCancel?: () => boolean;
  onPass?: (pass: number) => void;
}

export interface LocalSearchStats {
  passes: number;
  improvements: number;
  timedOut: boolean;
}

function collectPlaced(model: Model): Placed[] {
  const out: Placed[] = [];
  for (const s of model.soldiers) for (const it of s.items) if (it.kind === 'new') out.push({ uid: it.uid, slot: model.slots[it.slotIndex], owner: s });
  return out.sort((a, b) => a.slot.startMin - b.slot.startMin || (a.uid < b.uid ? -1 : 1));
}

/**
 * Deterministic improvement: repeatedly move one assignment to another soldier,
 * or swap two assignments, whenever every hard rule still holds and the total
 * fairness cost strictly drops. Existing (fixed/locked) assignments never move.
 */
export function localSearch(model: Model, opts: LocalSearchOptions): LocalSearchStats {
  const placed = collectPlaced(model);
  const stats: LocalSearchStats = { passes: 0, improvements: 0, timedOut: false };
  if (placed.length === 0) return stats;
  const candidateSets = model.slots.map((s) => new Set(s.candidates));
  let evals = 0;

  const outOfTime = () => {
    if (++evals % 256 !== 0) return false;
    if (opts.shouldCancel?.()) throw new EngineCancelledError();
    if (opts.now() > opts.deadline) stats.timedOut = true;
    return stats.timedOut;
  };

  for (let pass = 0; pass < opts.maxPasses; pass++) {
    let improved = false;

    // 1. Moves
    for (const p of placed) {
      const i = p.owner;
      const iItems = removeUid(i.items, p.uid);
      const iCost = soldierCost(model, i, iItems);
      const gain = iCost - i.cost;
      let best: { j: SoldierCtx; items: Item[]; cost: number; delta: number } | null = null;
      for (const idx of p.slot.candidates) {
        if (idx === i.index) continue;
        if (outOfTime()) break;
        const j = model.soldiers[idx];
        if (checkDynamic(j, p.slot) !== null) continue;
        const jItems = insertSorted(j.items, makeSlotItem(p.slot, j.soldier.id, p.uid));
        const jCost = soldierCost(model, j, jItems);
        const delta = gain + jCost - j.cost;
        if (delta < -EPS && (!best || delta < best.delta - EPS || (Math.abs(delta - best.delta) <= EPS && j.tieRank < best.j.tieRank))) {
          best = { j, items: jItems, cost: jCost, delta };
        }
      }
      if (best) {
        i.items = iItems;
        i.cost = iCost;
        best.j.items = best.items;
        best.j.cost = best.cost;
        p.owner = best.j;
        stats.improvements++;
        improved = true;
      }
      if (stats.timedOut) break;
    }

    // 2. Swaps between nearby slots
    if (!stats.timedOut) {
      for (let a = 0; a < placed.length && !stats.timedOut; a++) {
        const A = placed[a];
        let best: { b: Placed; iItems: Item[]; iCost: number; jItems: Item[]; jCost: number; delta: number } | null = null;
        for (let b = a + 1; b < placed.length; b++) {
          const B = placed[b];
          if (B.slot.day - A.slot.day > SWAP_WINDOW_DAYS) break;
          const i = A.owner;
          const j = B.owner;
          if (i === j || A.slot === B.slot) continue;
          if (!candidateSets[B.slot.index].has(i.index) || !candidateSets[A.slot.index].has(j.index)) continue;
          if (outOfTime()) break;
          if (checkDynamic(i, B.slot, i.items, A.uid) !== null) continue;
          if (checkDynamic(j, A.slot, j.items, B.uid) !== null) continue;
          const iItems = insertSorted(removeUid(i.items, A.uid), makeSlotItem(B.slot, i.soldier.id, B.uid));
          const jItems = insertSorted(removeUid(j.items, B.uid), makeSlotItem(A.slot, j.soldier.id, A.uid));
          const iCost = soldierCost(model, i, iItems);
          const jCost = soldierCost(model, j, jItems);
          const delta = iCost - i.cost + jCost - j.cost;
          if (delta < -EPS && (!best || delta < best.delta - EPS)) best = { b: B, iItems, iCost, jItems, jCost, delta };
        }
        if (best) {
          const i = A.owner;
          const j = best.b.owner;
          i.items = best.iItems;
          i.cost = best.iCost;
          j.items = best.jItems;
          j.cost = best.jCost;
          // Positions keep their uid and slot; the soldiers trade them.
          A.owner = j;
          best.b.owner = i;
          stats.improvements++;
          improved = true;
        }
      }
    }

    stats.passes = pass + 1;
    opts.onPass?.(pass + 1);
    if (!improved || stats.timedOut) break;
  }

  for (const s of model.soldiers) s.items.sort(compareItems);
  return stats;
}
