import { describe, expect, it } from 'vitest';
import { makeDuty } from '../../test/factories';
import { dutyDurationMinutes, expandSlots, overlapsNight } from '../slots';

describe('expandSlots', () => {
  it('creates one slot per day for a daily duty, over an inclusive range', () => {
    const duty = makeDuty();
    const slots = expandSlots([duty], '2026-01-05', '2026-01-11');
    expect(slots).toHaveLength(7);
    expect(slots[0]).toMatchObject({ date: '2026-01-05', start: '2026-01-05T08:00', end: '2026-01-05T16:00', required: 1 });
  });

  it('respects weekday recurrence (0 = Sunday)', () => {
    const duty = makeDuty({ recurrence: { kind: 'weekdays', days: [1, 3] } }); // Mon, Wed
    const slots = expandSlots([duty], '2026-01-05', '2026-01-11'); // Mon..Sun
    expect(slots.map((s) => s.date)).toEqual(['2026-01-05', '2026-01-07']);
  });

  it('places a one-off duty only on its date', () => {
    const duty = makeDuty({ recurrence: { kind: 'once', date: '2026-01-08' } });
    expect(expandSlots([duty], '2026-01-01', '2026-01-31').map((s) => s.date)).toEqual(['2026-01-08']);
  });

  it('handles duties crossing midnight and 24h duties', () => {
    const night = makeDuty({ startTime: '22:00', endTime: '06:00' });
    const full = makeDuty({ startTime: '08:00', endTime: '08:00' });
    const [n] = expandSlots([night], '2026-01-31', '2026-01-31');
    const [f] = expandSlots([full], '2026-01-31', '2026-01-31');
    expect(n.end).toBe('2026-02-01T06:00');
    expect(n.endMin - n.startMin).toBe(8 * 60);
    expect(f.end).toBe('2026-02-01T08:00');
    expect(f.endMin - f.startMin).toBe(24 * 60);
  });

  it('flags weekend slots from the date, or from the duty flag', () => {
    const duty = makeDuty();
    const forced = makeDuty({ isWeekend: true });
    const slots = expandSlots([duty, forced], '2026-01-09', '2026-01-10'); // Fri, Sat
    const byKey = (d: string, id: string) => slots.find((s) => s.date === d && s.dutyId === id)!;
    expect(byKey('2026-01-09', duty.id).isWeekend).toBe(false);
    expect(byKey('2026-01-10', duty.id).isWeekend).toBe(true);
    expect(byKey('2026-01-09', forced.id).isWeekend).toBe(true);
  });

  it('skips inactive and deleted duties, and treats custom duties like defaults', () => {
    const inactive = makeDuty({ isActive: false });
    const deleted = makeDuty({ deletedAt: '2026-01-01T00:00:00Z' });
    const custom = makeDuty({ name: 'Έκτακτη Υπηρεσία', isDefault: false });
    const def = makeDuty({ name: 'Πύλη', isDefault: true });
    const slots = expandSlots([inactive, deleted, custom, def], '2026-01-05', '2026-01-05');
    expect(slots.map((s) => s.dutyName).sort()).toEqual(['Έκτακτη Υπηρεσία', 'Πύλη']);
  });

  it('uses the category for grouping, falling back to the name', () => {
    const a = makeDuty({ name: 'Πύλη Πρωί', category: 'Πύλη' });
    const b = makeDuty({ name: 'Ειδική', category: '' });
    const slots = expandSlots([a, b], '2026-01-05', '2026-01-05');
    expect(slots.find((s) => s.dutyId === a.id)!.category).toBe('Πύλη');
    expect(slots.find((s) => s.dutyId === b.id)!.category).toBe('Ειδική');
  });

  it('is unaffected by DST changes (last Sunday of March)', () => {
    const duty = makeDuty({ startTime: '00:00', endTime: '06:00' });
    const [s] = expandSlots([duty], '2026-03-29', '2026-03-29');
    expect(s.endMin - s.startMin).toBe(360);
  });
});

describe('duration and night helpers', () => {
  it('computes durations, including unusual ones', () => {
    expect(dutyDurationMinutes('08:00', '16:00')).toBe(480);
    expect(dutyDurationMinutes('23:30', '00:15')).toBe(45);
    expect(dutyDurationMinutes('07:00', '07:00')).toBe(1440);
  });

  it('suggests night for duties touching 22:00–06:00', () => {
    expect(overlapsNight('22:00', '06:00')).toBe(true);
    expect(overlapsNight('20:00', '02:00')).toBe(true);
    expect(overlapsNight('04:00', '07:00')).toBe(true);
    expect(overlapsNight('08:00', '16:00')).toBe(false);
    expect(overlapsNight('06:00', '22:00')).toBe(false);
    expect(overlapsNight('08:00', '08:00')).toBe(true);
  });
});
