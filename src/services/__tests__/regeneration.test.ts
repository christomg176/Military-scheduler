import { beforeEach, describe, expect, it } from 'vitest';
import { runEngine } from '../../engine';
import { clearUndo, recordChange, undo } from '../../state/undo';
import { freshDb } from '../../test/db';
import { makeAssignment, makeDuty, makeSoldier } from '../../test/factories';
import { finalizePeriod } from '../editing';
import { applyRegeneration, diffRegeneration, prepareRegeneration, type RegenRequest } from '../regeneration';

const WEEK = { from: '2026-01-05', to: '2026-01-11' };

async function setup() {
  const db = await freshDb();
  const soldiers = [makeSoldier({ fullName: 'Άλφα' }), makeSoldier({ fullName: 'Βήτα' }), makeSoldier({ fullName: 'Γάμμα' }), makeSoldier({ fullName: 'Δέλτα' })];
  const gate = makeDuty({ name: 'Πύλη', startTime: '08:00', endTime: '16:00' });
  const kitchen = makeDuty({ name: 'Μαγειρεία', startTime: '06:00', endTime: '14:00', recurrence: { kind: 'weekdays', days: [1, 3] } });
  await db.soldiers.bulkAdd(soldiers);
  await db.duties.bulkAdd([gate, kitchen]);
  // Soldier 0 holds every gate duty: deliberately unfair.
  const rows = ['2026-01-05', '2026-01-06', '2026-01-07', '2026-01-08', '2026-01-09', '2026-01-10', '2026-01-11'].map((d) => makeAssignment(soldiers[0], gate, d));
  await db.assignments.bulkAdd(rows);
  return { db, soldiers, gate, kitchen, rows };
}

async function run(db: Awaited<ReturnType<typeof setup>>['db'], req: RegenRequest) {
  const prepared = await prepareRegeneration(db, req);
  const result = runEngine(prepared.input);
  const [soldiers, duties] = await Promise.all([db.soldiers.toArray(), db.duties.toArray()]);
  return { prepared, result, diff: diffRegeneration(prepared, result, soldiers, duties) };
}

beforeEach(clearUndo);

describe('partial regeneration', () => {
  it('regenerates one day only, judged against the whole week', async () => {
    const { db, rows, soldiers, kitchen } = await setup();
    const { prepared, result, diff } = await run(db, { ...WEEK, scope: { kind: 'day', date: '2026-01-07' }, seed: 1 });
    expect(prepared.input.slotKeys?.sort()).toEqual([`${kitchen.id}|2026-01-07`, `${rows[2].dutyId}|2026-01-07`].sort());
    expect(prepared.dropped.map((r) => r.id)).toEqual([rows[2].id]);
    // Only that day's slots get people; the overloaded soldier loses the gate.
    expect(result.assignments.every((a) => a.date === '2026-01-07')).toBe(true);
    expect(result.assignments.some((a) => a.soldierId === soldiers[0].id)).toBe(false);
    expect(diff.removed.map((r) => r.id)).toEqual([rows[2].id]);
    expect(diff.added).toHaveLength(2); // gate + kitchen (Wednesday)
    expect(diff.changed.map((c) => c.dutyName).sort()).toEqual(['Μαγειρεία', 'Πύλη']);
    expect(prepared.before.coverage).toEqual({ required: 2, filled: 1 });
    expect(result.coverage).toEqual({ required: 2, filled: 2 });

    const change = await applyRegeneration(db, prepared, result, diff);
    expect(await db.assignments.get(rows[2].id)).toBeUndefined();
    expect(await db.assignments.where('date').equals('2026-01-07').count()).toBe(2);
    expect(await db.assignments.count()).toBe(8);
    const run1 = (await db.schedulingHistory.toArray())[0];
    expect((run1.configurationSnapshot as { mode: string }).mode).toBe('partial');

    recordChange(change);
    await undo(db);
    expect(await db.assignments.get(rows[2].id)).toBeDefined();
    expect(await db.assignments.count()).toBe(7);
  });

  it('keeps locked assignments and touches only the selection', async () => {
    const { db, rows } = await setup();
    await db.assignments.update(rows[0].id, { isLocked: true });
    const { prepared, diff } = await run(db, { ...WEEK, scope: { kind: 'selection', assignmentIds: [rows[0].id, rows[1].id] }, seed: 1 });
    expect(prepared.lockedKept).toBe(1);
    expect(prepared.dropped.map((r) => r.id)).toEqual([rows[1].id]);
    expect(diff.added.every((a) => a.date === '2026-01-06' || a.date === '2026-01-05')).toBe(true);
    expect(diff.added.some((a) => a.date === '2026-01-05')).toBe(false); // the locked slot is full
  });

  it('regenerates a duty across the period and keeps unchanged rows untouched', async () => {
    const { db, rows, gate, soldiers } = await setup();
    const { prepared, result, diff } = await run(db, { ...WEEK, scope: { kind: 'duty', dutyId: gate.id }, seed: 1 });
    expect(prepared.dropped).toHaveLength(7);
    expect(diff.kept.length + diff.removed.length).toBe(7);
    expect(diff.added.length).toBe(7 - diff.kept.length);
    const per = new Map<string, number>();
    for (const a of result.assignments) per.set(a.soldierId, (per.get(a.soldierId) ?? 0) + 1);
    // result.assignments is the whole new schedule of the duty (kept rows included).
    expect(Math.max(...soldiers.map((s) => per.get(s.id) ?? 0)) - Math.min(...soldiers.map((s) => per.get(s.id) ?? 0))).toBeLessThanOrEqual(1);
    await applyRegeneration(db, prepared, result, diff);
    for (const k of diff.kept) expect((await db.assignments.get(k.id))?.updatedAt).toBe(rows.find((r) => r.id === k.id)?.updatedAt);
  });

  it('refuses finalized days and stale previews', async () => {
    const { db, rows } = await setup();
    const { prepared, result, diff } = await run(db, { ...WEEK, scope: { kind: 'day', date: '2026-01-06' }, seed: 1 });
    await db.assignments.update(rows[1].id, { updatedAt: '2030-01-01T00:00:00.000Z' });
    await expect(applyRegeneration(db, prepared, result, diff)).rejects.toThrow(/άλλαξαν/);

    await finalizePeriod(db, '2026-01-10', '2026-01-11');
    await expect(prepareRegeneration(db, { ...WEEK, scope: { kind: 'all' }, seed: 1 })).rejects.toThrow(/οριστικοποιημένο/);
    await expect(prepareRegeneration(db, { ...WEEK, scope: { kind: 'day', date: '2026-01-05' }, seed: 1 })).resolves.toBeDefined();
  });

  it('explains when there is nothing to regenerate', async () => {
    const { db, gate } = await setup();
    await db.duties.update(gate.id, { isActive: false });
    await expect(prepareRegeneration(db, { ...WEEK, scope: { kind: 'duty', dutyId: gate.id }, seed: 1 })).rejects.toThrow(/δεν είναι ενεργή/);
    await expect(prepareRegeneration(db, { ...WEEK, scope: { kind: 'day', date: '2026-01-06' }, seed: 1 })).rejects.toThrow(/Δεν υπάρχουν ενεργές/);
  });
});
