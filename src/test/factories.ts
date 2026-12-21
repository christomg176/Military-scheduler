import { newId, nowIso } from '../lib/ids';
import type { Assignment, Duty, Soldier } from '../validation/schemas';

let n = 0;

export function makeSoldier(over: Partial<Soldier> = {}): Soldier {
  const now = nowIso();
  n += 1;
  return {
    id: newId(),
    fullName: `Στρατιώτης Δοκιμής ${n}`,
    militaryId: '',
    rank: 'Στρ.',
    specialty: '',
    department: 'Α Διμοιρία',
    status: 'active',
    notes: '',
    eligibleDutyIds: [],
    excludedDutyIds: [],
    qualificationIds: [],
    restrictions: { noNight: false, noWeekend: false, maxPerWeek: null, blockedWeekdays: [] },
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    ...over,
  };
}

export function makeDuty(over: Partial<Duty> = {}): Duty {
  const now = nowIso();
  return {
    id: newId(),
    name: 'Υπηρεσία Δοκιμής',
    description: '',
    category: '',
    color: '#4f7a5f',
    isDefault: false,
    isActive: true,
    requiredPersonnel: 1,
    startTime: '08:00',
    endTime: '16:00',
    difficulty: 3,
    importance: 3,
    isNight: false,
    isWeekend: false,
    minRestBeforeHours: 0,
    minRestAfterHours: 0,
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
    ...over,
  };
}

export function makeAssignment(soldier: Soldier, duty: Duty, date: string, over: Partial<Assignment> = {}): Assignment {
  const now = nowIso();
  return {
    id: newId(),
    soldierId: soldier.id,
    dutyId: duty.id,
    date,
    start: `${date}T${duty.startTime}`,
    end: `${date}T${duty.endTime}`,
    isLocked: false,
    source: 'manual',
    notes: '',
    dutyNameSnapshot: duty.name,
    soldierNameSnapshot: soldier.fullName,
    scheduleRunId: null,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    ...over,
  };
}
