import { describe, expect, it } from 'vitest';
import { runEngine } from '../index';
import { auditAssignments } from '../audit';
import { rankReplacements } from '../replacement';
import { duty, existing, makeInput, soldier, soldiers } from './helpers';
import { validateSchedule } from './validator';

describe('assignment audit', () => {
  it('reports every rule an existing assignment breaks', () => {
    const night = duty('n', { startTime: '22:00', endTime: '06:00', isNight: true, minRestAfterHours: 12 });
    const day = duty('d', { startTime: '10:00', endTime: '18:00' });
    const input = makeInput({
      soldiers: [soldier('s01', { restrictions: { noNight: true, noWeekend: false, maxPerWeek: null, blockedWeekdays: [] } }), soldier('s02')],
      duties: [night, day],
      existing: [existing('a', 's01', night, '2026-01-05'), existing('b', 's01', day, '2026-01-06'), existing('ok', 's02', day, '2026-01-05')],
      availability: [{ soldierId: 's01', startDate: '2026-01-06', endDate: '2026-01-06', type: 'leave' }],
      options: { generate: false },
    });
    const audit = new Map(auditAssignments(input).map((a) => [a.assignmentId, a.violations]));
    // The night duty runs into the leave day and breaks the soldier's no-night rule; the next day's duty breaks rest and leave.
    expect(audit.get('a')).toEqual(['unavailable', 'noNight', 'rest']);
    expect(audit.get('b')).toEqual(['unavailable', 'rest']);
    expect(audit.has('ok')).toBe(false);
    expect(auditAssignments(input, new Set(['b'])).map((a) => a.assignmentId)).toEqual(['b']);
  });

  it('ignores context outside the period but uses it for rest', () => {
    const d = duty('d1', { startTime: '20:00', endTime: '08:00', minRestAfterHours: 24 });
    const input = makeInput({ startDate: '2026-01-06', endDate: '2026-01-06', soldiers: soldiers(1), duties: [d], existing: [existing('prev', 's01', d, '2026-01-05'), existing('cur', 's01', d, '2026-01-06')], options: { generate: false } });
    expect(auditAssignments(input)).toEqual([{ assignmentId: 'cur', violations: ['rest'] }]);
  });
});

describe('slot-limited generation', () => {
  it('fills only the requested slots and still counts the rest of the period', () => {
    const d = duty('d1');
    const input = makeInput({
      soldiers: soldiers(3),
      duties: [d],
      existing: [existing('x1', 's01', d, '2026-01-05'), existing('x2', 's01', d, '2026-01-06'), existing('x3', 's02', d, '2026-01-07')],
      slotKeys: ['d1|2026-01-08', 'd1|2026-01-09'],
    });
    const result = runEngine(input);
    expect(result.assignments.map((a) => a.date)).toEqual(['2026-01-08', '2026-01-09']);
    expect(result.assignments.some((a) => a.soldierId === 's01')).toBe(false); // already has two
    expect(result.coverage).toEqual({ required: 2, filled: 2 });
    expect(validateSchedule(input, result)).toEqual([]);
  });
});

describe('replacement ranking details', () => {
  it('lists every broken rule and flags soldiers already in the slot', () => {
    const d = duty('d1', { requiredPersonnel: 2 });
    const input = makeInput({
      soldiers: [soldier('s01'), soldier('s02', { restrictions: { noNight: false, noWeekend: false, maxPerWeek: null, blockedWeekdays: [4] } })],
      duties: [d],
      existing: [existing('x', 's01', d, '2026-01-08')],
      availability: [{ soldierId: 's02', startDate: '2026-01-08', endDate: '2026-01-08', type: 'medical' }],
      options: { generate: false },
    });
    const ranked = rankReplacements(input, { dutyId: 'd1', date: '2026-01-08' });
    const s01 = ranked.find((r) => r.soldierId === 's01')!;
    const s02 = ranked.find((r) => r.soldierId === 's02')!;
    expect(s01).toMatchObject({ alreadyAssigned: true, feasible: false, reason: 'Είναι ήδη σε αυτή την υπηρεσία' });
    expect(s02.violations).toEqual(['unavailable', 'blockedWeekday']);
    expect(ranked.map((r) => r.soldierId)).toEqual(['s02', 's01']);
  });
});
