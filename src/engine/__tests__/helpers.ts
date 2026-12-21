import { DEFAULT_FAIRNESS } from '../../db/seed';
import { makeDuty } from '../../test/factories';
import { DEFAULT_ENGINE_OPTIONS } from '../index';
import type { EngineDuty, EngineInput, EngineOptions, EngineResult, EngineSoldier, ExistingAssignment } from '../types';

export function soldier(id: string, over: Partial<EngineSoldier> = {}): EngineSoldier {
  return {
    id,
    name: `Στρατιώτης ${id}`,
    active: true,
    eligibleDutyIds: [],
    excludedDutyIds: [],
    qualificationIds: [],
    restrictions: { noNight: false, noWeekend: false, maxPerWeek: null, blockedWeekdays: [] },
    ...over,
  };
}

export function duty(id: string, over: Partial<EngineDuty> = {}): EngineDuty {
  return { ...makeDuty({ id, name: `Υπηρεσία ${id}`, category: id, rotation: { avoidRepeatDays: 0, mandatory: false } }), ...over };
}

export function soldiers(n: number, over: Partial<EngineSoldier> = {}): EngineSoldier[] {
  return Array.from({ length: n }, (_, i) => soldier(`s${String(i + 1).padStart(2, '0')}`, over));
}

export function existing(id: string, soldierId: string, d: EngineDuty, date: string, locked = false): ExistingAssignment {
  const end = d.endTime <= d.startTime ? nextDay(date) : date;
  return { id, soldierId, dutyId: d.id, date, start: `${date}T${d.startTime}`, end: `${end}T${d.endTime}`, locked };
}

export function nextDay(date: string): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);
}

export function makeInput(over: Partial<Omit<EngineInput, 'options'>> & { options?: Partial<EngineOptions> } = {}): EngineInput {
  const duties = over.duties ?? [duty('d1')];
  return {
    startDate: '2026-01-05',
    endDate: '2026-01-11',
    soldiers: soldiers(3),
    dutyIds: duties.map((d) => d.id),
    availability: [],
    exits: [],
    existing: [],
    weights: { ...DEFAULT_FAIRNESS },
    ...over,
    duties,
    options: { ...DEFAULT_ENGINE_OPTIONS, ...over.options },
  };
}

export function countBy(result: EngineResult, key: (a: EngineResult['assignments'][number]) => string): Map<string, number> {
  const m = new Map<string, number>();
  for (const a of result.assignments) m.set(key(a), (m.get(key(a)) ?? 0) + 1);
  return m;
}

export function perSoldier(result: EngineResult, input: EngineInput, filter: (dutyId: string, date: string) => boolean = () => true): number[] {
  return input.soldiers.map((s) => result.assignments.filter((a) => a.soldierId === s.id && filter(a.dutyId, a.date)).length);
}

export function spread(values: number[]): number {
  return Math.max(...values) - Math.min(...values);
}
