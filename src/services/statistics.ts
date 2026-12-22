import type { SchedulerDB } from '../db/schema';
import { MAX_PERIOD_DAYS } from '../engine';
import { excess } from '../engine/explain';
import { addDaysIso, addMonthsIso, daysBetween, endOfMonthIso, formatDateEl, startOfMonthIso, startOfWeekIso } from '../lib/dates';
import type { Assignment, Duty, Soldier } from '../validation/schemas';
import { assignmentsBetween, buildFairnessReport, loadSchedulingRules } from './scheduling';
import { computeSoldierStats } from './soldierStats';

/** Colour for categories whose duties no longer exist. */
export const UNKNOWN_COLOR = '#94a3b8';

// ── Pure helpers ────────────────────────────────────────────────────────────

/** Minutes between two "YYYY-MM-DDTHH:mm" stamps, ignoring daylight saving. */
export function minutesBetween(start: string, end: string): number {
  return Math.round((Date.parse(`${end}:00Z`) - Date.parse(`${start}:00Z`)) / 60000);
}

export function assignmentHours(a: Pick<Assignment, 'start' | 'end'>): number {
  const m = minutesBetween(a.start, a.end);
  return (m > 0 ? m : m + 24 * 60) / 60;
}

/** Category used for statistics: the duty's category, else its name. */
export function categoryOf(a: Pick<Assignment, 'dutyNameSnapshot'>, duty: Duty | undefined): string {
  return duty?.category || duty?.name || a.dutyNameSnapshot || '—';
}

/** Hours of rest between consecutive assignments of one soldier (overlaps count as 0). */
export function restGaps(assignments: Pick<Assignment, 'start' | 'end'>[]): number[] {
  const sorted = [...assignments].sort((a, b) => a.start.localeCompare(b.start));
  const gaps: number[] = [];
  for (let i = 1; i < sorted.length; i++) gaps.push(Math.max(0, minutesBetween(sorted[i - 1].end, sorted[i].start)) / 60);
  return gaps;
}

/** Rest shorter than this is counted as "short". */
export const SHORT_REST_HOURS = 12;

export const REST_BUCKETS: { label: string; max: number }[] = [
  { label: '< 12 ώρες', max: 12 },
  { label: '12–24 ώρες', max: 24 },
  { label: '1–2 ημέρες', max: 48 },
  { label: '2–3 ημέρες', max: 72 },
  { label: '3–7 ημέρες', max: 168 },
  { label: '> 7 ημέρες', max: Infinity },
];

export function restHistogram(gaps: number[]): { label: string; count: number }[] {
  const counts = REST_BUCKETS.map((b) => ({ label: b.label, count: 0 }));
  for (const g of gaps) counts[REST_BUCKETS.findIndex((b) => g < b.max)].count++;
  return counts;
}

export interface RestSummary {
  min: number | null;
  avg: number | null;
  short: number;
}

export function summarizeRest(gaps: number[]): RestSummary {
  if (!gaps.length) return { min: null, avg: null, short: 0 };
  return {
    min: round1(Math.min(...gaps)),
    avg: round1(gaps.reduce((a, b) => a + b, 0) / gaps.length),
    short: gaps.filter((g) => g < SHORT_REST_HOURS).length,
  };
}

export type ImbalanceLevel = 'none' | 'mild' | 'high';
export type ImbalanceDirection = 'over' | 'under' | 'mix' | null;

/**
 * How far a soldier is from the fair share. Uses the same rounding tolerance
 * as the engine (floor/ceil of the expectation are both fair) and the same
 * score thresholds as the badges (90 / 70).
 */
export function imbalanceOf(total: number, expected: number | null, score: number | null): { level: ImbalanceLevel; direction: ImbalanceDirection } {
  if (expected == null || score == null) return { level: 'none', direction: null };
  const ex = excess(total, expected);
  const level: ImbalanceLevel = ex >= 2 || score < 70 ? 'high' : ex >= 1 || score < 90 ? 'mild' : 'none';
  if (level === 'none') return { level, direction: null };
  // Total within the share but other kinds (nights, weekends…) off.
  return { level, direction: ex === 0 ? 'mix' : total > expected ? 'over' : 'under' };
}

export type TrendUnit = 'week' | 'month';

/** Weekly buckets for periods up to ~4 months, monthly beyond. */
export function trendUnit(from: string, to: string): TrendUnit {
  return daysBetween(from, to) <= 120 ? 'week' : 'month';
}

export function bucketKey(date: string, unit: TrendUnit): string {
  return unit === 'week' ? startOfWeekIso(date) : startOfMonthIso(date);
}

export function trendBuckets(from: string, to: string, unit: TrendUnit): { key: string; label: string }[] {
  const out: { key: string; label: string }[] = [];
  let key = bucketKey(from, unit);
  while (key <= to) {
    out.push({ key, label: unit === 'week' ? formatDateEl(key < from ? from : key, 'dd/MM') : formatDateEl(key, 'LLL yy') });
    key = unit === 'week' ? addDaysIso(key, 7) : addMonthsIso(key, 1);
  }
  return out;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

/** Category colours: duties actually used win, then live ones, then deleted ones. */
function colorOfCategories(duties: Duty[], used: ReadonlySet<string>): Map<string, string> {
  const rank = (d: Duty) => (used.has(d.id) ? 0 : d.deletedAt ? 2 : 1);
  const colors = new Map<string, string>();
  for (const d of [...duties].sort((a, b) => rank(a) - rank(b))) {
    const c = d.category || d.name;
    if (!colors.has(c)) colors.set(c, d.color);
  }
  return colors;
}

// ── Statistics page ─────────────────────────────────────────────────────────

export type SoldierScope = 'all' | 'active';

export interface StatisticsFilters {
  from: string;
  to: string;
  scope: SoldierScope;
  /** null = every department. */
  department: string | null;
}

export type SoldierState = 'active' | 'inactive' | 'deleted';

export interface SoldierStatRow {
  soldierId: string;
  name: string;
  rank: string;
  department: string;
  state: SoldierState;
  total: number;
  difficult: number;
  easy: number;
  night: number;
  weekend: number;
  hours: number;
  byCategory: Record<string, number>;
  rest: RestSummary;
  /** Fairness fields are null for deleted soldiers or when fairness is off. */
  historyCount: number | null;
  availableDays: number | null;
  expectedTotal: number | null;
  deviation: number | null;
  score: number | null;
  explanations: string[];
  imbalance: ImbalanceLevel;
  direction: ImbalanceDirection;
}

export interface CategoryStat {
  name: string;
  color: string;
  count: number;
}

export interface TrendPoint {
  key: string;
  label: string;
  total: number;
  difficult: number;
  night: number;
  weekend: number;
}

export interface StatisticsSummary {
  soldiers: number;
  assignments: number;
  hours: number;
  fairnessScore: number | null;
  mean: number;
  min: number;
  max: number;
  stdDev: number;
  imbalanced: number;
  highImbalance: number;
  coverage: { required: number; filled: number } | null;
}

export interface StatisticsData {
  from: string;
  to: string;
  periodDays: number;
  lookbackDays: number;
  /** False when the period is too long for the fairness model. */
  fairnessAvailable: boolean;
  rows: SoldierStatRow[];
  categories: CategoryStat[];
  trendUnit: TrendUnit;
  trend: TrendPoint[];
  rest: { label: string; count: number }[];
  summary: StatisticsSummary;
  departments: string[];
}

function stateOf(s: Soldier): SoldierState {
  return s.deletedAt ? 'deleted' : s.status === 'active' ? 'active' : 'inactive';
}

/**
 * Everything the statistics page shows for a period. Counts come straight from
 * the assignments (deleted duties included, via their snapshots); fair share,
 * availability and score come from the engine's fairness report.
 */
export async function loadStatistics(database: SchedulerDB, f: StatisticsFilters): Promise<StatisticsData> {
  const periodDays = daysBetween(f.from, f.to);
  const fairnessAvailable = periodDays <= MAX_PERIOD_DAYS;
  const [soldiers, duties, assignments, rules, report] = await Promise.all([
    database.soldiers.toArray(),
    database.duties.toArray(),
    assignmentsBetween(database, f.from, f.to),
    loadSchedulingRules(database),
    fairnessAvailable ? buildFairnessReport(database, f.from, f.to) : Promise.resolve(null),
  ]);

  const dutyMap = new Map(duties.map((d) => [d.id, d]));
  const colors = colorOfCategories(duties, new Set(assignments.map((a) => a.dutyId)));
  const bySoldier = new Map<string, Assignment[]>();
  for (const a of assignments) {
    const list = bySoldier.get(a.soldierId);
    if (list) list.push(a);
    else bySoldier.set(a.soldierId, [a]);
  }
  const reports = new Map((report?.soldierReports ?? []).map((r) => [r.soldierId, r]));

  // Active soldiers plus anyone who served in the period.
  const candidates = soldiers.filter((s) => (s.status === 'active' && !s.deletedAt) || bySoldier.has(s.id));
  const departments = [...new Set(candidates.map((s) => s.department.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'el'));
  const chosen = candidates.filter((s) => (f.scope === 'all' || stateOf(s) === 'active') && (f.department == null || s.department.trim() === f.department));

  const rows: SoldierStatRow[] = chosen.map((s) => {
    const own = bySoldier.get(s.id) ?? [];
    const st = computeSoldierStats(own, dutyMap);
    const r = reports.get(s.id);
    const expectedTotal = r ? r.expectedTotal : null;
    const score = r ? r.score : null;
    const { level, direction } = imbalanceOf(st.total, expectedTotal, score);
    return {
      soldierId: s.id,
      name: s.fullName,
      rank: s.rank,
      department: s.department,
      state: stateOf(s),
      total: st.total,
      difficult: st.difficult,
      easy: st.easy,
      night: st.night,
      weekend: st.weekend,
      hours: round1(own.reduce((sum, a) => sum + assignmentHours(a), 0)),
      byCategory: Object.fromEntries(st.byCategory.map((c) => [c.category, c.count])),
      rest: summarizeRest(restGaps(own)),
      historyCount: r ? r.historyCount : null,
      availableDays: r ? r.availableDays : null,
      expectedTotal,
      deviation: expectedTotal == null ? null : round1(st.total - expectedTotal),
      score,
      explanations: r ? r.explanations : [],
      imbalance: level,
      direction,
    };
  });
  rows.sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, 'el'));

  const chosenIds = new Set(chosen.map((s) => s.id));
  const scoped = assignments.filter((a) => chosenIds.has(a.soldierId));

  const catCounts = new Map<string, number>();
  for (const a of scoped) {
    const c = categoryOf(a, dutyMap.get(a.dutyId));
    catCounts.set(c, (catCounts.get(c) ?? 0) + 1);
  }
  const categories = [...catCounts]
    .map(([name, count]) => ({ name, count, color: colors.get(name) ?? UNKNOWN_COLOR }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'el'));

  const unit = trendUnit(f.from, f.to);
  const trend: TrendPoint[] = trendBuckets(f.from, f.to, unit).map((b) => ({ ...b, total: 0, difficult: 0, night: 0, weekend: 0 }));
  const trendIndex = new Map(trend.map((t, i) => [t.key, i]));
  for (const a of scoped) {
    const point = trend[trendIndex.get(bucketKey(a.date, unit)) ?? -1];
    if (!point) continue;
    const st = computeSoldierStats([a], dutyMap);
    point.total++;
    point.difficult += st.difficult;
    point.night += st.night;
    point.weekend += st.weekend;
  }

  const gaps = chosen.flatMap((s) => restGaps(bySoldier.get(s.id) ?? []));
  const totals = rows.map((r) => r.total);
  const mean = totals.length ? totals.reduce((a, b) => a + b, 0) / totals.length : 0;
  const scored = rows.filter((r) => r.score != null);

  return {
    from: f.from,
    to: f.to,
    periodDays,
    lookbackDays: rules.lookbackDays,
    fairnessAvailable,
    rows,
    categories,
    trendUnit: unit,
    trend,
    rest: restHistogram(gaps),
    summary: {
      soldiers: rows.length,
      assignments: scoped.length,
      hours: round1(rows.reduce((sum, r) => sum + r.hours, 0)),
      fairnessScore: scored.length ? Math.round(scored.reduce((sum, r) => sum + (r.score ?? 0), 0) / scored.length) : null,
      mean: round1(mean),
      min: totals.length ? Math.min(...totals) : 0,
      max: totals.length ? Math.max(...totals) : 0,
      stdDev: round1(totals.length ? Math.sqrt(totals.reduce((s, t) => s + (t - mean) ** 2, 0) / totals.length) : 0),
      imbalanced: rows.filter((r) => r.imbalance !== 'none').length,
      highImbalance: rows.filter((r) => r.imbalance === 'high').length,
      coverage: report ? report.coverage : null,
    },
    departments,
  };
}

// ── Soldier page ────────────────────────────────────────────────────────────

export interface MonthPoint {
  key: string;
  label: string;
  total: number;
  difficult: number;
  night: number;
  weekend: number;
  /** Average per soldier who served that month (the whole unit). */
  unitAverage: number;
}

export interface SoldierAnalytics {
  months: MonthPoint[];
  categories: CategoryStat[];
  rest: RestSummary;
  restHistogram: { label: string; count: number }[];
  /** Fairness in the current month; null when the soldier is not in the report (e.g. deleted). */
  month: { from: string; to: string; total: number; expectedTotal: number; availableDays: number; periodDays: number; score: number; explanations: string[] } | null;
}

/** Monthly load of one soldier over the last `monthCount` months, next to the unit average. */
export async function loadSoldierAnalytics(database: SchedulerDB, soldierId: string, today: string, monthCount = 6): Promise<SoldierAnalytics> {
  const thisMonth = startOfMonthIso(today);
  const first = addMonthsIso(thisMonth, -(monthCount - 1));
  const last = endOfMonthIso(thisMonth);
  const [duties, all, report] = await Promise.all([database.duties.toArray(), assignmentsBetween(database, first, last), buildFairnessReport(database, thisMonth, last)]);
  const dutyMap = new Map(duties.map((d) => [d.id, d]));
  const own = all.filter((a) => a.soldierId === soldierId);
  const colors = colorOfCategories(duties, new Set(own.map((a) => a.dutyId)));

  const months: MonthPoint[] = [];
  for (let k = first; k <= thisMonth; k = addMonthsIso(k, 1)) {
    const end = endOfMonthIso(k);
    const inMonth = all.filter((a) => a.date >= k && a.date <= end);
    const mine = computeSoldierStats(
      inMonth.filter((a) => a.soldierId === soldierId),
      dutyMap,
    );
    const holders = new Set(inMonth.map((a) => a.soldierId)).size;
    months.push({ key: k, label: formatDateEl(k, 'LLL yy'), total: mine.total, difficult: mine.difficult, night: mine.night, weekend: mine.weekend, unitAverage: holders ? round1(inMonth.length / holders) : 0 });
  }

  const st = computeSoldierStats(own, dutyMap);
  const gaps = restGaps(own);
  const r = report.soldierReports.find((x) => x.soldierId === soldierId);
  return {
    months,
    categories: st.byCategory.map((c) => ({ name: c.category, count: c.count, color: colors.get(c.category) ?? UNKNOWN_COLOR })),
    rest: summarizeRest(gaps),
    restHistogram: restHistogram(gaps),
    month: r ? { from: thisMonth, to: last, total: r.total, expectedTotal: r.expectedTotal, availableDays: r.availableDays, periodDays: r.periodDays, score: r.score, explanations: r.explanations } : null,
  };
}
