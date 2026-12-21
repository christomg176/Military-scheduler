import { describe, expect, it } from 'vitest';
import { makeAssignment, makeDuty, makeSoldier } from '../../test/factories';
import { computeSoldierStats } from '../soldierStats';

describe('computeSoldierStats', () => {
  it('counts totals, night, weekend, difficult, easy and categories', () => {
    const s = makeSoldier();
    const gate = makeDuty({ name: 'Πύλη Βράδυ', category: 'Πύλη', isNight: true, difficulty: 5 });
    const clean = makeDuty({ name: 'Καθαριότητα', difficulty: 1 });
    const forcedWeekend = makeDuty({ name: 'Ειδική', isWeekend: true });
    const duties = new Map([gate, clean, forcedWeekend].map((d) => [d.id, d]));
    const st = computeSoldierStats(
      [
        makeAssignment(s, gate, '2026-01-05'), // Mon
        makeAssignment(s, gate, '2026-01-10'), // Sat
        makeAssignment(s, clean, '2026-01-06'),
        makeAssignment(s, forcedWeekend, '2026-01-07'),
      ],
      duties,
    );
    expect(st).toMatchObject({ total: 4, night: 2, weekend: 2, difficult: 2, easy: 1, lastDate: '2026-01-10' });
    expect(st.byCategory[0]).toEqual({ category: 'Πύλη', count: 2 });
  });

  it('still counts assignments of duties that no longer exist', () => {
    const s = makeSoldier();
    const ghost = makeDuty({ name: 'Παλιά' });
    const st = computeSoldierStats([makeAssignment(s, ghost, '2026-01-05')], new Map());
    expect(st.total).toBe(1);
    expect(st.byCategory[0].category).toBe('Παλιά');
  });
});
