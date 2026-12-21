import { beforeEach, describe, expect, it } from 'vitest';
import { nowIso } from '../../lib/ids';
import { clearUndo, recordChange, redo, undo, useUndo } from '../../state/undo';
import { freshDb } from '../../test/db';
import { makeAssignment, makeDuty, makeSoldier } from '../../test/factories';
import {
  addAssignment,
  auditPeriod,
  changeSoldier,
  ConflictError,
  EditError,
  finalizePeriod,
  finalizedDays,
  moveAssignment,
  rankCandidates,
  removeAssignments,
  setLocked,
  swapSoldiers,
  unfinalizePeriods,
} from '../editing';
import { buildEngineInput, loadFairnessSettings, saveGeneratedSchedule, weightsFromSettings } from '../scheduling';
import { runEngine } from '../../engine';

async function setup() {
  const db = await freshDb();
  const [a, b, c] = [makeSoldier({ fullName: 'Άλφα Α' }), makeSoldier({ fullName: 'Βήτα Β' }), makeSoldier({ fullName: 'Γάμμα Γ' })];
  const gate = makeDuty({ name: 'Πύλη Δοκιμής', startTime: '08:00', endTime: '16:00' });
  const night = makeDuty({ name: 'Νυχτερινή Δοκιμής', startTime: '22:00', endTime: '06:00', isNight: true });
  await db.soldiers.bulkAdd([a, b, c]);
  await db.duties.bulkAdd([gate, night]);
  return { db, a, b, c, gate, night };
}

beforeEach(clearUndo);

describe('manual edits', () => {
  it('adds a manual assignment with the duty times (overnight ends next day), undo and redo', async () => {
    const { db, a, night } = await setup();
    const change = await addAssignment(db, { dutyId: night.id, date: '2026-01-05', soldierId: a.id });
    const row = (await db.assignments.toArray())[0];
    expect(row).toMatchObject({ soldierId: a.id, dutyId: night.id, start: '2026-01-05T22:00', end: '2026-01-06T06:00', source: 'manual', isLocked: false, soldierNameSnapshot: 'Άλφα Α', dutyNameSnapshot: 'Νυχτερινή Δοκιμής' });

    recordChange(change);
    expect((await undo(db)).ok).toBe(true);
    expect(await db.assignments.count()).toBe(0);
    expect(useUndo.getState().future).toHaveLength(1);
    expect((await redo(db)).ok).toBe(true);
    expect(await db.assignments.get(row.id)).toEqual(row);
  });

  it('refuses a rule-breaking edit unless overridden, and notes the override', async () => {
    const { db, a, gate, night } = await setup();
    await db.assignments.add(makeAssignment(a, gate, '2026-01-05', { start: '2026-01-05T08:00', end: '2026-01-05T16:00' }));
    await db.duties.update(night.id, { startTime: '12:00', endTime: '20:00' });
    const err = await addAssignment(db, { dutyId: night.id, date: '2026-01-05', soldierId: a.id }).catch((e) => e);
    expect(err).toBeInstanceOf(ConflictError);
    expect((err as ConflictError).conflicts[0].violations).toContain('overlap');
    expect(await db.assignments.count()).toBe(1);

    await addAssignment(db, { dutyId: night.id, date: '2026-01-05', soldierId: a.id }, { allowConflicts: true });
    const saved = (await db.assignments.where('dutyId').equals(night.id).toArray())[0];
    expect(saved.notes).toMatch(/Παράκαμψη κανόνων: Έχει ήδη υπηρεσία που επικαλύπτεται/);
  });

  it('flags leave as a conflict', async () => {
    const { db, a, gate } = await setup();
    const now = nowIso();
    await db.availability.add({ id: 'l1', soldierId: a.id, startDate: '2026-01-04', endDate: '2026-01-06', type: 'leave', reason: '', createdAt: now, updatedAt: now, deletedAt: null });
    const err = await addAssignment(db, { dutyId: gate.id, date: '2026-01-05', soldierId: a.id }).catch((e) => e);
    expect((err as ConflictError).conflicts[0].violations).toEqual(['unavailable']);
  });

  it('never puts the same soldier twice in one duty and day', async () => {
    const { db, a, gate } = await setup();
    await addAssignment(db, { dutyId: gate.id, date: '2026-01-05', soldierId: a.id });
    await expect(addAssignment(db, { dutyId: gate.id, date: '2026-01-05', soldierId: a.id }, { allowConflicts: true })).rejects.toBeInstanceOf(EditError);
  });

  it('changes the soldier, moves and swaps, keeping snapshots in step', async () => {
    const { db, a, b, gate, night } = await setup();
    const x = makeAssignment(a, gate, '2026-01-05');
    const y = makeAssignment(b, gate, '2026-01-07');
    await db.assignments.bulkAdd([x, y]);

    await changeSoldier(db, x.id, b.id);
    expect(await db.assignments.get(x.id)).toMatchObject({ soldierId: b.id, soldierNameSnapshot: 'Βήτα Β', source: 'manual' });

    await moveAssignment(db, x.id, { dutyId: night.id, date: '2026-01-06' });
    expect(await db.assignments.get(x.id)).toMatchObject({ dutyId: night.id, date: '2026-01-06', start: '2026-01-06T22:00', end: '2026-01-07T06:00', dutyNameSnapshot: 'Νυχτερινή Δοκιμής' });

    await changeSoldier(db, y.id, a.id);
    const change = await swapSoldiers(db, x.id, y.id);
    expect((await db.assignments.get(x.id))?.soldierId).toBe(a.id);
    expect((await db.assignments.get(y.id))?.soldierId).toBe(b.id);
    recordChange(change);
    await undo(db);
    expect((await db.assignments.get(x.id))?.soldierId).toBe(b.id);
  });

  it('locked assignments cannot be edited or removed until unlocked', async () => {
    const { db, a, b, gate } = await setup();
    const x = makeAssignment(a, gate, '2026-01-05');
    await db.assignments.add(x);
    const lock = await setLocked(db, [x.id], true);
    expect(lock?.after[0].isLocked).toBe(true);
    await expect(removeAssignments(db, [x.id])).rejects.toThrow(/κλειδωμένη/);
    await expect(changeSoldier(db, x.id, b.id)).rejects.toThrow(/κλειδωμένη/);
    expect(await setLocked(db, [x.id], true)).toBeNull(); // already locked: no change
    await setLocked(db, [x.id], false);
    const removed = await removeAssignments(db, [x.id]);
    expect(await db.assignments.count()).toBe(0);
    recordChange(removed);
    await undo(db);
    expect((await db.assignments.get(x.id))?.soldierId).toBe(a.id);
  });

  it('clears undo history when the data changed outside it', async () => {
    const { db, a, b, gate } = await setup();
    recordChange(await addAssignment(db, { dutyId: gate.id, date: '2026-01-05', soldierId: a.id }));
    const row = (await db.assignments.toArray())[0];
    await db.assignments.update(row.id, { soldierId: b.id, updatedAt: '2030-01-01T00:00:00.000Z' });
    const res = await undo(db);
    expect(res.ok).toBe(false);
    expect(useUndo.getState().past).toHaveLength(0);
    expect(await db.assignments.count()).toBe(1);
  });
});

describe('live conflicts and candidates', () => {
  it('audits saved assignments in a period', async () => {
    const { db, a, b, gate, night } = await setup();
    const ok = makeAssignment(b, gate, '2026-01-05');
    const x = makeAssignment(a, gate, '2026-01-05');
    const y = makeAssignment(a, night, '2026-01-05', { start: '2026-01-05T10:00', end: '2026-01-05T18:00' });
    await db.assignments.bulkAdd([ok, x, y]);
    await db.soldiers.update(b.id, { restrictions: { noNight: false, noWeekend: false, maxPerWeek: null, blockedWeekdays: [1] } });
    const audit = await auditPeriod(db, '2026-01-05', '2026-01-11');
    expect(audit.get(x.id)).toEqual(['overlap']);
    expect(audit.get(y.id)).toEqual(['overlap']);
    expect(audit.get(ok.id)).toEqual(['blockedWeekday']); // 2026-01-05 is a Monday
  });

  it('ranks candidates fairest first and marks who is already in the slot', async () => {
    const { db, a, b, c, gate } = await setup();
    await db.assignments.bulkAdd([makeAssignment(a, gate, '2026-01-05'), makeAssignment(b, gate, '2026-01-06'), makeAssignment(b, gate, '2026-01-07')]);
    const ranked = await rankCandidates(db, { dutyId: gate.id, date: '2026-01-05' }, { from: '2026-01-05', to: '2026-01-11' });
    expect(ranked[0].soldierId).toBe(c.id); // no duties yet
    const aRow = ranked.find((r) => r.soldierId === a.id)!;
    expect(aRow.alreadyAssigned).toBe(true);
    expect(aRow.feasible).toBe(false);
    expect(ranked[ranked.length - 1].soldierId).toBe(a.id);
  });
});

describe('finalization', () => {
  it('locks the period, blocks edits, and lifting it unlocks only what it locked', async () => {
    const { db, a, b, gate } = await setup();
    const pre = makeAssignment(a, gate, '2026-01-05', { isLocked: true });
    const loose = makeAssignment(b, gate, '2026-01-06');
    await db.assignments.bulkAdd([pre, loose]);
    recordChange(await addAssignment(db, { dutyId: gate.id, date: '2026-01-09', soldierId: a.id }));

    const record = await finalizePeriod(db, '2026-01-05', '2026-01-11');
    expect(record.lockedAssignmentIds).toHaveLength(2);
    expect((await db.assignments.get(loose.id))?.isLocked).toBe(true);
    expect([...(await finalizedDays(db, '2026-01-01', '2026-01-06'))]).toEqual(['2026-01-05', '2026-01-06']);
    await expect(addAssignment(db, { dutyId: gate.id, date: '2026-01-07', soldierId: a.id })).rejects.toThrow(/οριστικοποιημένο/);
    expect((await undo(db)).ok).toBe(false); // undo cannot reach into a finalized period

    const params = { startDate: '2026-01-10', endDate: '2026-01-16', soldierIds: [a.id, b.id], dutyIds: [gate.id], lookbackDays: 0, seed: 1, mode: 'replace' as const, weights: weightsFromSettings(await loadFairnessSettings(db)) };
    await expect(saveGeneratedSchedule(db, params, runEngine(await buildEngineInput(db, params)))).rejects.toThrow(/οριστικοποιημένο/);

    expect(await unfinalizePeriods(db, '2026-01-07', '2026-01-07')).toBe(1);
    expect((await db.assignments.get(loose.id))?.isLocked).toBe(false);
    expect((await db.assignments.get(pre.id))?.isLocked).toBe(true);
    expect(await db.finalizedPeriods.count()).toBe(0);
  });

  it('wizard saves return an undoable change', async () => {
    const { db, a, b, gate } = await setup();
    const old = makeAssignment(a, gate, '2026-01-05');
    await db.assignments.add(old);
    const params = { startDate: '2026-01-05', endDate: '2026-01-11', soldierIds: [a.id, b.id], dutyIds: [gate.id], lookbackDays: 0, seed: 1, mode: 'replace' as const, weights: weightsFromSettings(await loadFairnessSettings(db)) };
    const out = await saveGeneratedSchedule(db, params, runEngine(await buildEngineInput(db, params)));
    expect(out.change.before.map((r) => r.id)).toEqual([old.id]);
    expect(out.change.after).toHaveLength(7);
    recordChange(out.change);
    await undo(db);
    expect((await db.assignments.toArray()).map((r) => r.id)).toEqual([old.id]);
  });
});
