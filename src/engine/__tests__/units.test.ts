import { describe, expect, it } from 'vitest';
import { checkStatic, rotationClash, weeklyLimitReached } from '../constraints';
import { excess } from '../explain';
import { normalizeWeights, soldierCost } from '../fairness';
import { buildModel, makeSlotItem, insertSorted } from '../model';
import { rankReplacements } from '../replacement';
import { mulberry32, seededPermutation } from '../rng';
import { duty, existing, makeInput, soldier, soldiers } from './helpers';

describe('rng', () => {
  it('is reproducible for a seed', () => {
    const a = mulberry32(42);
    const b = mulberry32(42);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
    expect(seededPermutation(10, 5)).toEqual(seededPermutation(10, 5));
    expect([...seededPermutation(10, 5)].sort((x, y) => x - y)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });
});

describe('fairness weights', () => {
  it('normalises to a sum of 1', () => {
    const w = normalizeWeights({ total: 50, night: 50 });
    expect(w.total).toBe(0.5);
    expect(w.night).toBe(0.5);
    expect(w.history).toBe(0);
  });
  it('all zero stays zero and junk becomes zero', () => {
    const w = normalizeWeights({ total: 0, night: -5, easy: Number.NaN });
    expect(Object.values(w).every((v) => v === 0)).toBe(true);
  });
  it('cost grows with load and is lower for the same load with more availability', () => {
    const model = buildModel(makeInput({ soldiers: soldiers(2), availability: [{ soldierId: 's02', startDate: '2026-01-05', endDate: '2026-01-08', type: 'leave' }] }));
    const [a, b] = model.soldiers;
    const slot = model.slots[0];
    const one = (s: typeof a) => insertSorted(s.items, makeSlotItem(slot, s.soldier.id, 'n:0:0'));
    expect(soldierCost(model, a, one(a))).toBeGreaterThan(soldierCost(model, a));
    expect(soldierCost(model, b, one(b))).toBeGreaterThan(soldierCost(model, a, one(a)));
  });
  it('fair-share rounding tolerance', () => {
    expect(excess(3, 3.4)).toBe(0);
    expect(excess(4, 3.4)).toBe(0);
    expect(excess(5, 3.4)).toBe(1);
    expect(excess(2, 3)).toBe(1);
  });
});

describe('constraint helpers', () => {
  it('static checks name the first broken rule', () => {
    const model = buildModel(makeInput({ soldiers: [soldier('a', { active: false }), soldier('b', { excludedDutyIds: ['d1'] }), soldier('c')] }));
    const slot = model.slots[0];
    const opts = { exitBlocksDuty: true };
    expect(model.soldiers.map((s) => checkStatic(s, slot, opts))).toEqual(['inactive', 'excluded', null]);
  });
  it('weekly limit counts any 7-day window', () => {
    const d = duty('d1');
    const model = buildModel(makeInput({ soldiers: [soldier('a', { restrictions: { noNight: false, noWeekend: false, maxPerWeek: 2, blockedWeekdays: [] } })], existing: [existing('e1', 'a', d, '2026-01-01'), existing('e2', 'a', d, '2026-01-06')] }));
    const s = model.soldiers[0];
    const byDate = (date: string) => model.slots.find((x) => x.date === date)!;
    expect(weeklyLimitReached(s.items, byDate('2026-01-07'), 2)).toBe(true); // window 01–07 has 2 already
    expect(weeklyLimitReached(s.items, byDate('2026-01-11'), 2)).toBe(false); // window 05–11 has 1
  });
  it('rotation clash only within the window and the same category', () => {
    const g = duty('g', { rotation: { avoidRepeatDays: 2, mandatory: true } });
    const model = buildModel(makeInput({ duties: [g], soldiers: [soldier('a')], existing: [existing('e', 'a', g, '2026-01-05')] }));
    const it = model.soldiers[0].items[0];
    const at = (date: string) => model.slots.find((x) => x.date === date)!;
    expect(rotationClash(it, at('2026-01-07'))).toBe(true);
    expect(rotationClash(it, at('2026-01-08'))).toBe(false);
  });
});

describe('replacement ranking', () => {
  it('puts feasible, less-loaded soldiers first and explains the rest', () => {
    const d = duty('d1');
    const input = makeInput({
      soldiers: soldiers(4),
      duties: [d],
      existing: [existing('target', 's01', d, '2026-01-08'), existing('b1', 's02', d, '2026-01-05'), existing('b2', 's02', d, '2026-01-06')],
      availability: [{ soldierId: 's04', startDate: '2026-01-08', endDate: '2026-01-08', type: 'leave' }],
      options: { generate: false },
    });
    const ranked = rankReplacements(input, { dutyId: 'd1', date: '2026-01-08', assignmentId: 'target' });
    // s01 (once the replaced assignment is removed) and s03 both have no load: a seeded tie.
    expect(new Set(ranked.slice(0, 2).map((r) => r.soldierId))).toEqual(new Set(['s01', 's03']));
    expect(ranked.slice(2).map((r) => r.soldierId)).toEqual(['s02', 's04']);
    expect(ranked[3]).toMatchObject({ feasible: false, reason: 'Σε άδεια ή απουσία' });
    expect(ranked[1].costIncrease).toBeLessThan(ranked[2].costIncrease);
  });
  it('returns nothing for an unknown duty', () => {
    expect(rankReplacements(makeInput(), { dutyId: 'nope', date: '2026-01-05' })).toEqual([]);
  });
});
