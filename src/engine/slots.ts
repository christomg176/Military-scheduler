import { addDaysIso, dateRange, isWeekendDate, weekdayOf } from '../lib/dates';
import type { Duty } from '../validation/schemas';

/** The duty fields the engine needs. Works for default and custom duties alike. */
export type SlotDuty = Pick<
  Duty,
  | 'id'
  | 'name'
  | 'category'
  | 'isActive'
  | 'requiredPersonnel'
  | 'startTime'
  | 'endTime'
  | 'difficulty'
  | 'importance'
  | 'isNight'
  | 'isWeekend'
  | 'recurrence'
> & { deletedAt?: string | null; isTemplate?: boolean };

/** One concrete occurrence of a duty on a date, needing `required` soldiers. */
export interface Slot {
  key: string;
  dutyId: string;
  dutyName: string;
  category: string;
  date: string;
  /** Local "YYYY-MM-DDTHH:mm". */
  start: string;
  end: string;
  /** Minutes on a timezone-free timeline, for overlap and rest arithmetic. */
  startMin: number;
  endMin: number;
  required: number;
  isNight: boolean;
  isWeekend: boolean;
  difficulty: number;
  importance: number;
}

/** Minutes since epoch, treating local wall-clock time as UTC (no DST drift). */
export function toMinutes(date: string, time: string): number {
  const [y, m, d] = date.split('-').map(Number);
  const [hh, mm] = time.split(':').map(Number);
  return Date.UTC(y, m - 1, d, hh, mm) / 60000;
}

/** Parses "YYYY-MM-DDTHH:mm" to timeline minutes. */
export function dateTimeToMinutes(dt: string): number {
  return toMinutes(dt.slice(0, 10), dt.slice(11, 16));
}

/** Duration in minutes; an end at or before the start means "next day". */
export function dutyDurationMinutes(startTime: string, endTime: string): number {
  const [sh, sm] = startTime.split(':').map(Number);
  const [eh, em] = endTime.split(':').map(Number);
  let diff = eh * 60 + em - (sh * 60 + sm);
  if (diff <= 0) diff += 24 * 60;
  return diff;
}

/** Suggests the night flag: any part of the duty falls between 22:00 and 06:00. */
export function overlapsNight(startTime: string, endTime: string): boolean {
  const [sh, sm] = startTime.split(':').map(Number);
  const start = sh * 60 + sm;
  const end = start + dutyDurationMinutes(startTime, endTime);
  // Night windows on a two-day timeline: [0,360), [1320,1800), [2760,2880)
  const windows: [number, number][] = [[0, 360], [1320, 1800], [2760, 2880]];
  return windows.some(([a, b]) => start < b && end > a);
}

export function dutyOccursOn(duty: Pick<SlotDuty, 'recurrence'>, date: string): boolean {
  const r = duty.recurrence;
  switch (r.kind) {
    case 'daily':
      return true;
    case 'weekdays':
      return r.days.includes(weekdayOf(date));
    case 'once':
      return r.date === date;
  }
}

export function buildSlot(duty: SlotDuty, date: string): Slot {
  const minutes = dutyDurationMinutes(duty.startTime, duty.endTime);
  const startMin = toMinutes(date, duty.startTime);
  const endDate = duty.endTime <= duty.startTime ? addDaysIso(date, 1) : date;
  return {
    key: `${duty.id}|${date}`,
    dutyId: duty.id,
    dutyName: duty.name,
    category: duty.category || duty.name,
    date,
    start: `${date}T${duty.startTime}`,
    end: `${endDate}T${duty.endTime}`,
    startMin,
    endMin: startMin + minutes,
    required: duty.requiredPersonnel,
    isNight: duty.isNight,
    isWeekend: duty.isWeekend || isWeekendDate(date),
    difficulty: duty.difficulty,
    importance: duty.importance,
  };
}

/** Expands active, non-deleted, non-template duties into slots over an inclusive date range. */
export function expandSlots(duties: SlotDuty[], startDate: string, endDate: string): Slot[] {
  const live = duties.filter((d) => d.isActive && !d.deletedAt && !d.isTemplate);
  const slots: Slot[] = [];
  for (const date of dateRange(startDate, endDate)) {
    for (const duty of live) {
      if (dutyOccursOn(duty, date)) slots.push(buildSlot(duty, date));
    }
  }
  return slots.sort((a, b) => a.startMin - b.startMin || a.dutyId.localeCompare(b.dutyId));
}
