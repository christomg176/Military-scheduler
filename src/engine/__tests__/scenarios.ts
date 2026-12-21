import { mulberry32 } from '../rng';
import type { EngineAvailability, EngineDuty, EngineExit, EngineInput, EngineSoldier, ExistingAssignment } from '../types';
import { duty, makeInput, soldier } from './helpers';

const TIMES: [string, string][] = [
  ['08:00', '08:00'],
  ['06:00', '14:00'],
  ['14:00', '22:00'],
  ['22:00', '06:00'],
  ['20:00', '02:00'],
  ['08:00', '12:00'],
  ['12:00', '20:00'],
];

/** A seeded, messy but realistic scenario: every rule type appears somewhere. */
export function randomScenario(seed: number, nSoldiers: number, nDuties: number, days: number): EngineInput {
  const rand = mulberry32(seed);
  const pick = <T,>(xs: T[]) => xs[Math.floor(rand() * xs.length)];
  const startDate = '2026-05-01';
  const end = new Date(Date.parse(`${startDate}T00:00:00Z`) + (days - 1) * 86400000).toISOString().slice(0, 10);

  const duties: EngineDuty[] = Array.from({ length: nDuties }, (_, i) => {
    const [startTime, endTime] = pick(TIMES);
    const night = startTime >= '20:00' || endTime <= '06:00';
    return duty(`d${i}`, {
      category: `c${i % Math.max(1, Math.floor(nDuties / 2))}`,
      startTime,
      endTime,
      isNight: night,
      difficulty: 1 + Math.floor(rand() * 5),
      requiredPersonnel: 1 + Math.floor(rand() * 2),
      minRestAfterHours: pick([0, 0, 8, 12]),
      minRestBeforeHours: pick([0, 0, 0, 6]),
      requiredQualificationIds: rand() < 0.15 ? ['q1'] : [],
      rotation: { avoidRepeatDays: pick([0, 1, 2]), mandatory: rand() < 0.3 },
      recurrence: rand() < 0.2 ? { kind: 'weekdays', days: [1, 2, 3, 4, 5] } : { kind: 'daily' },
    });
  });

  const soldiers: EngineSoldier[] = Array.from({ length: nSoldiers }, (_, i) =>
    soldier(`s${String(i).padStart(3, '0')}`, {
      active: rand() > 0.03,
      qualificationIds: rand() < 0.4 ? ['q1'] : [],
      excludedDutyIds: rand() < 0.1 ? [pick(duties).id] : [],
      restrictions: {
        noNight: rand() < 0.08,
        noWeekend: rand() < 0.08,
        maxPerWeek: rand() < 0.1 ? 3 : null,
        blockedWeekdays: rand() < 0.08 ? [Math.floor(rand() * 7)] : [],
      },
    }),
  );

  const availability: EngineAvailability[] = [];
  const exits: EngineExit[] = [];
  for (const s of soldiers) {
    if (rand() < 0.2) {
      const from = Math.floor(rand() * days);
      const len = 1 + Math.floor(rand() * 7);
      const iso = (d: number) => new Date(Date.parse(`${startDate}T00:00:00Z`) + d * 86400000).toISOString().slice(0, 10);
      availability.push({ soldierId: s.id, startDate: iso(from), endDate: iso(from + len), type: pick(['leave', 'medical', 'absence', 'restricted'] as const) });
    }
    if (rand() < 0.2) exits.push({ soldierId: s.id, date: startDate.slice(0, 8) + String(1 + Math.floor(rand() * Math.min(days, 28))).padStart(2, '0'), status: pick(['exit', 'stay'] as const) });
  }

  const existing: ExistingAssignment[] = [];
  const d0 = duties[0];
  existing.push({ id: 'prev', soldierId: soldiers[0].id, dutyId: d0.id, date: '2026-04-30', start: `2026-04-30T${d0.startTime}`, end: `2026-05-01T${d0.endTime}`, locked: false });

  return makeInput({ startDate, endDate: end, soldiers, duties, availability, exits, existing, options: { seed } });
}
