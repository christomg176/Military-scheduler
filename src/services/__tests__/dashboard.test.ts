import { describe, expect, it } from 'vitest';
import { freshDb } from '../../test/db';
import { makeAssignment, makeDuty, makeSoldier } from '../../test/factories';
import { getDashboardStats } from '../dashboard';
import { nowIso } from '../../lib/ids';

describe('getDashboardStats', () => {
  it('computes real counts from the database', async () => {
    const db = await freshDb();
    const today = '2026-01-05';
    const a = makeSoldier();
    const b = makeSoldier();
    const c = makeSoldier({ status: 'inactive' });
    const gone = makeSoldier({ deletedAt: nowIso() });
    await db.soldiers.bulkAdd([a, b, c, gone]);

    const gate = makeDuty({ name: 'Πύλη', requiredPersonnel: 2 });
    const kitchen = makeDuty({ name: 'Μαγειρεία', requiredPersonnel: 1 });
    await db.duties.bulkAdd([gate, kitchen]);
    await db.assignments.bulkAdd([makeAssignment(a, gate, today), makeAssignment(b, gate, '2026-01-06')]);

    const now = nowIso();
    await db.availability.bulkAdd([
      { id: 'av1', soldierId: b.id, startDate: '2026-01-01', endDate: '2026-01-10', type: 'leave', reason: '', createdAt: now, updatedAt: now, deletedAt: null },
      { id: 'av2', soldierId: c.id, startDate: '2026-01-05', endDate: '2026-01-05', type: 'restricted', reason: '', createdAt: now, updatedAt: now, deletedAt: null },
    ]);
    await db.exitRecords.bulkAdd([
      { id: 'e1', soldierId: a.id, date: today, status: 'exit', notes: '', createdAt: now, updatedAt: now, deletedAt: null },
      { id: 'e2', soldierId: c.id, date: today, status: 'stay', notes: '', createdAt: now, updatedAt: now, deletedAt: null },
    ]);

    const s = await getDashboardStats(db, today);
    expect(s.totalSoldiers).toBe(3);
    expect(s.activeSoldiers).toBe(2);
    expect(s.activeDuties).toBe(2);
    expect(s.totalDuties).toBe(2 + 8); // plus the seeded default library
    expect(s.todayRequired).toBe(3);
    expect(s.todayAssigned).toBe(1);
    expect(s.todayUnfilled).toBe(2);
    expect(s.unavailableToday).toBe(1);
    expect(s.onLeaveToday).toBe(1);
    expect(s.exitsToday).toBe(1);
    expect(s.staysToday).toBe(1);
    expect(s.upcoming.map((u) => u.date)).toEqual([today, '2026-01-06']);
    expect(s.totalAssignments).toBe(2);
  });
});
