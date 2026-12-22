import { describe, expect, it } from 'vitest';
import { runEngine } from '../../engine';
import { freshDb } from '../../test/db';
import { largeDataset } from '../../test/largeDataset';
import { coverageAhead, fairnessOverview, getDashboardStats } from '../dashboard';
import { auditPeriod } from '../editing';
import { loadExportData } from '../export/data';
import { buildEngineInput, buildFairnessReport, loadFairnessSettings, saveGeneratedSchedule, weightsFromSettings, type GenerationParams } from '../scheduling';
import { loadStatistics } from '../statistics';

/*
 * The whole pipeline at the size the spec asks for: 150 soldiers × 20 duties
 * × 31 days, with leave, Εξοδούχοι/Αδειούχοι and a previous month of history.
 * Limits are generous (fake-indexeddb is far slower than a browser's
 * IndexedDB); the point is to catch accidental quadratic blow-ups.
 */

const timings: Record<string, number> = {};
async function timed<T>(label: string, fn: () => Promise<T> | T): Promise<T> {
  const t0 = performance.now();
  const out = await fn();
  timings[label] = Math.round(performance.now() - t0);
  return out;
}

describe('scale: 150 soldiers × 20 duties × 31 days', () => {
  it('generates, saves and analyses a month within limits, breaking no rule', async () => {
    const db = await freshDb();
    // The previous month is generated first, so the lookback history is real.
    const data = largeDataset({ from: '2026-12-01', days: 62 });
    await db.soldiers.bulkAdd(data.soldiers);
    await db.duties.bulkAdd(data.duties);
    await db.availability.bulkAdd(data.availability);
    await db.exitRecords.bulkAdd(data.exitRecords);
    const weights = weightsFromSettings(await loadFairnessSettings(db));
    const params = (startDate: string, endDate: string): GenerationParams => ({
      startDate,
      endDate,
      soldierIds: data.soldiers.map((s) => s.id),
      dutyIds: data.duties.map((d) => d.id),
      lookbackDays: 30,
      seed: 1,
      mode: 'keep',
      weights,
    });

    const dec = params('2026-12-01', '2026-12-31');
    await saveGeneratedSchedule(db, dec, runEngine(await buildEngineInput(db, dec)));

    const jan = params('2027-01-01', '2027-01-31');
    const input = await timed('load input', () => buildEngineInput(db, jan));
    const result = await timed('engine', () => runEngine(input));
    const saved = await timed('save', () => saveGeneratedSchedule(db, jan, result));

    expect(result.coverage.required).toBeGreaterThan(800);
    expect(result.coverage.filled / result.coverage.required).toBeGreaterThan(0.98);
    expect(saved.added).toBe(result.assignments.length);
    expect(result.fairnessScore).toBeGreaterThanOrEqual(90);

    // Independent check of every hard rule on what was saved.
    const conflicts = await timed('audit', () => auditPeriod(db, '2027-01-01', '2027-01-31'));
    expect([...conflicts.values()].flat()).toEqual([]);

    const stats = await timed('statistics', () => loadStatistics(db, { from: '2027-01-01', to: '2027-01-31', scope: 'all', department: null }));
    expect(stats.rows).toHaveLength(150);
    expect(stats.summary.assignments).toBe(saved.added);
    await timed('fairness report', () => buildFairnessReport(db, '2027-01-01', '2027-01-31'));
    const exp = await timed('export data', () => loadExportData(db, '2027-01-01', '2027-01-31'));
    expect(exp.rows).toHaveLength(saved.added);
    await timed('dashboard', () => Promise.all([getDashboardStats(db, '2027-01-15'), coverageAhead(db, '2027-01-15'), fairnessOverview(db, '2027-01-15')]));

    console.info('scale timings (ms):', JSON.stringify(timings));
    expect(timings.engine).toBeLessThan(input.options.timeLimitMs + 5000);
    for (const label of ['load input', 'save', 'audit', 'statistics', 'fairness report', 'export data', 'dashboard']) {
      expect(timings[label], label).toBeLessThan(15000);
    }
  }, 180000);
});
