import type { Transaction } from 'dexie';
import { newId, nowIso } from '../lib/ids';
import type { Duty, FairnessCriterion, FairnessSetting } from '../validation/schemas';

type DutySeed = Pick<
  Duty,
  | 'name'
  | 'description'
  | 'category'
  | 'color'
  | 'requiredPersonnel'
  | 'startTime'
  | 'endTime'
  | 'difficulty'
  | 'importance'
  | 'isNight'
  | 'minRestAfterHours'
>;

/**
 * Starter library: generic examples only, no real unit data. All start
 * inactive: the user activates the ones their unit uses.
 */
export const DEFAULT_DUTY_SEEDS: DutySeed[] = [
  { name: 'ΑΥΔΜ', description: 'Αξιωματικός / Υπαξιωματικός Υπηρεσίας Διμοιρίας', category: 'ΑΥΔΜ', color: '#7c3aed', requiredPersonnel: 1, startTime: '08:00', endTime: '08:00', difficulty: 4, importance: 5, isNight: true, minRestAfterHours: 24 },
  { name: 'Πύλη', description: 'Φύλαξη κεντρικής πύλης', category: 'Πύλη', color: '#dc2626', requiredPersonnel: 2, startTime: '08:00', endTime: '08:00', difficulty: 4, importance: 5, isNight: true, minRestAfterHours: 24 },
  { name: 'Περίπολο', description: 'Περιπολία χώρου', category: 'Περίπολο', color: '#ea580c', requiredPersonnel: 2, startTime: '20:00', endTime: '02:00', difficulty: 4, importance: 4, isNight: true, minRestAfterHours: 12 },
  { name: 'Θαλαμοφύλακας', description: 'Επιτήρηση θαλάμου', category: 'Θαλαμοφύλακας', color: '#2563eb', requiredPersonnel: 1, startTime: '22:00', endTime: '06:00', difficulty: 3, importance: 3, isNight: true, minRestAfterHours: 8 },
  { name: 'Μαγειρεία', description: 'Βοηθητική εργασία μαγειρείων', category: 'Μαγειρεία', color: '#ca8a04', requiredPersonnel: 2, startTime: '06:00', endTime: '15:00', difficulty: 3, importance: 3, isNight: false, minRestAfterHours: 0 },
  { name: 'Καθαριότητα', description: 'Καθαριότητα κοινόχρηστων χώρων', category: 'Καθαριότητα', color: '#0d9488', requiredPersonnel: 3, startTime: '08:00', endTime: '12:00', difficulty: 2, importance: 2, isNight: false, minRestAfterHours: 0 },
  { name: 'Επόπτης', description: 'Εποπτεία εργασιών', category: 'Επόπτης', color: '#4f46e5', requiredPersonnel: 1, startTime: '08:00', endTime: '20:00', difficulty: 2, importance: 4, isNight: false, minRestAfterHours: 0 },
  { name: 'Θυρωρός', description: 'Θυρωρείο κτιρίου', category: 'Θυρωρός', color: '#64748b', requiredPersonnel: 1, startTime: '08:00', endTime: '16:00', difficulty: 1, importance: 2, isNight: false, minRestAfterHours: 0 },
];

export function buildDefaultDuty(seed: DutySeed, now = nowIso()): Duty {
  return {
    id: newId(),
    ...seed,
    isDefault: true,
    isActive: false,
    isWeekend: false,
    minRestBeforeHours: 0,
    eligibleSoldierIds: [],
    excludedSoldierIds: [],
    requiredQualificationIds: [],
    rotation: { avoidRepeatDays: 2, mandatory: false },
    recurrence: { kind: 'daily' },
    parentId: null,
    isTemplate: false,
    notes: '',
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  };
}

/** Default fairness weights (percent). They are normalized before use. */
export const DEFAULT_FAIRNESS: Record<FairnessCriterion, number> = {
  total: 20,
  difficult: 15,
  easy: 5,
  night: 12,
  weekend: 12,
  weekday: 5,
  rest: 8,
  rotation: 5,
  consecutiveHard: 3,
  history: 15,
};

export function buildDefaultFairness(): FairnessSetting[] {
  return (Object.entries(DEFAULT_FAIRNESS) as [FairnessCriterion, number][]).map(([id, weight]) => ({
    id,
    weight,
    enabled: true,
  }));
}

/** Default application-level rules. */
export const DEFAULT_APP_SETTINGS = {
  /** An Εξοδούχος cannot receive a duty that overlaps their exit day. */
  exitBlocksDuty: true,
  /** Prefer Αδειούχοι (soldiers staying in camp) when filling duties. */
  preferStayForDuty: true,
  /** Default historical lookback for fairness, in days (0 = ignore history). */
  lookbackDays: 30,
  /** How many Αδειούχοι (soldiers staying in camp) a day needs; used by the suggested selection. */
  staysPerDay: 0,
} as const;

export async function seedDatabase(tx: Transaction): Promise<void> {
  const now = nowIso();
  await tx.table('duties').bulkAdd(DEFAULT_DUTY_SEEDS.map((s) => buildDefaultDuty(s, now)));
  await tx.table('fairnessSettings').bulkAdd(buildDefaultFairness());
  await tx
    .table('appSettings')
    .bulkAdd(Object.entries(DEFAULT_APP_SETTINGS).map(([key, value]) => ({ key, value })));
}
