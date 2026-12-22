import { describe, expect, it } from 'vitest';
import { freshDb } from '../../test/db';
import { makeAssignment, makeDuty, makeSoldier } from '../../test/factories';
import { nowIso } from '../../lib/ids';
import { coverageAhead, fairnessOverview } from '../dashboard';
import {
  assignmentHours,
  imbalanceOf,
  loadSoldierAnalytics,
  loadStatistics,
  minutesBetween,
  restGaps,
  restHistogram,
  summarizeRest,
  trendBuckets,
  trendUnit,
} from '../statistics';

describe('statistics helpers', () => {
  it('measures duty length without daylight-saving jumps', () => {
    // Greece moves the clock forward on 29/03/2026.
    expect(minutesBetween('2026-03-28T08:00', '2026-03-29T08:00')).toBe(24 * 60);
    expect(assignmentHours({ start: '2026-01-05T22:00', end: '2026-01-06T06:00' })).toBe(8);
    expect(assignmentHours({ start: '2026-01-05T08:00', end: '2026-01-06T08:00' })).toBe(24);
  });

  it('computes rest between consecutive duties, overlaps as zero', () => {
    const gaps = restGaps([
      { start: '2026-01-07T08:00', end: '2026-01-07T16:00' },
      { start: '2026-01-05T08:00', end: '2026-01-05T16:00' },
      { start: '2026-01-07T14:00', end: '2026-01-07T20:00' },
      { start: '2026-01-08T04:00', end: '2026-01-08T08:00' },
    ]);
    expect(gaps).toEqual([40, 0, 8]);
    expect(summarizeRest(gaps)).toEqual({ min: 0, avg: 16, short: 2 });
    expect(summarizeRest([])).toEqual({ min: null, avg: null, short: 0 });
    expect(restHistogram([0, 11.9, 12, 30, 50, 100, 200]).map((b) => b.count)).toEqual([2, 1, 1, 1, 1, 1]);
  });

  it('grades imbalance with the engine rounding tolerance', () => {
    expect(imbalanceOf(3, 3.4, 100)).toEqual({ level: 'none', direction: null });
    expect(imbalanceOf(4, 3.4, 100)).toEqual({ level: 'none', direction: null });
    expect(imbalanceOf(5, 3.4, 95)).toEqual({ level: 'mild', direction: 'over' });
    expect(imbalanceOf(6, 3.4, 95)).toEqual({ level: 'high', direction: 'over' });
    expect(imbalanceOf(1, 3.4, 95)).toEqual({ level: 'high', direction: 'under' });
    expect(imbalanceOf(3, 3.4, 80)).toEqual({ level: 'mild', direction: 'mix' });
    expect(imbalanceOf(3, null, null)).toEqual({ level: 'none', direction: null });
  });

  it('buckets by week for short periods and by month for long ones', () => {
    expect(trendUnit('2026-01-01', '2026-04-30')).toBe('week');
    expect(trendUnit('2026-01-01', '2026-06-30')).toBe('month');
    // 07/01/2026 is a Wednesday: the first week starts on Monday 05/01 but is labelled from the 7th.
    expect(trendBuckets('2026-01-07', '2026-01-20', 'week')).toEqual([
      { key: '2026-01-05', label: '07/01' },
      { key: '2026-01-12', label: '12/01' },
      { key: '2026-01-19', label: '19/01' },
    ]);
    expect(trendBuckets('2026-01-15', '2026-06-10', 'month').map((b) => b.key)).toEqual(['2026-01-01', '2026-02-01', '2026-03-01', '2026-04-01', '2026-05-01', '2026-06-01']);
  });
});

async function seeded() {
  const db = await freshDb();
  const a = makeSoldier({ fullName: 'Αλφα Α', department: 'Α Διμοιρία' });
  const b = makeSoldier({ fullName: 'Βήτα Β', department: 'Α Διμοιρία' });
  const c = makeSoldier({ fullName: 'Γάμμα Γ', department: 'Β Διμοιρία', status: 'inactive' });
  const gone = makeSoldier({ fullName: 'Δέλτα Δ', deletedAt: nowIso() });
  const idle = makeSoldier({ fullName: 'Ζήτα Ζ', status: 'inactive' });
  await db.soldiers.bulkAdd([a, b, c, gone, idle]);
  const gate = makeDuty({ name: 'Πύλη', category: 'Φρουρά', color: '#ff0000', difficulty: 4, isNight: true, startTime: '22:00', endTime: '06:00', isActive: false });
  const kitchen = makeDuty({ name: 'Μαγειρεία', color: '#00ff00', difficulty: 2, isActive: false });
  await db.duties.bulkAdd([gate, kitchen]);
  const night = (s: typeof a, date: string) => makeAssignment(s, gate, date, { end: `${date.slice(0, 8)}${String(Number(date.slice(8)) + 1).padStart(2, '0')}T06:00` });
  await db.assignments.bulkAdd([
    night(a, '2026-01-05'),
    night(a, '2026-01-07'),
    makeAssignment(a, kitchen, '2026-01-08'),
    makeAssignment(a, kitchen, '2026-01-10'), // Saturday
    makeAssignment(b, kitchen, '2026-01-06'),
    makeAssignment(c, kitchen, '2026-01-07'),
    makeAssignment(gone, kitchen, '2026-01-09'),
    makeAssignment(a, kitchen, '2025-12-20'), // before the period: history only
  ]);
  return { db, a, b, c, gone, idle, gate, kitchen };
}

describe('loadStatistics', () => {
  it('reports per-soldier counts, fair share and imbalance', async () => {
    const { db, a, b, c, gone } = await seeded();
    const data = await loadStatistics(db, { from: '2026-01-01', to: '2026-01-31', scope: 'all', department: null });

    // Inactive soldiers without duties are left out; deleted ones who served are kept.
    expect(data.rows.map((r) => r.name)).toEqual(['Αλφα Α', 'Βήτα Β', 'Γάμμα Γ', 'Δέλτα Δ']);
    const row = (id: string) => data.rows.find((r) => r.soldierId === id)!;

    const ra = row(a.id);
    expect(ra).toMatchObject({ total: 4, difficult: 2, easy: 2, night: 2, weekend: 1, hours: 32, historyCount: 1 });
    expect(ra.byCategory).toEqual({ Φρουρά: 2, Μαγειρεία: 2 });
    // 06/01 06:00→07/01 22:00, 08/01 06:00→08:00, 08/01 16:00→10/01 08:00
    expect(ra.rest).toEqual({ min: 2, avg: 27.3, short: 1 });
    expect(ra.imbalance).toBe('high');
    expect(ra.direction).toBe('over');
    expect(ra.deviation).toBeGreaterThanOrEqual(2);

    expect(row(b.id).direction).toBe('under');
    expect(row(c.id).state).toBe('inactive');
    expect(row(gone.id)).toMatchObject({ state: 'deleted', total: 1, score: null, expectedTotal: null, imbalance: 'none' });

    expect(data.categories).toEqual([
      { name: 'Μαγειρεία', count: 5, color: '#00ff00' },
      { name: 'Φρουρά', count: 2, color: '#ff0000' },
    ]);
    expect(data.trendUnit).toBe('week');
    expect(data.trend.reduce((s, t) => s + t.total, 0)).toBe(7);
    expect(data.trend.find((t) => t.key === '2026-01-05')).toMatchObject({ total: 7, night: 2, difficult: 2, weekend: 1 });
    expect(data.rest.reduce((s, r) => s + r.count, 0)).toBe(3);
    expect(data.summary).toMatchObject({ soldiers: 4, assignments: 7, min: 1, max: 4 });
    expect(data.summary.imbalanced).toBeGreaterThanOrEqual(2);
    expect(data.departments).toEqual(['Α Διμοιρία', 'Β Διμοιρία']);
    expect(data.fairnessAvailable).toBe(true);
  });

  it('filters by department and by active status', async () => {
    const { db } = await seeded();
    const active = await loadStatistics(db, { from: '2026-01-01', to: '2026-01-31', scope: 'active', department: null });
    expect(active.rows.map((r) => r.name)).toEqual(['Αλφα Α', 'Βήτα Β']);
    expect(active.summary.assignments).toBe(5);
    const dept = await loadStatistics(db, { from: '2026-01-01', to: '2026-01-31', scope: 'all', department: 'Β Διμοιρία' });
    expect(dept.rows.map((r) => r.name)).toEqual(['Γάμμα Γ']);
    expect(dept.categories).toEqual([{ name: 'Μαγειρεία', count: 1, color: '#00ff00' }]);
  });

  it('shows totals only when the period is too long for the fairness model', async () => {
    const { db } = await seeded();
    const data = await loadStatistics(db, { from: '2025-01-01', to: '2026-06-30', scope: 'all', department: null });
    expect(data.fairnessAvailable).toBe(false);
    expect(data.trendUnit).toBe('month');
    expect(data.rows.every((r) => r.score === null && r.imbalance === 'none')).toBe(true);
    expect(data.summary.assignments).toBe(8);
    expect(data.summary.fairnessScore).toBeNull();
  });
});

describe('soldier analytics', () => {
  it('gives monthly load next to the unit average and this month’s fairness', async () => {
    const { db, a } = await seeded();
    const an = await loadSoldierAnalytics(db, a.id, '2026-01-20');
    expect(an.months.map((m) => m.key)).toEqual(['2025-08-01', '2025-09-01', '2025-10-01', '2025-11-01', '2025-12-01', '2026-01-01']);
    expect(an.months[5]).toMatchObject({ total: 4, night: 2, difficult: 2, unitAverage: 1.8 });
    expect(an.months[4]).toMatchObject({ total: 1, unitAverage: 1 });
    expect(an.categories.map((c) => [c.name, c.count])).toEqual([
      ['Μαγειρεία', 3],
      ['Φρουρά', 2],
    ]);
    expect(an.month).toMatchObject({ from: '2026-01-01', to: '2026-01-31', total: 4 });
    expect(an.rest.short).toBe(1);
  });
});

describe('dashboard analytics', () => {
  it('counts coverage for the coming days, capping overfilled slots', async () => {
    const db = await freshDb();
    const s1 = makeSoldier();
    const s2 = makeSoldier();
    const s3 = makeSoldier();
    await db.soldiers.bulkAdd([s1, s2, s3]);
    const gate = makeDuty({ name: 'Πύλη', requiredPersonnel: 2 });
    await db.duties.add(gate);
    await db.assignments.bulkAdd([makeAssignment(s1, gate, '2026-01-05'), makeAssignment(s2, gate, '2026-01-05'), makeAssignment(s3, gate, '2026-01-05'), makeAssignment(s1, gate, '2026-01-06')]);
    const days = await coverageAhead(db, '2026-01-05', 3);
    expect(days.map((d) => [d.date, d.required, d.assigned])).toEqual([
      ['2026-01-05', 2, 2],
      ['2026-01-06', 2, 1],
      ['2026-01-07', 2, 0],
    ]);
    expect(days[0].label).toMatch(/05\/01/);
  });

  it('lists who is above and below the fair share this month', async () => {
    const { db, a, b } = await seeded();
    const o = await fairnessOverview(db, '2026-01-15');
    expect(o.from).toBe('2026-01-01');
    expect(o.assignments).toBe(5); // active soldiers only
    expect(o.over.map((r) => r.soldierId)).toEqual([a.id]);
    expect(o.under.map((r) => r.soldierId)).toEqual([b.id]);
    expect(o.score).not.toBeNull();
  });
});
