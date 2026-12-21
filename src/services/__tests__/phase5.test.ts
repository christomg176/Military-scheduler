import { beforeEach, describe, expect, it } from 'vitest';
import { blockedAssignments, createAvailability, deleteAvailability, updateAvailability } from '../../db/repositories/availability';
import { setSetting } from '../../db/settings';
import { ValidationError } from '../../lib/errors';
import { assignmentDays } from '../../lib/dates';
import { clearUndo, recordChange, redo, undo } from '../../state/undo';
import { freshDb } from '../../test/db';
import { makeAssignment, makeDuty, makeSoldier } from '../../test/factories';
import { auditPeriod, changeSoldier, rankCandidates } from '../editing';
import { applyExitProposal, exitHistory, loadExitBoard, setExitStatus, suggestExits } from '../exits';
import { assignmentsNeedingReplacement, replacementHistory } from '../replacements';

async function setup() {
  const db = await freshDb();
  const soldiers = ['Άλφα Α', 'Βήτα Β', 'Γάμμα Γ', 'Δέλτα Δ'].map((fullName) => makeSoldier({ fullName }));
  const gate = makeDuty({ name: 'Πύλη Δοκιμής', startTime: '08:00', endTime: '16:00' });
  const night = makeDuty({ name: 'Νυχτερινή Δοκιμής', startTime: '22:00', endTime: '06:00', isNight: true });
  await db.soldiers.bulkAdd(soldiers);
  await db.duties.bulkAdd([gate, night]);
  const [a, b, c, d] = soldiers;
  return { db, a, b, c, d, gate, night };
}

beforeEach(clearUndo);

describe('assignment days', () => {
  it('covers an overnight duty, but not the next day for one ending at midnight', () => {
    expect(assignmentDays({ date: '2026-01-05', end: '2026-01-06T06:00' })).toEqual(['2026-01-05', '2026-01-06']);
    expect(assignmentDays({ date: '2026-01-05', end: '2026-01-06T00:00' })).toEqual(['2026-01-05']);
    expect(assignmentDays({ date: '2026-01-05', end: '2026-01-05T16:00' })).toEqual(['2026-01-05']);
  });
});

describe('availability records', () => {
  it('validates, saves, edits and soft-deletes, logging each step', async () => {
    const { db, a } = await setup();
    await expect(createAvailability({ soldierId: a.id, startDate: '2026-01-10', endDate: '2026-01-05', type: 'leave' }, db)).rejects.toBeInstanceOf(ValidationError);
    await expect(createAvailability({ soldierId: 'missing', startDate: '2026-01-05', endDate: '2026-01-06', type: 'leave' }, db)).rejects.toBeInstanceOf(ValidationError);

    const row = await createAvailability({ soldierId: a.id, startDate: '2026-01-05', endDate: '2026-01-07', type: 'leave', reason: ' Κανονική ' }, db);
    expect(row.reason).toBe('Κανονική');
    await updateAvailability(row.id, { soldierId: a.id, startDate: '2026-01-05', endDate: '2026-01-09', type: 'medical', reason: '' }, db);
    expect(await db.availability.get(row.id)).toMatchObject({ endDate: '2026-01-09', type: 'medical' });
    await deleteAvailability(row.id, db);
    expect((await db.availability.get(row.id))?.deletedAt).toBeTruthy();
    expect((await db.activityLog.toArray()).filter((l) => l.kind === 'availability')).toHaveLength(3);
  });

  it('lists the saved duties a new absence would block (restrictions only block night/difficult ones)', async () => {
    const { db, a, gate, night } = await setup();
    await db.assignments.bulkAdd([
      makeAssignment(a, gate, '2026-01-05'),
      makeAssignment(a, night, '2026-01-04', { start: '2026-01-04T22:00', end: '2026-01-05T06:00' }),
      makeAssignment(a, gate, '2026-01-08'),
    ]);
    expect(await blockedAssignments(db, { soldierId: a.id, startDate: '2026-01-05', endDate: '2026-01-06', type: 'leave' })).toHaveLength(2);
    const restricted = await blockedAssignments(db, { soldierId: a.id, startDate: '2026-01-05', endDate: '2026-01-06', type: 'restricted' });
    expect(restricted.map((r) => r.dutyId)).toEqual([night.id]);
  });

  it('makes the soldier\'s saved duties show up as conflicts needing replacement', async () => {
    const { db, a, gate } = await setup();
    const row = makeAssignment(a, gate, '2026-01-05');
    await db.assignments.add(row);
    expect(await assignmentsNeedingReplacement(db, '2026-01-01', '2026-01-31')).toHaveLength(0);
    await createAvailability({ soldierId: a.id, startDate: '2026-01-05', endDate: '2026-01-05', type: 'leave' }, db);
    const needs = await assignmentsNeedingReplacement(db, '2026-01-01', '2026-01-31');
    expect(needs).toHaveLength(1);
    expect(needs[0]).toMatchObject({ violations: ['unavailable'], finalized: false });
    expect(needs[0].assignment.id).toBe(row.id);
  });
});

describe('Εξοδούχοι / Αδειούχοι', () => {
  it('keeps one mark per soldier and day, and clears it', async () => {
    const { db, a } = await setup();
    await setExitStatus(db, a.id, '2026-01-05', 'exit');
    await setExitStatus(db, a.id, '2026-01-05', 'stay');
    expect(await db.exitRecords.toArray()).toEqual([expect.objectContaining({ soldierId: a.id, date: '2026-01-05', status: 'stay' })]);
    await setExitStatus(db, a.id, '2026-01-05', 'stay');
    await setExitStatus(db, a.id, '2026-01-05', null);
    expect(await db.exitRecords.count()).toBe(0);
    expect((await db.activityLog.toArray()).filter((l) => l.kind === 'exit')).toHaveLength(3);
  });

  it('board shows marks, absences and duties (an overnight duty counts on both days)', async () => {
    const { db, a, b, night } = await setup();
    await db.assignments.add(makeAssignment(a, night, '2026-01-04', { start: '2026-01-04T22:00', end: '2026-01-05T06:00' }));
    await createAvailability({ soldierId: b.id, startDate: '2026-01-05', endDate: '2026-01-05', type: 'leave' }, db);
    await setExitStatus(db, b.id, '2026-01-06', 'exit');
    const board = await loadExitBoard(db, '2026-01-05', '2026-01-06');
    expect(board.cells.get(`${a.id}|2026-01-05`)?.duties).toEqual(['Νυχτερινή Δοκιμής']);
    expect(board.cells.get(`${b.id}|2026-01-05`)?.absent).toBe('leave');
    expect(board.cells.get(`${b.id}|2026-01-06`)?.status).toBe('exit');
  });

  it('suggests fairly: soldiers on duty are never Αδειούχοι, absent ones get nothing, the rest rotate', async () => {
    const { db, a, b, c, d, gate } = await setup();
    await db.assignments.add(makeAssignment(a, gate, '2026-01-05'));
    await createAvailability({ soldierId: d.id, startDate: '2026-01-05', endDate: '2026-01-06', type: 'leave' }, db);
    // b was Αδειούχος recently, so c goes first.
    await setExitStatus(db, b.id, '2026-01-04', 'stay');

    const p = await suggestExits(db, { from: '2026-01-05', to: '2026-01-06', staysPerDay: 1, keepExisting: true });
    const day1 = new Map(p.days[0].rows.map((r) => [r.soldierId, r]));
    expect(day1.get(a.id)).toMatchObject({ status: null });
    expect(day1.get(a.id)?.reason).toMatch(/Έχει υπηρεσία/);
    expect(day1.get(c.id)?.status).toBe('stay');
    expect(day1.get(b.id)?.status).toBe('exit');
    expect(day1.get(d.id)?.status).toBeNull();
    expect(p.days[0]).toMatchObject({ stays: 1, exits: 1, shortfall: 0 });
    // Day 2: nobody on duty; a has no Αδειούχος days and the fewest exits, so a goes first.
    const day2 = new Map(p.days[1].rows.map((r) => [r.soldierId, r]));
    expect(day2.get(a.id)?.status).toBe('stay');
    expect(day2.get(b.id)?.status).toBe('exit');
    expect(day2.get(c.id)?.status).toBe('exit');
    expect(p.days[1].stays).toBe(1);

    // Deterministic
    expect(await suggestExits(db, { from: '2026-01-05', to: '2026-01-06', staysPerDay: 1, keepExisting: true })).toEqual(p);

    expect(await applyExitProposal(db, p)).toBe(p.changes);
    const again = await suggestExits(db, { from: '2026-01-05', to: '2026-01-06', staysPerDay: 1, keepExisting: true });
    expect(again.changes).toBe(0);

    const history = await exitHistory(db, '2026-01-01', '2026-01-31');
    const hb = history.find((h) => h.soldierId === b.id)!;
    expect(hb).toMatchObject({ stays: 1, exits: 2, lastStay: '2026-01-04' });
  });

  it('reports a shortfall when too few soldiers are available', async () => {
    const { db } = await setup();
    const p = await suggestExits(db, { from: '2026-01-05', to: '2026-01-05', staysPerDay: 6, keepExisting: false });
    expect(p.days[0]).toMatchObject({ stays: 4, exits: 0, shortfall: 2 });
  });

  it('a soldier on duty is not proposed as Αδειούχος even when more are needed', async () => {
    const { db, a, gate } = await setup();
    await db.assignments.add(makeAssignment(a, gate, '2026-01-05'));
    const p = await suggestExits(db, { from: '2026-01-05', to: '2026-01-05', staysPerDay: 6, keepExisting: false });
    expect(p.days[0].rows.find((r) => r.soldierId === a.id)?.status).toBeNull();
    expect(p.days[0]).toMatchObject({ stays: 3, shortfall: 3 });
  });

  it('with the duty rule off, soldiers on duty may go out', async () => {
    const { db, a, gate } = await setup();
    await setSetting('exitBlocksDuty', false, db);
    await db.assignments.add(makeAssignment(a, gate, '2026-01-05'));
    const p = await suggestExits(db, { from: '2026-01-05', to: '2026-01-05', staysPerDay: 0, keepExisting: false });
    expect(p.days[0].rows.find((r) => r.soldierId === a.id)?.status).toBe('exit');
  });

  it('marking a soldier on duty as Εξοδούχος flags the duty', async () => {
    const { db, a, gate } = await setup();
    const row = makeAssignment(a, gate, '2026-01-05');
    await db.assignments.add(row);
    await setExitStatus(db, a.id, '2026-01-05', 'exit');
    expect((await auditPeriod(db, '2026-01-05', '2026-01-05')).get(row.id)).toContain('exit');
  });

  it('marking a soldier on duty as Αδειούχος flags the duty, even with the exit rule off', async () => {
    const { db, a, b, gate } = await setup();
    await setSetting('exitBlocksDuty', false, db);
    const row = makeAssignment(a, gate, '2026-01-05');
    await db.assignments.add(row);
    await setExitStatus(db, a.id, '2026-01-05', 'stay');
    expect((await auditPeriod(db, '2026-01-05', '2026-01-05')).get(row.id)).toContain('stay');
    const needs = await assignmentsNeedingReplacement(db, '2026-01-05', '2026-01-05');
    expect(needs.map((n) => n.assignment.id)).toEqual([row.id]);
    const ranked = await rankCandidates(db, { dutyId: gate.id, date: '2026-01-05', assignmentId: row.id }, { from: '2026-01-05', to: '2026-01-05' });
    expect(ranked.find((c) => c.soldierId === a.id)?.violations).toContain('stay');
    expect(ranked.find((c) => c.soldierId === b.id)?.violations).toEqual([]);
  });
});

describe('replacements', () => {
  it('records a replacement with its reason, and undo/redo removes and restores the record', async () => {
    const { db, a, b, gate } = await setup();
    const row = makeAssignment(a, gate, '2026-01-05');
    await db.assignments.add(row);
    const change = await changeSoldier(db, row.id, b.id, { replacement: { reason: 'Ασθένεια' } });
    recordChange(change);
    const saved = await db.assignments.get(row.id);
    expect(saved).toMatchObject({ soldierId: b.id, source: 'replacement' });
    expect(saved?.notes).toMatch(/Αντικατάσταση του\/της Άλφα Α: Ασθένεια/);
    const history = await replacementHistory(db);
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({ originalName: 'Άλφα Α', replacementName: 'Βήτα Β', dutyName: 'Πύλη Δοκιμής', record: expect.objectContaining({ reason: 'Ασθένεια', date: '2026-01-05' }) });
    expect((await db.activityLog.toArray()).some((l) => l.kind === 'replacement')).toBe(true);

    expect((await undo(db)).ok).toBe(true);
    expect(await db.replacements.count()).toBe(0);
    expect((await db.assignments.get(row.id))?.soldierId).toBe(a.id);
    expect((await redo(db)).ok).toBe(true);
    expect(await db.replacements.count()).toBe(1);
    expect((await db.assignments.get(row.id))?.soldierId).toBe(b.id);
  });

  it('a plain change of soldier writes no replacement record', async () => {
    const { db, a, b, gate } = await setup();
    const row = makeAssignment(a, gate, '2026-01-05');
    await db.assignments.add(row);
    await changeSoldier(db, row.id, b.id);
    expect(await db.replacements.count()).toBe(0);
    expect((await db.assignments.get(row.id))?.source).toBe('manual');
  });

  it('ranks the absent soldier\'s replacements: available soldiers first', async () => {
    const { db, a, gate } = await setup();
    const row = makeAssignment(a, gate, '2026-01-05');
    await db.assignments.add(row);
    await createAvailability({ soldierId: a.id, startDate: '2026-01-05', endDate: '2026-01-05', type: 'medical' }, db);
    const ranked = await rankCandidates(db, { dutyId: gate.id, date: '2026-01-05', assignmentId: row.id }, { from: '2026-01-05', to: '2026-01-11' });
    expect(ranked[0].feasible).toBe(true);
    expect(ranked.find((r) => r.soldierId === a.id)?.violations).toContain('unavailable');
  });
});
