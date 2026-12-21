import { describe, expect, it } from 'vitest';
import { runEngine } from '../index';
import { EngineCancelledError, EngineInputError } from '../types';
import { countBy, duty, existing, makeInput, perSoldier, soldier, soldiers, spread } from './helpers';
import { validateSchedule } from './validator';

function run(input: ReturnType<typeof makeInput>) {
  const result = runEngine(input);
  expect(validateSchedule(input, result)).toEqual([]);
  return result;
}

describe('engine: basics', () => {
  it('fills a simple daily duty and shares it equally', () => {
    const input = makeInput({ startDate: '2026-01-05', endDate: '2026-01-13', soldiers: soldiers(3) });
    const r = run(input);
    expect(r.assignments).toHaveLength(9);
    expect(r.unfilled).toEqual([]);
    expect(r.coverage).toEqual({ required: 9, filled: 9 });
    expect(perSoldier(r, input)).toEqual([3, 3, 3]);
    expect(r.fairnessScore).toBe(100);
  });

  it('is deterministic: same input gives the same schedule', () => {
    const input = makeInput({ soldiers: soldiers(7), duties: [duty('a', { requiredPersonnel: 2 }), duty('b', { startTime: '20:00', endTime: '04:00', isNight: true, difficulty: 5 })] });
    const a = runEngine(input);
    const b = runEngine(structuredClone(input));
    expect(b.assignments).toEqual(a.assignments);
    expect(b.soldierReports).toEqual(a.soldierReports);
  });

  it('produces valid schedules for other seeds too', () => {
    for (const seed of [2, 3, 99]) run(makeInput({ soldiers: soldiers(5), duties: [duty('a', { requiredPersonnel: 2 })], options: { seed } }));
  });

  it('never moves existing assignments and never assigns twice into a full slot', () => {
    const d = duty('d1');
    const input = makeInput({ soldiers: soldiers(3), duties: [d], existing: [existing('e1', 's02', d, '2026-01-07', true)] });
    const r = run(input);
    expect(r.assignments.find((a) => a.date === '2026-01-07')).toBeUndefined();
    expect(r.assignments).toHaveLength(6);
    expect(r.soldierReports.find((x) => x.soldierId === 's02')?.fixed).toBe(1);
  });

  it('local search never makes the cost worse', () => {
    const input = makeInput({ startDate: '2026-01-01', endDate: '2026-01-31', soldiers: soldiers(9), duties: [duty('a', { difficulty: 5 }), duty('b', { difficulty: 1, startTime: '16:00', endTime: '23:00' })] });
    const r = run(input);
    expect(r.stats.finalCost).toBeLessThanOrEqual(r.stats.initialCost);
  });
});

describe('engine: fairness bounds', () => {
  const input = makeInput({
    startDate: '2026-03-01',
    endDate: '2026-03-30',
    soldiers: soldiers(10),
    duties: [
      duty('night', { startTime: '22:00', endTime: '06:00', isNight: true, difficulty: 5 }),
      duty('day', { startTime: '08:00', endTime: '16:00', difficulty: 1 }),
      duty('gate', { startTime: '12:00', endTime: '20:00', difficulty: 3, requiredPersonnel: 2 }),
    ],
  });
  const r = run(input);
  const isWeekend = (date: string) => [0, 6].includes(new Date(`${date}T00:00:00Z`).getUTCDay());

  it('total spread ≤ 1 among equally available soldiers', () => {
    expect(spread(perSoldier(r, input))).toBeLessThanOrEqual(1);
  });
  it('difficult and night duties spread ≤ 1', () => {
    expect(spread(perSoldier(r, input, (d) => d === 'night'))).toBeLessThanOrEqual(1);
  });
  it('easy duties spread ≤ 1', () => {
    expect(spread(perSoldier(r, input, (d) => d === 'day'))).toBeLessThanOrEqual(1);
  });
  it('weekend duties spread ≤ 1', () => {
    expect(spread(perSoldier(r, input, (_d, date) => isWeekend(date)))).toBeLessThanOrEqual(1);
  });
  it('scores are high when the schedule is balanced', () => {
    expect(r.fairnessScore).toBeGreaterThanOrEqual(90);
  });
});

describe('engine: availability and history', () => {
  it('soldiers on leave get no duties during leave and a proportional share overall', () => {
    const input = makeInput({
      startDate: '2026-02-02',
      endDate: '2026-03-01',
      soldiers: soldiers(4),
      availability: [{ soldierId: 's01', startDate: '2026-02-02', endDate: '2026-02-15', type: 'leave' }],
    });
    const r = run(input);
    const totals = perSoldier(r, input);
    // 28 duties; s01 available 14/28 days → fair share 4, others 8.
    expect(totals[0]).toBeGreaterThanOrEqual(3);
    expect(totals[0]).toBeLessThanOrEqual(5);
    for (const t of totals.slice(1)) expect(t).toBeGreaterThanOrEqual(7);
    const report = r.soldierReports.find((x) => x.soldierId === 's01')!;
    expect(report.availableDays).toBe(14);
    expect(report.explanations.join(' ')).toMatch(/Μη διαθέσιμος 14 από 28/);
  });

  it('historical load reduces the next period share', () => {
    const d = duty('d1');
    const history = Array.from({ length: 6 }, (_, i) => existing(`h${i}`, 's01', d, `2025-12-${String(20 + i * 2).padStart(2, '0')}`));
    const input = makeInput({ startDate: '2026-01-05', endDate: '2026-01-16', soldiers: soldiers(3), duties: [d], existing: history });
    const r = run(input);
    const totals = perSoldier(r, input);
    expect(totals[0]).toBeLessThan(totals[1]);
    expect(totals[0]).toBeLessThan(totals[2]);
    expect(r.soldierReports[0].historyCount).toBe(6);
    expect(r.soldierReports[0].explanations.join(' ')).toMatch(/Υψηλό ιστορικό φορτίο/);

    const ignored = run({ ...input, options: { ...input.options, lookbackDays: 0 } });
    expect(spread(perSoldier(ignored, input))).toBeLessThanOrEqual(1);
  });

  it('everyone on leave: all slots unfilled with a Greek explanation', () => {
    const input = makeInput({ soldiers: soldiers(2), availability: soldiers(2).map((s) => ({ soldierId: s.id, startDate: '2026-01-01', endDate: '2026-01-31', type: 'leave' as const })) });
    const r = run(input);
    expect(r.assignments).toEqual([]);
    expect(r.unfilled).toHaveLength(7);
    expect(r.unfilled[0].message).toBe('Υπηρεσία d1 05/01: απαιτούνται 1, καλύφθηκαν 0 — σε άδεια/απουσία: 2.');
  });

  it('temporary restriction blocks only night and difficult duties', () => {
    const input = makeInput({
      soldiers: [soldier('a')],
      duties: [duty('easy', { difficulty: 2 }), duty('hard', { difficulty: 4, startTime: '17:00', endTime: '20:00' })],
      availability: [{ soldierId: 'a', startDate: '2026-01-05', endDate: '2026-01-11', type: 'restricted' }],
    });
    const r = run(input);
    expect(new Set(r.assignments.map((a) => a.dutyId))).toEqual(new Set(['easy']));
    expect(r.unfilled.every((u) => u.dutyId === 'hard' && u.reasons[0].code === 'restricted')).toBe(true);
  });
});

describe('engine: hard constraints', () => {
  it('respects rest after overnight duties (crossing midnight)', () => {
    const d = duty('n', { startTime: '20:00', endTime: '08:00', isNight: true, minRestAfterHours: 24 });
    const input = makeInput({ soldiers: [soldier('a')], duties: [d] });
    const r = run(input);
    expect(r.assignments.map((a) => a.date)).toEqual(['2026-01-05', '2026-01-07', '2026-01-09', '2026-01-11']);
    expect(r.assignments[0].end).toBe('2026-01-06T08:00');
    expect(r.unfilled.map((u) => u.reasons[0].code)).toEqual(['rest', 'rest', 'rest']);
  });

  it('respects rest against assignments just before the period', () => {
    const d = duty('d', { startTime: '08:00', endTime: '08:00', minRestAfterHours: 24 });
    const input = makeInput({ soldiers: [soldier('a'), soldier('b')], duties: [d], existing: [existing('prev', 'a', d, '2026-01-04')] });
    const r = run(input);
    expect(r.assignments[0]).toMatchObject({ date: '2026-01-05', soldierId: 'b' });
  });

  it('never double-books overlapping duties', () => {
    const input = makeInput({ soldiers: [soldier('a')], duties: [duty('x'), duty('y', { startTime: '12:00', endTime: '18:00' })] });
    const r = run(input);
    expect(r.assignments).toHaveLength(7);
    expect(r.unfilled).toHaveLength(7);
    expect(r.unfilled[0].reasons[0].code).toBe('overlap');
  });

  it('reports when more people are required than exist', () => {
    const input = makeInput({ soldiers: soldiers(2), duties: [duty('big', { requiredPersonnel: 3 })], startDate: '2026-01-05', endDate: '2026-01-05' });
    const r = run(input);
    expect(r.assignments).toHaveLength(2);
    expect(r.unfilled[0].message).toBe('Υπηρεσία big 05/01: απαιτούνται 3, καλύφθηκαν 2 — ήδη σε αυτή την υπηρεσία: 2.');
  });

  it('only qualified soldiers take duties that need a qualification', () => {
    const input = makeInput({ soldiers: [soldier('a', { qualificationIds: ['driver'] }), soldier('b'), soldier('c')], duties: [duty('drive', { requiredQualificationIds: ['driver'] })] });
    const r = run(input);
    expect(new Set(r.assignments.map((a) => a.soldierId))).toEqual(new Set(['a']));
  });

  it('honours eligibility and exclusion lists on both sides', () => {
    const input = makeInput({
      soldiers: [soldier('a', { eligibleDutyIds: ['x'] }), soldier('b', { excludedDutyIds: ['x'] }), soldier('c')],
      duties: [duty('x', { excludedSoldierIds: ['c'] }), duty('y', { startTime: '18:00', endTime: '22:00', eligibleSoldierIds: ['b'] })],
    });
    const r = run(input);
    expect(new Set(r.assignments.filter((a) => a.dutyId === 'x').map((a) => a.soldierId))).toEqual(new Set(['a']));
    expect(new Set(r.assignments.filter((a) => a.dutyId === 'y').map((a) => a.soldierId))).toEqual(new Set(['b']));
  });

  it('honours personal restrictions', () => {
    const input = makeInput({
      startDate: '2026-01-05',
      endDate: '2026-01-18',
      soldiers: [
        soldier('nonight', { restrictions: { noNight: true, noWeekend: false, maxPerWeek: null, blockedWeekdays: [] } }),
        soldier('noweekend', { restrictions: { noNight: false, noWeekend: true, maxPerWeek: null, blockedWeekdays: [] } }),
        soldier('nomonday', { restrictions: { noNight: false, noWeekend: false, maxPerWeek: 2, blockedWeekdays: [1] } }),
        soldier('free'),
      ],
      duties: [duty('n', { startTime: '22:00', endTime: '06:00', isNight: true }), duty('d', { startTime: '08:00', endTime: '14:00' })],
    });
    run(input); // the validator checks every restriction
  });

  it('mandatory rotation keeps the same category apart', () => {
    const input = makeInput({ startDate: '2026-01-05', endDate: '2026-01-25', soldiers: soldiers(4), duties: [duty('g', { rotation: { avoidRepeatDays: 2, mandatory: true } })] });
    const r = run(input);
    expect(r.unfilled).toEqual([]);
  });

  it('inactive soldiers never get new duties', () => {
    const input = makeInput({ soldiers: [soldier('a', { active: false }), soldier('b')] });
    const r = run(input);
    expect(new Set(r.assignments.map((a) => a.soldierId))).toEqual(new Set(['b']));
  });

  it('weekday-only and one-off duties appear only on their days', () => {
    const input = makeInput({ duties: [duty('wk', { recurrence: { kind: 'weekdays', days: [1, 3] } }), duty('once', { startTime: '18:00', endTime: '19:00', recurrence: { kind: 'once', date: '2026-01-09' } })] });
    const r = run(input);
    expect(countBy(r, (a) => a.dutyId)).toEqual(new Map([['wk', 2], ['once', 1]]));
  });
});

describe('engine: exits (Εξοδούχοι / Αδειούχοι)', () => {
  it('an Εξοδούχος gets no duty on the exit day when the rule is on', () => {
    const input = makeInput({ soldiers: soldiers(2), exits: [{ soldierId: 's01', date: '2026-01-07', status: 'exit' }] });
    const r = run(input);
    expect(r.assignments.find((a) => a.date === '2026-01-07')?.soldierId).toBe('s02');
  });

  it('the rule can be switched off', () => {
    const input = makeInput({ soldiers: [soldier('a')], exits: [{ soldierId: 'a', date: '2026-01-07', status: 'exit' }], options: { exitBlocksDuty: false } });
    expect(run(input).assignments).toHaveLength(7);
  });

  it('an Αδειούχος never gets a duty that day, even with the exit rule off', () => {
    for (const exitBlocksDuty of [true, false]) {
      const input = makeInput({ soldiers: [soldier('a'), soldier('b')], exits: [{ soldierId: 'a', date: '2026-01-07', status: 'stay' }], options: { exitBlocksDuty } });
      const r = run(input);
      expect(r.assignments.filter((x) => x.soldierId === 'a').map((x) => x.date)).not.toContain('2026-01-07');
      expect(r.assignments).toHaveLength(7);
    }
  });

  it('an Αδειούχος alone leaves the slot unfilled with the reason', () => {
    const input = makeInput({ startDate: '2026-01-07', endDate: '2026-01-07', soldiers: [soldier('a')], exits: [{ soldierId: 'a', date: '2026-01-07', status: 'stay' }] });
    const r = run(input);
    expect(r.assignments).toHaveLength(0);
    expect(r.unfilled[0].reasons[0].code).toBe('stay');
    expect(r.unfilled[0].message).toContain('αδειούχοι: 1');
  });
});

describe('engine: locks and conflicts', () => {
  it('keeps a locked assignment that breaks a rule and warns about it', () => {
    const d = duty('d1');
    const input = makeInput({
      soldiers: soldiers(2),
      duties: [d],
      existing: [existing('lock', 's01', d, '2026-01-06', true)],
      availability: [{ soldierId: 's01', startDate: '2026-01-06', endDate: '2026-01-06', type: 'medical' }],
    });
    const r = run(input);
    expect(r.warnings).toContain('Κλειδωμένη ανάθεση Στρατιώτης s01 – Υπηρεσία d1 06/01: Σε άδεια ή απουσία.');
    expect(r.assignments.find((a) => a.date === '2026-01-06')).toBeUndefined();
  });

  it('warns when a slot already has more people than required', () => {
    const d = duty('d1');
    const input = makeInput({ soldiers: soldiers(3), duties: [d], existing: [existing('e1', 's01', d, '2026-01-06'), existing('e2', 's02', d, '2026-01-06')] });
    expect(run(input).warnings).toContain('Υπηρεσία d1 06/01: υπάρχουν 2 αναθέσεις ενώ απαιτούνται 1.');
  });

  it('tolerates assignments of deleted/unknown duties and soldiers', () => {
    const d = duty('d1');
    const input = makeInput({
      soldiers: soldiers(2),
      duties: [d, duty('gone', { deletedAt: '2026-01-01T00:00:00Z' })],
      dutyIds: ['d1', 'gone', 'missing'],
      existing: [
        { id: 'x1', soldierId: 's01', dutyId: 'unknown', date: '2026-01-05', start: '2026-01-05T10:00', end: '2026-01-05T11:00', locked: false },
        { id: 'x2', soldierId: 'deleted-soldier', dutyId: 'd1', date: '2026-01-06', start: '2026-01-06T08:00', end: '2026-01-06T16:00', locked: false },
      ],
    });
    const r = run(input);
    expect(r.assignments.every((a) => a.dutyId === 'd1')).toBe(true);
    expect(r.assignments.find((a) => a.date === '2026-01-06')).toBeUndefined();
    expect(r.coverage).toEqual({ required: 7, filled: 7 });
  });
});

describe('engine: edge cases', () => {
  it('no soldiers selected: every slot unfilled with a clear reason', () => {
    const r = run(makeInput({ soldiers: [] }));
    expect(r.fairnessScore).toBeNull();
    expect(r.unfilled[0].message).toMatch(/δεν επιλέχθηκαν στρατιώτες/);
  });

  it('no duties: empty result', () => {
    const r = run(makeInput({ duties: [] }));
    expect(r.assignments).toEqual([]);
    expect(r.coverage).toEqual({ required: 0, filled: 0 });
  });

  it('handles month ends, leap days and DST changes', () => {
    const night = duty('n', { startTime: '22:00', endTime: '06:00', isNight: true });
    const leap = run(makeInput({ startDate: '2028-02-27', endDate: '2028-03-01', soldiers: soldiers(2), duties: [night] }));
    expect(leap.assignments.map((a) => a.date)).toEqual(['2028-02-27', '2028-02-28', '2028-02-29', '2028-03-01']);
    expect(leap.assignments[3].end).toBe('2028-03-02T06:00');
    const dst = run(makeInput({ startDate: '2026-03-28', endDate: '2026-03-30', soldiers: soldiers(2), duties: [night] }));
    expect(dst.soldierReports.reduce((h, s) => h + s.hours, 0)).toBe(24);
  });

  it('evaluate-only mode adds nothing but reports load', () => {
    const d = duty('d1');
    const input = makeInput({ soldiers: soldiers(2), duties: [d], existing: [existing('e1', 's01', d, '2026-01-05'), existing('e2', 's01', d, '2026-01-06')], options: { generate: false } });
    const r = run(input);
    expect(r.assignments).toEqual([]);
    expect(r.soldierReports.map((x) => x.total)).toEqual([2, 0]);
    expect(r.unfilled).toHaveLength(5);
  });

  it('rejects an invalid period', () => {
    expect(() => runEngine(makeInput({ startDate: '2026-02-01', endDate: '2026-01-01' }))).toThrow(EngineInputError);
    expect(() => runEngine(makeInput({ startDate: '2026-01-01', endDate: '2027-06-01' }))).toThrow(/366/);
  });

  it('can be cancelled', () => {
    const input = makeInput({ startDate: '2026-01-01', endDate: '2026-03-31', soldiers: soldiers(10) });
    expect(() => runEngine(input, { shouldCancel: () => true })).toThrow(EngineCancelledError);
  });

  it('stops at the time limit and still returns a valid schedule', () => {
    let t = 0;
    const input = makeInput({ startDate: '2026-01-01', endDate: '2026-01-31', soldiers: soldiers(12), duties: [duty('a', { requiredPersonnel: 2 }), duty('b', { startTime: '18:00', endTime: '23:00' })], options: { timeLimitMs: 10 } });
    const r = runEngine(input, { now: () => (t += 1000) });
    expect(validateSchedule(input, r)).toEqual([]);
    expect(r.stats.timedOut).toBe(true);
    expect(r.warnings.join(' ')).toMatch(/χρονικό όριο/);
    expect(r.unfilled).toEqual([]);
  });

  it('reports progress phases', () => {
    const phases = new Set<string>();
    runEngine(makeInput(), { onProgress: (p) => phases.add(p.phase) });
    expect([...phases]).toEqual(['prepare', 'greedy', 'improve', 'finalize']);
  });
});
