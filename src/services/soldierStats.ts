import { isWeekendDate } from '../lib/dates';
import type { Assignment, Duty } from '../validation/schemas';

export interface SoldierDutyStats {
  total: number;
  night: number;
  weekend: number;
  difficult: number;
  easy: number;
  lastDate: string | null;
  byCategory: { category: string; count: number }[];
}

/** Difficulty at or above this counts as "difficult"; at or below EASY_MAX as "easy". */
export const DIFFICULT_MIN = 4;
export const EASY_MAX = 2;

/**
 * Basic per-soldier counts. `duties` should include deleted duties so history
 * still resolves; unknown duties count only toward the total.
 */
export function computeSoldierStats(assignments: Assignment[], duties: Map<string, Duty>): SoldierDutyStats {
  const stats: SoldierDutyStats = { total: 0, night: 0, weekend: 0, difficult: 0, easy: 0, lastDate: null, byCategory: [] };
  const cats = new Map<string, number>();
  for (const a of assignments) {
    stats.total += 1;
    if (!stats.lastDate || a.date > stats.lastDate) stats.lastDate = a.date;
    const d = duties.get(a.dutyId);
    if (isWeekendDate(a.date) || d?.isWeekend) stats.weekend += 1;
    const category = d?.category || d?.name || a.dutyNameSnapshot || '—';
    cats.set(category, (cats.get(category) ?? 0) + 1);
    if (!d) continue;
    if (d.isNight) stats.night += 1;
    if (d.difficulty >= DIFFICULT_MIN) stats.difficult += 1;
    if (d.difficulty <= EASY_MAX) stats.easy += 1;
  }
  stats.byCategory = [...cats].map(([category, count]) => ({ category, count })).sort((a, b) => b.count - a.count || a.category.localeCompare(b.category, 'el'));
  return stats;
}
