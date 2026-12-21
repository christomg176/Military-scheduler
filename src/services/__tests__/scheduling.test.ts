import { describe, expect, it } from 'vitest';
import { runEngine } from '../../engine';
import { freshDb } from '../../test/db';
import { makeAssignment, makeDuty, makeSoldier } from '../../test/factories';
import { nowIso } from '../../lib/ids';
import {
  buildEngineInput,
  buildFairnessReport,
  existingInPeriod,
  loadFairnessSettings,
  saveFairnessSettings,
  saveGeneratedSchedule,
  weightsFromSettings,
  type GenerationParams,
} from '../scheduling';

async function setup() {
  const db = await freshDb();
  const soldiers = [makeSoldier(), makeSoldier(), makeSoldier()];
  const gate = makeDuty({ name: 'Πύλη Δοκιμής', requiredPersonnel: 1 });
  await db.soldiers.bulkAdd(soldiers);
  await db.duties.add(gate);
  const params: GenerationParams = {
    startDate: '2026-01-05',
    endDate: '2026-01-11',
    soldierIds: soldiers.map((s) => s.id),
    dutyIds: [gate.id],
    lookbackDays: 30,
    seed: 1,
    mode: 'replace',
    weights: weightsFromSettings(await loadFairnessSettings(db)),
  };
  return { db, soldiers, gate, params };
}

describe('scheduling service', () => {
  it('generates, saves with snapshots, and records the run', async () => {
    const { db, params, gate } = await setup();
    const result = runEngine(await buildEngineInput(db, params));
    const out = await saveGeneratedSchedule(db, params, result);
    expect(out.added).toBe(7);
    const rows = await db.assignments.toArray();
    expect(rows).toHaveLength(7);
    expect(rows.every((r) => r.source === 'auto' && r.scheduleRunId === out.runId && r.dutyNameSnapshot === gate.name && r.soldierNameSnapshot)).toBe(true);
    const run = await db.schedulingHistory.get(out.runId);
    expect(run?.summary).toMatch(/7 αναθέσεις/);
    expect((await db.activityLog.toArray()).some((a) => a.kind === 'schedule')).toBe(true);
  });

  it('replace mode regenerates unlocked assignments but keeps locked ones', async () => {
    const { db, params, soldiers, gate } = await setup();
    const locked = makeAssignment(soldiers[0], gate, '2026-01-06', { isLocked: true });
    const loose = makeAssignment(soldiers[1], gate, '2026-01-07');
    const outside = makeAssignment(soldiers[2], gate, '2026-01-15');
    await db.assignments.bulkAdd([locked, loose, outside]);
    expect(await existingInPeriod(db, params.startDate, params.endDate, params.dutyIds)).toEqual({ total: 2, locked: 1 });

    const input = await buildEngineInput(db, params);
    expect(input.existing.map((e) => e.id).sort()).toEqual([locked.id, outside.id].sort());
    const out = await saveGeneratedSchedule(db, params, runEngine(input));
    expect(out).toMatchObject({ added: 6, removed: 1 });
    expect(await db.assignments.get(locked.id)).toBeDefined();
    expect(await db.assignments.get(loose.id)).toBeUndefined();
    expect(await db.assignments.get(outside.id)).toBeDefined();
    expect(await db.assignments.where('date').between('2026-01-05', '2026-01-11', true, true).count()).toBe(7);
  });

  it('keep mode only fills the gaps', async () => {
    const { db, params, soldiers, gate } = await setup();
    await db.assignments.add(makeAssignment(soldiers[1], gate, '2026-01-07'));
    const p = { ...params, mode: 'keep' as const };
    const out = await saveGeneratedSchedule(db, p, runEngine(await buildEngineInput(db, p)));
    expect(out).toMatchObject({ added: 6, removed: 0 });
  });

  it('ignores requirements on deleted qualifications and skips deleted soldiers', async () => {
    const { db, params, gate, soldiers } = await setup();
    await db.qualifications.add({ id: 'q-old', name: 'Παλιό', description: '', createdAt: nowIso(), updatedAt: nowIso(), deletedAt: nowIso() });
    await db.duties.update(gate.id, { requiredQualificationIds: ['q-old'] });
    await db.soldiers.update(soldiers[2].id, { deletedAt: nowIso() });
    const input = await buildEngineInput(db, params);
    expect(input.duties.find((d) => d.id === gate.id)?.requiredQualificationIds).toEqual([]);
    expect(input.soldiers).toHaveLength(2);
    expect(runEngine(input).coverage.filled).toBe(7);
  });

  it('passes availability and history into the engine', async () => {
    const { db, params, soldiers, gate } = await setup();
    await db.availability.add({ id: 'a1', soldierId: soldiers[0].id, startDate: '2026-01-01', endDate: '2026-01-31', type: 'leave', reason: '', createdAt: nowIso(), updatedAt: nowIso(), deletedAt: null });
    await db.assignments.add(makeAssignment(soldiers[1], gate, '2025-12-30'));
    const input = await buildEngineInput(db, params);
    expect(input.availability).toHaveLength(1);
    expect(input.existing).toHaveLength(1);
    const r = runEngine(input);
    expect(r.assignments.some((a) => a.soldierId === soldiers[0].id)).toBe(false);
  });

  it('fairness settings round-trip with clamping', async () => {
    const { db } = await setup();
    const rows = await loadFairnessSettings(db);
    await saveFairnessSettings(db, rows.map((r) => (r.id === 'night' ? { ...r, weight: 250, enabled: false } : r)));
    const saved = await loadFairnessSettings(db);
    expect(saved.find((r) => r.id === 'night')).toEqual({ id: 'night', weight: 100, enabled: false });
    expect(weightsFromSettings(saved).night).toBe(0);
  });

  it('fairness report evaluates what is already scheduled', async () => {
    const { db, soldiers, gate } = await setup();
    await db.duties.update(gate.id, { isActive: true });
    await db.assignments.bulkAdd([makeAssignment(soldiers[0], gate, '2026-01-05'), makeAssignment(soldiers[0], gate, '2026-01-06'), makeAssignment(soldiers[1], gate, '2026-01-07')]);
    const report = await buildFairnessReport(db, '2026-01-05', '2026-01-07');
    expect(report.assignments).toEqual([]);
    expect(report.soldierReports.map((r) => r.total).sort()).toEqual([0, 1, 2]);
    expect(report.unfilled).toEqual([]);
  });
});
