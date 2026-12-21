import { expandSlots } from '../engine/slots';
import { dateRange } from '../lib/dates';
import type { Assignment, AssignmentSource, Duty, Soldier } from '../validation/schemas';

/** One person in a grid cell. Works for saved assignments and unsaved previews. */
export interface GridEntry {
  key: string;
  dutyId: string;
  date: string;
  soldierId: string;
  label: string;
  /** Used when the duty no longer exists. */
  dutyName?: string;
  start: string;
  end: string;
  /** Saved assignments only. */
  locked?: boolean;
  source?: AssignmentSource;
}

export interface GridCell {
  date: string;
  entries: GridEntry[];
  /** People required that day (0 when the duty does not run that day). */
  required: number;
}

export interface GridRow {
  dutyId: string;
  name: string;
  color: string;
  time: string;
  /** Duty deleted or no longer active, shown only because of history. */
  inactive: boolean;
  cells: Record<string, GridCell>;
}

export interface Grid {
  dates: string[];
  rows: GridRow[];
}

export function assignmentEntries(assignments: Assignment[], soldiers: Map<string, Soldier>): GridEntry[] {
  return assignments.map((a) => ({
    key: a.id,
    dutyId: a.dutyId,
    date: a.date,
    soldierId: a.soldierId,
    label: soldiers.get(a.soldierId)?.fullName ?? (a.soldierNameSnapshot || '—'),
    dutyName: a.dutyNameSnapshot,
    start: a.start,
    end: a.end,
    locked: a.isLocked,
    source: a.source,
  }));
}

/**
 * Rows are the duties that run in the period plus any duty that has entries
 * (even if since deactivated or deleted, so history stays visible).
 */
export function buildGrid(duties: Duty[], entries: GridEntry[], start: string, end: string): Grid {
  const dates = dateRange(start, end);
  const byId = new Map(duties.map((d) => [d.id, d]));
  const rows = new Map<string, GridRow>();
  const row = (dutyId: string, fallbackName?: string): GridRow => {
    let r = rows.get(dutyId);
    if (!r) {
      const d = byId.get(dutyId);
      r = {
        dutyId,
        name: d?.name ?? fallbackName ?? '—',
        color: d?.color ?? '#94a3b8',
        time: d ? `${d.startTime}–${d.endTime}` : '',
        inactive: !d || !!d.deletedAt || !d.isActive || d.isTemplate,
        cells: Object.fromEntries(dates.map((date) => [date, { date, entries: [], required: 0 }])),
      };
      rows.set(dutyId, r);
    }
    return r;
  };

  for (const slot of expandSlots(duties, start, end)) row(slot.dutyId).cells[slot.date].required = slot.required;
  for (const e of entries) {
    const cell = row(e.dutyId, e.dutyName).cells[e.date];
    if (cell) cell.entries.push(e);
  }
  for (const r of rows.values()) for (const c of Object.values(r.cells)) c.entries.sort((a, b) => a.label.localeCompare(b.label, 'el'));

  const startTime = (r: GridRow) => byId.get(r.dutyId)?.startTime ?? '99:99';
  return {
    dates,
    rows: [...rows.values()].sort((a, b) => Number(a.inactive) - Number(b.inactive) || startTime(a).localeCompare(startTime(b)) || a.name.localeCompare(b.name, 'el')),
  };
}

export interface DayTotal {
  required: number;
  assigned: number;
  unfilled: number;
}

export function dayTotals(grid: Grid): Map<string, DayTotal> {
  const out = new Map(grid.dates.map((d) => [d, { required: 0, assigned: 0, unfilled: 0 }]));
  for (const r of grid.rows) {
    for (const c of Object.values(r.cells)) {
      const t = out.get(c.date)!;
      t.required += c.required;
      t.assigned += c.entries.length;
      t.unfilled += Math.max(0, c.required - c.entries.length);
    }
  }
  return out;
}
