import { buildDefaultFairness } from '../db/seed';
import { mulberry32 } from '../engine/rng';
import { nowIso } from '../lib/ids';
import type { Availability, Duty, ExitRecord, FairnessSetting, Soldier } from '../validation/schemas';
import { makeDuty, makeSoldier } from './factories';

/*
 * A deterministic, realistic-size dataset for scale tests (Vitest) and the
 * browser performance test (Playwright restores it as a backup file).
 * All names are fictitious; duties are generic.
 */

const FIRST = ['Γιώργος', 'Νίκος', 'Κώστας', 'Δημήτρης', 'Γιάννης', 'Παναγιώτης', 'Βασίλης', 'Χρήστος', 'Θανάσης', 'Μιχάλης', 'Σπύρος', 'Αντώνης', 'Στέλιος', 'Λευτέρης', 'Άρης'];
const LAST = ['Δοκιμάκης', 'Παραδειγματίδης', 'Υποθετικός', 'Πλασματικός', 'Δοκιμαστής', 'Τυχαίος', 'Ανώνυμος', 'Δείγματος', 'Μοντέλος', 'Πειραματίδης'];
const DEPARTMENTS = ['Α Διμοιρία', 'Β Διμοιρία', 'Γ Διμοιρία', 'Δ Διμοιρία'];
const CATEGORIES = ['Φρουρά', 'Περίπολο', 'Μαγειρεία', 'Καθαριότητα', 'Θαλαμοφύλακας', 'Γραφείο'];
const COLORS = ['#2563eb', '#16a34a', '#dc2626', '#9333ea', '#ea580c', '#0891b2', '#ca8a04', '#db2777'];
const SHIFTS: [string, string][] = [
  ['06:00', '14:00'],
  ['14:00', '22:00'],
  ['22:00', '06:00'],
  ['08:00', '16:00'],
  ['08:00', '08:00'],
  ['18:00', '00:00'],
];

export interface LargeDataset {
  soldiers: Soldier[];
  duties: Duty[];
  availability: Availability[];
  exitRecords: ExitRecord[];
  fairnessSettings: FairnessSetting[];
}

export function largeDataset({ soldiers = 150, duties = 20, from = '2027-01-01', days = 31, seed = 2027 } = {}): LargeDataset {
  const rand = mulberry32(seed);
  const pick = <T,>(xs: T[]) => xs[Math.floor(rand() * xs.length)];
  const day = (offset: number) => new Date(Date.parse(`${from}T00:00:00Z`) + offset * 86400000).toISOString().slice(0, 10);
  const now = nowIso();

  const dutyRows = Array.from({ length: duties }, (_, i) => {
    const [startTime, endTime] = SHIFTS[i % SHIFTS.length];
    return makeDuty({
      name: `${CATEGORIES[i % CATEGORIES.length]} ${Math.floor(i / CATEGORIES.length) + 1}`,
      category: CATEGORIES[i % CATEGORIES.length],
      color: COLORS[i % COLORS.length],
      startTime,
      endTime,
      isNight: startTime >= '20:00' || (endTime <= '06:00' && endTime !== '00:00'),
      difficulty: 1 + (i % 5),
      requiredPersonnel: i % 3 === 0 ? 2 : 1,
      minRestAfterHours: startTime === endTime ? 12 : 0,
      recurrence: i % 7 === 6 ? { kind: 'weekdays', days: [1, 2, 3, 4, 5] } : { kind: 'daily' },
    });
  });

  const soldierRows = Array.from({ length: soldiers }, (_, i) =>
    makeSoldier({
      fullName: `${LAST[i % LAST.length]} ${FIRST[Math.floor(i / LAST.length) % FIRST.length]} ${String(i + 1).padStart(3, '0')}`,
      militaryId: `ΔΟΚ-${String(i + 1).padStart(4, '0')}`,
      department: DEPARTMENTS[i % DEPARTMENTS.length],
      restrictions: { noNight: rand() < 0.05, noWeekend: rand() < 0.05, maxPerWeek: null, blockedWeekdays: [] },
      excludedDutyIds: rand() < 0.1 ? [pick(dutyRows).id] : [],
    }),
  );

  const availability: Availability[] = [];
  const exitRecords: ExitRecord[] = [];
  for (const s of soldierRows) {
    if (rand() < 0.1) {
      const start = Math.floor(rand() * days);
      availability.push({ id: `av-${s.id}`, soldierId: s.id, startDate: day(start), endDate: day(Math.min(days - 1, start + 2 + Math.floor(rand() * 5))), type: pick(['leave', 'medical', 'absence'] as const), reason: '', createdAt: now, updatedAt: now, deletedAt: null });
    }
    if (rand() < 0.15) {
      exitRecords.push({ id: `ex-${s.id}`, soldierId: s.id, date: day(Math.floor(rand() * days)), status: rand() < 0.7 ? 'exit' : 'stay', notes: '', createdAt: now, updatedAt: now, deletedAt: null });
    }
  }

  return { soldiers: soldierRows, duties: dutyRows, availability, exitRecords, fairnessSettings: buildDefaultFairness() };
}
