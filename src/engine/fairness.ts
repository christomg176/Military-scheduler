import { DIFFICULT_MIN, EASY_MAX, type Weights } from './types';
import type { Item, Model, SoldierCtx } from './model';
import type { FairnessCriterion } from '../validation/schemas';

export const CRITERIA: FairnessCriterion[] = ['total', 'difficult', 'easy', 'night', 'weekend', 'weekday', 'rest', 'rotation', 'consecutiveHard', 'history'];

/** Preference for Μαδιούχοι, in the same units as one criterion's marginal cost. */
export const STAY_BONUS = 0.3;

/** Scales weights to sum to 1. Negative/NaN become 0; all-zero stays all-zero. */
export function normalizeWeights(w: Partial<Weights>): Weights {
  const clean = Object.fromEntries(CRITERIA.map((c) => [c, Math.max(0, Number(w[c]) || 0)])) as Weights;
  const sum = CRITERIA.reduce((s, c) => s + clean[c], 0);
  if (sum === 0) return clean;
  return Object.fromEntries(CRITERIA.map((c) => [c, clean[c] / sum])) as Weights;
}

export function isDemanding(it: Pick<Item, 'difficulty' | 'isNight'>): boolean {
  return it.difficulty >= DIFFICULT_MIN || it.isNight;
}

export interface PeriodCounts {
  total: number;
  difficult: number;
  easy: number;
  night: number;
  weekend: number;
  hours: number;
  load: number;
  fixed: number;
  stay: number;
  weekdays: number[];
}

/** Counts of the soldier's assignments inside the period (fixed + new). */
export function periodCounts(s: SoldierCtx, items: Item[] = s.items): PeriodCounts {
  const c: PeriodCounts = { total: 0, difficult: 0, easy: 0, night: 0, weekend: 0, hours: 0, load: 0, fixed: 0, stay: 0, weekdays: [0, 0, 0, 0, 0, 0, 0] };
  for (const it of items) {
    if (it.kind === 'context') continue;
    c.total++;
    if (it.kind === 'fixed') c.fixed++;
    if (it.difficulty >= DIFFICULT_MIN) c.difficult++;
    if (it.difficulty <= EASY_MAX) c.easy++;
    if (it.isNight) c.night++;
    if (it.isWeekend) c.weekend++;
    c.hours += (it.endMin - it.startMin) / 60;
    c.load += it.difficulty / 3;
    c.weekdays[it.weekday]++;
    if (s.stayDays.has(it.day)) c.stay++;
  }
  return c;
}

/**
 * Soft-fairness cost of one soldier's assignments. The total objective is the
 * sum over soldiers, so a move only needs the two soldiers involved.
 *
 * Count criteria use X²/availability: minimising Σ X²/a under a fixed total
 * gives each soldier a share proportional to the days they are available.
 */
export function soldierCost(model: Model, s: SoldierCtx, items: Item[] = s.items): number {
  const w = model.weights;
  const n = model.norms;
  const a = s.availability;
  const c = periodCounts(s, items);

  let cost =
    (w.total * c.total * c.total) / a / n.total +
    (w.difficult * c.difficult * c.difficult) / a / n.difficult +
    (w.easy * c.easy * c.easy) / a / n.easy +
    (w.night * c.night * c.night) / a / n.night +
    (w.weekend * c.weekend * c.weekend) / a / n.weekend;

  if (w.weekday > 0) {
    let pairs = 0;
    for (const k of c.weekdays) pairs += (k * (k - 1)) / 2;
    cost += (w.weekday * pairs) / n.weekday;
  }
  if (w.history > 0) {
    const h = c.load + s.historyLoad;
    cost += (w.history * h * h) / a / n.history;
  }

  if (w.rest > 0 || w.rotation > 0 || w.consecutiveHard > 0) {
    const P = n.preferredGapMin;
    let rest = 0;
    let rotation = 0;
    let consecutive = 0;
    for (let k = 1; k < items.length; k++) {
      const cur = items[k];
      const prev = items[k - 1];
      if (cur.kind !== 'context' || prev.kind !== 'context') {
        const gap = cur.startMin - prev.endMin;
        if (gap < P) rest += ((P - Math.max(0, gap)) / P) ** 2;
        if (isDemanding(cur) && isDemanding(prev) && gap < 24 * 60) consecutive++;
      }
      for (let j = k - 1; j >= 0 && cur.day - items[j].day <= 7; j--) {
        const other = items[j];
        if (cur.kind === 'context' && other.kind === 'context') continue;
        if (other.category !== cur.category) continue;
        const window = Math.max(cur.rotationDays, other.rotationDays);
        if (window > 0 && cur.day - other.day <= window) rotation++;
      }
    }
    cost += w.rest * rest + w.rotation * rotation + w.consecutiveHard * consecutive;
  }

  if (model.input.options.preferStayForDuty) cost -= STAY_BONUS * c.stay;
  return cost;
}

export function totalCost(model: Model): number {
  return model.soldiers.reduce((sum, s) => sum + s.cost, 0);
}
