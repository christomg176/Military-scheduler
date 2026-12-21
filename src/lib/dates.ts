import { addDays, addMonths, endOfMonth, format, parseISO, startOfMonth, startOfWeek } from 'date-fns';
import { el } from 'date-fns/locale';

/** Local calendar date as "YYYY-MM-DD". */
export function toIsoDate(d: Date): string {
  return format(d, 'yyyy-MM-dd');
}

export function todayIso(): string {
  return toIsoDate(new Date());
}

export function addDaysIso(date: string, days: number): string {
  return toIsoDate(addDays(parseISO(date), days));
}

/** Inclusive list of dates from start to end. */
export function dateRange(start: string, end: string): string[] {
  const out: string[] = [];
  for (let d = start; d <= end; d = addDaysIso(d, 1)) out.push(d);
  return out;
}

/** 0 = Sunday … 6 = Saturday, computed without timezone drift. */
export function weekdayOf(date: string): number {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function isWeekendDate(date: string): boolean {
  const w = weekdayOf(date);
  return w === 0 || w === 6;
}

/** "Δευ 05/01/2026" */
export function formatDateEl(date: string, pattern = 'EEE dd/MM/yyyy'): string {
  return format(parseISO(date), pattern, { locale: el });
}

export function formatDateTimeEl(iso: string): string {
  return format(new Date(iso), 'dd/MM/yyyy HH:mm', { locale: el });
}

/** Whether a date falls inside an inclusive [start, end] date range. */
export function inRange(date: string, start: string, end: string): boolean {
  return date >= start && date <= end;
}

/** Monday of the week containing the date (Greek weeks start on Monday). */
export function startOfWeekIso(date: string): string {
  return toIsoDate(startOfWeek(parseISO(date), { weekStartsOn: 1 }));
}

export function startOfMonthIso(date: string): string {
  return toIsoDate(startOfMonth(parseISO(date)));
}

export function endOfMonthIso(date: string): string {
  return toIsoDate(endOfMonth(parseISO(date)));
}

export function addMonthsIso(date: string, months: number): string {
  return toIsoDate(addMonths(parseISO(date), months));
}

/** Inclusive day count between two dates. */
export function daysBetween(start: string, end: string): number {
  const [a, b] = [start, end].map((d) => {
    const [y, m, dd] = d.split('-').map(Number);
    return Date.UTC(y, m - 1, dd);
  });
  return Math.round((b - a) / 86400000) + 1;
}

/** A real calendar date written as "YYYY-MM-DD". */
export function isIsoDate(v: string | null | undefined): v is string {
  return !!v && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));
}

/**
 * Calendar days an assignment occupies, from its start day to the day it
 * ends (a duty ending exactly at midnight does not occupy the next day).
 */
export function assignmentDays(a: { date: string; end: string }): string[] {
  const endDay = a.end.slice(11, 16) === '00:00' ? addDaysIso(a.end.slice(0, 10), -1) : a.end.slice(0, 10);
  return dateRange(a.date, endDay < a.date ? a.date : endDay);
}
