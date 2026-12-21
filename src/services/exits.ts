import { logActivity } from '../db/activity';
import { availabilityBetween } from '../db/repositories/availability';
import type { SchedulerDB } from '../db/schema';
import { el } from '../i18n/el';
import { addDaysIso, assignmentDays, dateRange, formatDateEl } from '../lib/dates';
import { newId, nowIso } from '../lib/ids';
import type { AvailabilityType, ExitRecord, ExitStatus, Soldier } from '../validation/schemas';
import { assignmentsBetween, loadSchedulingRules } from './scheduling';

/**
 * Εξοδούχοι (soldiers allowed out of camp on a day) and Αδειούχοι (soldiers
 * on leave that day). One record per soldier and day; no record = not
 * designated. An Αδειούχος never holds a duty that day; an Εξοδούχος does not
 * either while the `exitBlocksDuty` setting is on (the default).
 */

export const EXIT_LABEL: Record<ExitStatus, string> = { exit: 'Εξοδούχος', stay: 'Αδειούχος' };

export interface BoardSoldier {
  id: string;
  name: string;
  rank: string;
  department: string;
}

export interface BoardCell {
  status: ExitStatus | null;
  /** Absence that day (leave, medical…); a temporary restriction does not count. */
  absent: AvailabilityType | null;
  /** Names of the saved duties that touch the day. */
  duties: string[];
}

export interface ExitBoard {
  dates: string[];
  soldiers: BoardSoldier[];
  cells: Map<string, BoardCell>;
  exitBlocksDuty: boolean;
}

export const cellKey = (soldierId: string, date: string) => `${soldierId}|${date}`;

const liveSoldiers = async (database: SchedulerDB) =>
  (await database.soldiers.toArray()).filter((s) => !s.deletedAt && s.status === 'active').sort((a, b) => a.fullName.localeCompare(b.fullName, 'el'));

async function exitRecordsBetween(database: SchedulerDB, from: string, to: string): Promise<ExitRecord[]> {
  return database.exitRecords.where('date').between(from, to, true, true).filter((e) => !e.deletedAt).toArray();
}

/** Status, absences and duties of every active soldier on every day of [from, to]. */
export async function loadExitBoard(database: SchedulerDB, from: string, to: string): Promise<ExitBoard> {
  const [soldiers, records, availability, assignments, rules] = await Promise.all([
    liveSoldiers(database),
    exitRecordsBetween(database, from, to),
    availabilityBetween(database, from, to),
    // A duty that starts the day before can run into the first day.
    assignmentsBetween(database, addDaysIso(from, -1), to),
    loadSchedulingRules(database),
  ]);
  const dates = dateRange(from, to);
  const cells = new Map<string, BoardCell>();
  const ids = new Set(soldiers.map((s) => s.id));
  for (const s of soldiers) for (const d of dates) cells.set(cellKey(s.id, d), { status: null, absent: null, duties: [] });
  for (const r of records) {
    const c = cells.get(cellKey(r.soldierId, r.date));
    if (c) c.status = r.status;
  }
  for (const a of availability) {
    if (a.type === 'restricted' || !ids.has(a.soldierId)) continue;
    for (const d of dates) {
      if (d < a.startDate || d > a.endDate) continue;
      const c = cells.get(cellKey(a.soldierId, d));
      if (c && !c.absent) c.absent = a.type;
    }
  }
  for (const a of assignments) {
    for (const d of assignmentDays(a)) {
      const c = cells.get(cellKey(a.soldierId, d));
      if (c && !c.duties.includes(a.dutyNameSnapshot)) c.duties.push(a.dutyNameSnapshot);
    }
  }
  return {
    dates,
    soldiers: soldiers.map((s) => ({ id: s.id, name: s.fullName, rank: s.rank, department: s.department })),
    cells,
    exitBlocksDuty: rules.exitBlocksDuty,
  };
}

async function writeStatus(database: SchedulerDB, soldierId: string, date: string, status: ExitStatus | null): Promise<boolean> {
  const existing = await database.exitRecords.where('[soldierId+date]').equals([soldierId, date]).toArray();
  const live = existing.filter((e) => !e.deletedAt);
  if (status === null) {
    if (!existing.length) return false;
    await database.exitRecords.bulkDelete(existing.map((e) => e.id));
    return live.length > 0;
  }
  const [keep, ...extra] = live;
  if (extra.length || existing.length !== live.length) await database.exitRecords.bulkDelete([...extra, ...existing.filter((e) => e.deletedAt)].map((e) => e.id));
  if (keep?.status === status) return false;
  const now = nowIso();
  if (keep) await database.exitRecords.update(keep.id, { status, updatedAt: now });
  else await database.exitRecords.add({ id: newId(), soldierId, date, status, notes: '', createdAt: now, updatedAt: now, deletedAt: null });
  return true;
}

/** Marks a soldier as Εξοδούχος / Αδειούχος for a day, or clears the mark (null). */
export async function setExitStatus(database: SchedulerDB, soldierId: string, date: string, status: ExitStatus | null): Promise<void> {
  await database.transaction('rw', [database.exitRecords, database.soldiers, database.activityLog], async () => {
    const changed = await writeStatus(database, soldierId, date, status);
    if (!changed) return;
    const s: Soldier | undefined = await database.soldiers.get(soldierId);
    const what = status ? EXIT_LABEL[status] : 'Χωρίς χαρακτηρισμό';
    await logActivity('exit', `${what}: ${s?.fullName ?? ''}, ${formatDateEl(date, 'dd/MM/yyyy')}.`, database);
  });
}

// ---------- Suggested selection ----------

export interface ProposalRow {
  soldierId: string;
  name: string;
  /** Proposed status (null = cannot be designated that day, e.g. on leave). */
  status: ExitStatus | null;
  current: ExitStatus | null;
  /** Why this status was chosen, in Greek. */
  reason: string;
}

export interface ProposalDay {
  date: string;
  rows: ProposalRow[];
  stays: number;
  exits: number;
  /** Αδειούχοι the day needs. */
  required: number;
  /** Αδειούχοι missing because too few soldiers are available. */
  shortfall: number;
}

export interface ExitProposal {
  from: string;
  to: string;
  days: ProposalDay[];
  /** Rows whose status would change. */
  changes: number;
}

export interface SuggestOptions {
  from: string;
  to: string;
  /** Αδειούχοι to propose each day. Soldiers on duty that day are never proposed. */
  staysPerDay: number;
  /** Keep the marks already saved and fill in only the rest. */
  keepExisting: boolean;
}

interface Tally {
  stays: number;
  exits: number;
  lastStay: string;
}

/**
 * Proposes, day by day, who is Αδειούχος and who goes out. Soldiers absent
 * that day get nothing. Soldiers with a duty that day are never Αδειούχοι:
 * with `exitBlocksDuty` they get no mark (they stay for the duty), otherwise
 * they may go out. The Αδειούχοι are the free soldiers with the fewest
 * Αδειούχος days so far (history window = the lookback setting, plus earlier
 * days of the proposal), then the fewest exits, then whoever was Αδειούχος
 * longest ago. Everyone else free goes out. Deterministic: same data, same result.
 */
export async function suggestExits(database: SchedulerDB, o: SuggestOptions): Promise<ExitProposal> {
  const required = Math.max(0, Math.floor(o.staysPerDay));
  const rules = await loadSchedulingRules(database);
  const board = await loadExitBoard(database, o.from, o.to);
  const lookback = rules.lookbackDays;
  const past = lookback > 0 ? await exitRecordsBetween(database, addDaysIso(o.from, -lookback), addDaysIso(o.from, -1)) : [];
  const tally = new Map<string, Tally>(board.soldiers.map((s) => [s.id, { stays: 0, exits: 0, lastStay: '' }]));
  for (const r of past) {
    const t = tally.get(r.soldierId);
    if (!t) continue;
    if (r.status === 'stay') {
      t.stays++;
      if (r.date > t.lastStay) t.lastStay = r.date;
    } else t.exits++;
  }

  const days: ProposalDay[] = [];
  let changes = 0;
  for (const date of board.dates) {
    const rows = new Map<string, ProposalRow>();
    const free: BoardSoldier[] = [];
    for (const s of board.soldiers) {
      const c = board.cells.get(cellKey(s.id, date))!;
      const base = { soldierId: s.id, name: s.name, current: c.status };
      if (c.absent) rows.set(s.id, { ...base, status: null, reason: el.availability[c.absent] });
      else if (c.duties.length) {
        const duty = `Έχει υπηρεσία: ${c.duties.join(', ')}`;
        rows.set(s.id, board.exitBlocksDuty ? { ...base, status: null, reason: `${duty} (μένει στη μονάδα)` } : { ...base, status: 'exit', reason: `${duty} (όχι αδειούχος)` });
      }
      else if (o.keepExisting && c.status) rows.set(s.id, { ...base, status: c.status, reason: 'Υπάρχουσα επιλογή' });
      else free.push(s);
    }
    let stays = [...rows.values()].filter((r) => r.status === 'stay').length;
    const ranked = [...free].sort((a, b) => {
      const ta = tally.get(a.id)!;
      const tb = tally.get(b.id)!;
      return ta.stays - tb.stays || ta.exits - tb.exits || ta.lastStay.localeCompare(tb.lastStay) || a.name.localeCompare(b.name, 'el') || a.id.localeCompare(b.id);
    });
    for (const s of ranked) {
      const current = board.cells.get(cellKey(s.id, date))!.status;
      if (stays < required) {
        stays++;
        const t = tally.get(s.id)!;
        rows.set(s.id, { soldierId: s.id, name: s.name, current, status: 'stay', reason: t.stays === 0 ? 'Χωρίς πρόσφατες ημέρες αδειούχου' : `Λιγότερες ημέρες αδειούχου (${t.stays})` });
      } else rows.set(s.id, { soldierId: s.id, name: s.name, current, status: 'exit', reason: 'Συμπληρώθηκαν οι αδειούχοι της ημέρας' });
    }
    const ordered = board.soldiers.map((s) => rows.get(s.id)!);
    for (const r of ordered) {
      // A null proposal leaves the saved mark alone, so it is not a change.
      if (r.status !== null && r.status !== r.current) changes++;
      const t = tally.get(r.soldierId)!;
      if (r.status === 'stay') {
        t.stays++;
        t.lastStay = date;
      } else if (r.status === 'exit') t.exits++;
    }
    days.push({ date, rows: ordered, stays, exits: ordered.filter((r) => r.status === 'exit').length, required, shortfall: Math.max(0, required - stays) });
  }
  return { from: o.from, to: o.to, days, changes };
}

/**
 * Saves a proposal. Rows proposed as null leave an existing mark alone
 * (a soldier on leave keeps whatever was recorded). Returns how many marks changed.
 */
export async function applyExitProposal(database: SchedulerDB, proposal: ExitProposal): Promise<number> {
  let changed = 0;
  await database.transaction('rw', [database.exitRecords, database.activityLog], async () => {
    for (const day of proposal.days) {
      for (const r of day.rows) {
        if (r.status === null || r.status === r.current) continue;
        if (await writeStatus(database, r.soldierId, day.date, r.status)) changed++;
      }
    }
    const span = proposal.from === proposal.to ? formatDateEl(proposal.from, 'dd/MM/yyyy') : `${formatDateEl(proposal.from, 'dd/MM')}–${formatDateEl(proposal.to, 'dd/MM/yyyy')}`;
    await logActivity('exit', `Προτεινόμενη επιλογή εξοδούχων/αδειούχων ${span}: ${changed} αλλαγές.`, database);
  });
  return changed;
}

// ---------- History ----------

export interface ExitHistoryRow {
  soldierId: string;
  name: string;
  exits: number;
  stays: number;
  lastExit: string | null;
  lastStay: string | null;
}

/** Per-soldier totals of Εξοδούχος / Αδειούχος days in [from, to] (active soldiers, plus anyone with records). */
export async function exitHistory(database: SchedulerDB, from: string, to: string): Promise<ExitHistoryRow[]> {
  const [soldiers, records] = await Promise.all([database.soldiers.toArray(), exitRecordsBetween(database, from, to)]);
  const rows = new Map<string, ExitHistoryRow>();
  const row = (s: Soldier) => {
    let r = rows.get(s.id);
    if (!r) rows.set(s.id, (r = { soldierId: s.id, name: s.fullName, exits: 0, stays: 0, lastExit: null, lastStay: null }));
    return r;
  };
  const byId = new Map(soldiers.map((s) => [s.id, s]));
  for (const s of soldiers) if (!s.deletedAt && s.status === 'active') row(s);
  for (const e of records) {
    const s = byId.get(e.soldierId);
    if (!s) continue;
    const r = row(s);
    if (e.status === 'exit') {
      r.exits++;
      if (!r.lastExit || e.date > r.lastExit) r.lastExit = e.date;
    } else {
      r.stays++;
      if (!r.lastStay || e.date > r.lastStay) r.lastStay = e.date;
    }
  }
  return [...rows.values()].sort((a, b) => a.name.localeCompare(b.name, 'el'));
}

/** One soldier's marks, newest first. */
export async function soldierExitRecords(database: SchedulerDB, soldierId: string): Promise<ExitRecord[]> {
  const rows = await database.exitRecords.where('soldierId').equals(soldierId).filter((e) => !e.deletedAt).toArray();
  return rows.sort((a, b) => b.date.localeCompare(a.date));
}
