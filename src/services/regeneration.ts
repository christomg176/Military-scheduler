import type { SchedulerDB } from '../db/schema';
import { ALGORITHM_VERSION, runEngine, type EngineAssignment, type EngineInput, type EngineResult } from '../engine';
import { expandSlots } from '../engine/slots';
import { formatDateEl } from '../lib/dates';
import { newId, nowIso } from '../lib/ids';
import type { Assignment, Duty, SchedulingHistory, Soldier } from '../validation/schemas';
import { commitChange, EditError, type Change } from './editing';
import { assignmentsBetween, finalizedOverlapping, loadEngineInput, loadFairnessSettings, loadSchedulingRules, toExisting, weightsFromSettings } from './scheduling';

/**
 * Partial regeneration: re-create the unlocked assignments of a day, a duty,
 * a selection or a whole period while everything else stays as it is. The
 * engine judges fairness over the whole visible period, so a regenerated day
 * still balances against the rest of the week or month.
 */

export type RegenScope =
  | { kind: 'all' }
  | { kind: 'day'; date: string }
  | { kind: 'duty'; dutyId: string }
  | { kind: 'selection'; assignmentIds: string[] };

export interface RegenRequest {
  /** The period fairness is judged over (the visible week or month). */
  from: string;
  to: string;
  scope: RegenScope;
  seed: number;
}

export interface RegenPrepared {
  request: RegenRequest;
  input: EngineInput;
  /** Unlocked rows that the run may replace. */
  dropped: Assignment[];
  /** Locked rows inside the scope (kept). */
  lockedKept: number;
  /** The scope evaluated as it is now, for before/after comparison. */
  before: EngineResult;
  scopeLabel: string;
}

export interface SlotDiff {
  key: string;
  dutyId: string;
  date: string;
  dutyName: string;
  before: { soldierId: string; name: string }[];
  after: { soldierId: string; name: string }[];
}

export interface RegenDiff {
  /** Dropped rows that the new schedule kept unchanged (same soldier, duty, day). */
  kept: Assignment[];
  removed: Assignment[];
  added: EngineAssignment[];
  /** Slots whose people changed, in date order. */
  changed: SlotDiff[];
}

function scopeText(scope: RegenScope, duties: Map<string, Duty>, from: string, to: string): string {
  switch (scope.kind) {
    case 'all':
      return `όλη η περίοδος ${formatDateEl(from, 'dd/MM')}–${formatDateEl(to, 'dd/MM')}`;
    case 'day':
      return `ημέρα ${formatDateEl(scope.date, 'EEE dd/MM')}`;
    case 'duty':
      return `υπηρεσία ${duties.get(scope.dutyId)?.name ?? '—'}`;
    case 'selection':
      return `${scope.assignmentIds.length} επιλεγμένες αναθέσεις`;
  }
}

/** Reads the database and builds everything a regeneration run needs. Nothing is written. */
export async function prepareRegeneration(database: SchedulerDB, request: RegenRequest): Promise<RegenPrepared> {
  const { from, to, scope } = request;
  if (from > to) throw new EditError('Μη έγκυρη περίοδος.');
  const [soldiers, duties, rows, fairness, rules] = await Promise.all([
    database.soldiers.toArray(),
    database.duties.toArray(),
    assignmentsBetween(database, from, to),
    loadFairnessSettings(database),
    loadSchedulingRules(database),
  ]);
  const dutyById = new Map(duties.map((d) => [d.id, d]));
  const schedulable = duties.filter((d) => d.isActive && !d.deletedAt && !d.isTemplate);
  const allSlots = expandSlots(schedulable, from, to).map((s) => s.key);
  const keyOf = (a: Pick<Assignment, 'dutyId' | 'date'>) => `${a.dutyId}|${a.date}`;

  let slotKeys: string[];
  let inScope: (a: Assignment) => boolean;
  switch (scope.kind) {
    case 'all':
      slotKeys = allSlots;
      inScope = (a) => slotKeys.includes(keyOf(a));
      break;
    case 'day':
      if (scope.date < from || scope.date > to) throw new EditError('Η ημέρα είναι εκτός περιόδου.');
      slotKeys = allSlots.filter((k) => k.endsWith(`|${scope.date}`));
      inScope = (a) => a.date === scope.date && slotKeys.includes(keyOf(a));
      break;
    case 'duty': {
      const d = dutyById.get(scope.dutyId);
      if (!d || !schedulable.includes(d)) throw new EditError('Η υπηρεσία δεν είναι ενεργή: δεν μπορεί να αναδημιουργηθεί.');
      slotKeys = allSlots.filter((k) => k.startsWith(`${scope.dutyId}|`));
      inScope = (a) => a.dutyId === scope.dutyId;
      break;
    }
    case 'selection': {
      const ids = new Set(scope.assignmentIds);
      const picked = rows.filter((a) => ids.has(a.id));
      const live = new Set(allSlots);
      slotKeys = [...new Set(picked.map(keyOf))].filter((k) => live.has(k));
      inScope = (a) => ids.has(a.id) && live.has(keyOf(a));
      break;
    }
  }
  if (!slotKeys.length) throw new EditError('Δεν υπάρχουν ενεργές υπηρεσίες για αναδημιουργία σε αυτή την επιλογή.');

  const scopeDates = [...new Set(slotKeys.map((k) => k.slice(k.indexOf('|') + 1)))].sort();
  const finalized = await finalizedOverlapping(database, scopeDates[0], scopeDates[scopeDates.length - 1]);
  const finalizedHit = finalized.find((p) => scopeDates.some((d) => d >= p.startDate && d <= p.endDate));
  if (finalizedHit) throw new EditError(`Η επιλογή περιλαμβάνει οριστικοποιημένο πρόγραμμα (${formatDateEl(finalizedHit.startDate, 'dd/MM')}–${formatDateEl(finalizedHit.endDate, 'dd/MM/yyyy')}).`);

  const scoped = rows.filter(inScope);
  const dropped = scoped.filter((a) => !a.isLocked);
  const droppedIds = new Set(dropped.map((a) => a.id));
  const input = await loadEngineInput(database, {
    soldierIds: soldiers.filter((s) => !s.deletedAt && s.status === 'active').map((s) => s.id),
    dutyIds: schedulable.map((d) => d.id),
    slotKeys,
    startDate: from,
    endDate: to,
    lookbackDays: rules.lookbackDays,
    seed: request.seed,
    weights: weightsFromSettings(fairness),
    generate: true,
    drop: (a) => droppedIds.has(a.id),
  });
  const before = runEngine({ ...input, existing: [...input.existing, ...dropped.map(toExisting)], options: { ...input.options, generate: false } });
  return { request, input, dropped, lockedKept: scoped.length - dropped.length, before, scopeLabel: scopeText(scope, dutyById, from, to) };
}

/** Compares the dropped rows with the run's new assignments. */
export function diffRegeneration(prepared: RegenPrepared, result: EngineResult, soldiers: Pick<Soldier, 'id' | 'fullName'>[], duties: Pick<Duty, 'id' | 'name'>[]): RegenDiff {
  const name = new Map(soldiers.map((s) => [s.id, s.fullName]));
  const dutyName = new Map(duties.map((d) => [d.id, d.name]));
  const placement = (a: { soldierId: string; dutyId: string; date: string }) => `${a.soldierId}|${a.dutyId}|${a.date}`;
  const pending = new Map<string, EngineAssignment[]>();
  for (const a of result.assignments) pending.set(placement(a), [...(pending.get(placement(a)) ?? []), a]);

  const kept: Assignment[] = [];
  const removed: Assignment[] = [];
  for (const row of prepared.dropped) {
    const match = pending.get(placement(row));
    if (match?.length) {
      match.pop();
      kept.push(row);
    } else removed.push(row);
  }
  const added = [...pending.values()].flat();

  const slots = new Map<string, SlotDiff>();
  const slot = (dutyId: string, date: string) => {
    const key = `${dutyId}|${date}`;
    let s = slots.get(key);
    if (!s) {
      s = { key, dutyId, date, dutyName: dutyName.get(dutyId) ?? '—', before: [], after: [] };
      slots.set(key, s);
    }
    return s;
  };
  for (const r of removed) slot(r.dutyId, r.date).before.push({ soldierId: r.soldierId, name: name.get(r.soldierId) ?? r.soldierNameSnapshot });
  for (const a of added) slot(a.dutyId, a.date).after.push({ soldierId: a.soldierId, name: name.get(a.soldierId) ?? '—' });
  const changed = [...slots.values()].sort((a, b) => a.date.localeCompare(b.date) || a.dutyName.localeCompare(b.dutyName, 'el'));
  return { kept, removed, added, changed };
}

/**
 * Writes the regeneration: removed rows go, new rows come, unchanged rows stay
 * untouched. Refuses if any affected row changed since the preview.
 */
export async function applyRegeneration(database: SchedulerDB, prepared: RegenPrepared, result: EngineResult, diff: RegenDiff): Promise<Change> {
  const runId = newId();
  const now = nowIso();
  const [soldiers, duties] = await Promise.all([
    database.soldiers.bulkGet([...new Set(diff.added.map((a) => a.soldierId))]),
    database.duties.bulkGet([...new Set(diff.added.map((a) => a.dutyId))]),
  ]);
  const soldierName = new Map(soldiers.filter((s): s is Soldier => !!s).map((s) => [s.id, s.fullName]));
  const dutyName = new Map(duties.filter((d): d is Duty => !!d).map((d) => [d.id, d.name]));
  const rows: Assignment[] = diff.added.map((a) => ({
    id: newId(),
    soldierId: a.soldierId,
    dutyId: a.dutyId,
    date: a.date,
    start: a.start,
    end: a.end,
    isLocked: false,
    source: 'auto',
    notes: '',
    dutyNameSnapshot: dutyName.get(a.dutyId) ?? '',
    soldierNameSnapshot: soldierName.get(a.soldierId) ?? '',
    scheduleRunId: runId,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  }));
  const { request } = prepared;
  const summary = `Αναδημιουργία (${prepared.scopeLabel}): ${diff.removed.length} αφαιρέθηκαν, ${rows.length} προστέθηκαν · κάλυψη ${result.coverage.filled}/${result.coverage.required}${result.fairnessScore != null ? ` · δικαιοσύνη ${result.fairnessScore}/100` : ''}`;
  const history: SchedulingHistory = {
    id: runId,
    periodStart: request.from,
    periodEnd: request.to,
    generationDate: now,
    algorithmVersion: result.algorithmVersion || ALGORITHM_VERSION,
    fairnessScore: result.fairnessScore,
    configurationSnapshot: {
      mode: 'partial',
      scope: request.scope,
      seed: request.seed,
      slotKeys: prepared.input.slotKeys,
      dutyIds: prepared.input.dutyIds,
      soldierIds: prepared.input.soldiers.map((s) => s.id),
      lookbackDays: prepared.input.options.lookbackDays,
      weights: prepared.input.weights,
      coverage: result.coverage,
      unfilled: result.unfilled.length,
      warnings: result.warnings,
      stats: result.stats,
      removed: diff.removed.length,
      kept: diff.kept.length,
    },
    summary,
  };
  return commitChange(database, `Αναδημιουργία (${prepared.scopeLabel})`, diff.removed, rows, async () => {
    // Rows kept by the new schedule must also be untouched since the preview.
    const current = await database.assignments.bulkGet(diff.kept.map((a) => a.id));
    if (current.some((c, i) => !c || c.updatedAt !== diff.kept[i].updatedAt || c.soldierId !== diff.kept[i].soldierId)) {
      throw new EditError('Οι αναθέσεις άλλαξαν στο μεταξύ. Επαναλάβετε την αναδημιουργία.');
    }
    await database.schedulingHistory.add(history);
  });
}
