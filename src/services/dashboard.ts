import { expandSlots } from '../engine/slots';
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
