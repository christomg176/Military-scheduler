import { expandSlots } from '../engine/slots';
import { addDaysIso, dateRange, endOfMonthIso, formatDateEl, startOfMonthIso } from '../lib/dates';
import { assignmentsBetween } from './scheduling';
import { loadStatistics } from './statistics';
import type { SchedulerDB } from '../db/schema';
import type { ActivityLog, Assignment } from '../validation/schemas';

export interface DashboardStats {
  totalSoldiers: number;
  activeSoldiers: number;
  totalDuties: number;
  activeDuties: number;
  totalAssignments: number;
  todayRequired: number;
  todayAssigned: number;
  todayUnfilled: number;
  unavailableToday: number;
  onLeaveToday: number;
  exitsToday: number;
  staysToday: number;
  upcoming: Assignment[];
  recentActivity: ActivityLog[];
}

export async function getDashboardStats(database: SchedulerDB, today: string): Promise<DashboardStats> {
  const [soldiers, duties, todayAssignments, availability, exits, upcoming, recentActivity, totalAssignments] = await Promise.all([
    database.soldiers.toArray(),
    database.duties.toArray(),
    database.assignments.where('date').equals(today).toArray(),
    database.availability.where('startDate').belowOrEqual(today).filter((a) => a.endDate >= today && !a.deletedAt).toArray(),
    database.exitRecords.where('date').equals(today).filter((e) => !e.deletedAt).toArray(),
    database.assignments.where('date').aboveOrEqual(today).limit(200).sortBy('start'),
    database.activityLog.orderBy('timestamp').reverse().limit(8).toArray(),
    database.assignments.count(),
  ]);

  const liveSoldiers = soldiers.filter((s) => !s.deletedAt);
  const liveDuties = duties.filter((d) => !d.deletedAt);

  const slots = expandSlots(liveDuties, today, today);
  const assignedByDuty = new Map<string, number>();
  for (const a of todayAssignments) assignedByDuty.set(a.dutyId, (assignedByDuty.get(a.dutyId) ?? 0) + 1);
  const todayRequired = slots.reduce((sum, s) => sum + s.required, 0);
  const todayUnfilled = slots.reduce((sum, s) => sum + Math.max(0, s.required - (assignedByDuty.get(s.dutyId) ?? 0)), 0);

  const liveIds = new Set(liveSoldiers.map((s) => s.id));
  const absent = availability.filter((a) => liveIds.has(a.soldierId) && a.type !== 'restricted');
  const unavailableToday = new Set(absent.map((a) => a.soldierId)).size;
  const onLeaveToday = new Set(absent.filter((a) => a.type === 'leave' || a.type === 'medical').map((a) => a.soldierId)).size;

  return {
    totalSoldiers: liveSoldiers.length,
    activeSoldiers: liveSoldiers.filter((s) => s.status === 'active').length,
    totalDuties: liveDuties.length,
    activeDuties: liveDuties.filter((d) => d.isActive).length,
    totalAssignments,
    todayRequired,
    todayAssigned: todayAssignments.length,
    todayUnfilled,
    unavailableToday,
    onLeaveToday,
    exitsToday: new Set(exits.filter((e) => e.status === 'exit').map((e) => e.soldierId)).size,
    staysToday: new Set(exits.filter((e) => e.status === 'stay').map((e) => e.soldierId)).size,
    upcoming: upcoming.slice(0, 8),
    recentActivity,
  };
}

export interface CoverageDay {
  date: string;
  label: string;
  required: number;
  /** Filled positions (an overfilled slot counts only up to what it needs). */
  assigned: number;
}

/** Required vs filled positions for each of the next `days` days, from today. */
export async function coverageAhead(database: SchedulerDB, today: string, days = 7): Promise<CoverageDay[]> {
  const last = addDaysIso(today, days - 1);
  const [duties, assignments] = await Promise.all([database.duties.toArray(), assignmentsBetween(database, today, last)]);
  const count = new Map<string, number>();
  for (const a of assignments) count.set(`${a.dutyId}|${a.date}`, (count.get(`${a.dutyId}|${a.date}`) ?? 0) + 1);
  const byDay = new Map(dateRange(today, last).map((d) => [d, { date: d, label: formatDateEl(d, 'EEE dd/MM'), required: 0, assigned: 0 }]));
  for (const slot of expandSlots(duties, today, last)) {
    const day = byDay.get(slot.date);
    if (!day) continue;
    day.required += slot.required;
    day.assigned += Math.min(slot.required, count.get(`${slot.dutyId}|${slot.date}`) ?? 0);
  }
  return [...byDay.values()];
}

export interface LoadedSoldier {
  soldierId: string;
  name: string;
  total: number;
  expected: number;
  deviation: number;
}

export interface FairnessOverview {
  from: string;
  to: string;
  score: number | null;
  assignments: number;
  imbalanced: number;
  highImbalance: number;
  /** Most above / below the fair share (at least one duty away), up to 3 each. */
  over: LoadedSoldier[];
  under: LoadedSoldier[];
}

/** Fairness of the current month among active soldiers (dashboard card). */
export async function fairnessOverview(database: SchedulerDB, today: string): Promise<FairnessOverview> {
  const from = startOfMonthIso(today);
  const to = endOfMonthIso(today);
  const data = await loadStatistics(database, { from, to, scope: 'active', department: null });
  const loaded = data.rows
    .filter((r) => r.expectedTotal != null && r.deviation != null)
    .map((r) => ({ soldierId: r.soldierId, name: r.name, total: r.total, expected: r.expectedTotal!, deviation: r.deviation! }));
  const byName = (a: LoadedSoldier, b: LoadedSoldier) => a.name.localeCompare(b.name, 'el');
  return {
    from,
    to,
    score: data.summary.fairnessScore,
    assignments: data.summary.assignments,
    imbalanced: data.summary.imbalanced,
    highImbalance: data.summary.highImbalance,
    over: loaded.filter((r) => r.deviation >= 1).sort((a, b) => b.deviation - a.deviation || byName(a, b)).slice(0, 3),
    under: loaded.filter((r) => r.deviation <= -1).sort((a, b) => a.deviation - b.deviation || byName(a, b)).slice(0, 3),
  };
}
