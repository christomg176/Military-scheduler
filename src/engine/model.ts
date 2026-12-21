import { dateTimeToMinutes, expandSlots, toMinutes, type Slot } from './slots';
import { seededPermutation } from './rng';
import { normalizeWeights } from './fairness';
import type { AvailabilityType } from '../validation/schemas';
import type { EngineDuty, EngineInput, EngineSoldier, Weights } from './types';

const DAY_MIN = 24 * 60;

/** Days since epoch for a "YYYY-MM-DD" date (timezone free). */
export function dayNumber(date: string): number {
  return Math.floor(toMinutes(date, '00:00') / DAY_MIN);
}

export function dayToIso(day: number): string {
  return new Date(day * 86400000).toISOString().slice(0, 10);
}

/** One occupied interval of a soldier: an existing or newly placed assignment. */
export interface Item {
  /** Stable id: `x:<assignmentId>` for existing, `n:<slot>:<position>` for new. */
  uid: string;
  soldierId: string;
  dutyId: string;
  category: string;
  date: string;
  day: number;
  weekday: number;
  startMin: number;
  endMin: number;
  restBeforeMin: number;
  restAfterMin: number;
  rotationDays: number;
  rotationMandatory: boolean;
  difficulty: number;
  isNight: boolean;
  isWeekend: boolean;
  /** context = outside the period; fixed = existing inside the period; new = placed by this run. */
  kind: 'context' | 'fixed' | 'new';
  /** Index of the slot this item fills, or -1. */
  slotIndex: number;
  locked: boolean;
}

export interface SoldierCtx {
  index: number;
  soldier: EngineSoldier;
  /** Non-"restricted" availability records, by day. */
  blockedDays: Map<number, AvailabilityType>;
  restrictedDays: Set<number>;
  exitDays: Set<number>;
  stayDays: Set<number>;
  periodDays: number;
  availableDays: number;
  /** availableDays / periodDays, floored at 0.05 so it can divide. */
  availability: number;
  historyCount: number;
  historyLoad: number;
  /** Seeded tie-break order. */
  tieRank: number;
  /** Sorted by startMin, then uid. */
  items: Item[];
  /** Cached cost of `items`. */
  cost: number;
}

export interface SlotCtx extends Slot {
  index: number;
  duty: EngineDuty;
  day: number;
  weekday: number;
  /** Days touched by the slot (an overnight duty touches two). */
  firstDay: number;
  lastDay: number;
  restBeforeMin: number;
  restAfterMin: number;
  /** Existing assignments filling this slot (any soldier, pool or not). */
  fixedCount: number;
  /** Positions this run must fill: max(0, required - fixedCount). */
  open: number;
  /** Pool indices with no static violation. */
  candidates: number[];
}

export interface Norms {
  total: number;
  difficult: number;
  easy: number;
  night: number;
  weekend: number;
  weekday: number;
  history: number;
  /** Preferred spacing between two duties of one soldier, minutes. */
  preferredGapMin: number;
}

export interface Model {
  input: EngineInput;
  firstDay: number;
  lastDay: number;
  periodDays: number;
  slots: SlotCtx[];
  slotByKey: Map<string, SlotCtx>;
  soldiers: SoldierCtx[];
  soldierByIdx: Map<string, SoldierCtx>;
  dutyById: Map<string, EngineDuty>;
  weights: Weights;
  norms: Norms;
  warnings: string[];
}

/** Attributes used when an assignment refers to a duty no longer in the catalog. */
const UNKNOWN_DUTY = { category: '', difficulty: 3, isNight: false, isWeekend: false, minRestBeforeHours: 0, minRestAfterHours: 0, rotation: { avoidRepeatDays: 0, mandatory: false } };

export function compareItems(a: Item, b: Item): number {
  return a.startMin - b.startMin || (a.uid < b.uid ? -1 : a.uid > b.uid ? 1 : 0);
}

export function insertSorted(items: Item[], item: Item): Item[] {
  const out = items.slice();
  let i = out.length;
  while (i > 0 && compareItems(out[i - 1], item) > 0) i--;
  out.splice(i, 0, item);
  return out;
}

export function removeUid(items: Item[], uid: string): Item[] {
  return items.filter((it) => it.uid !== uid);
}

export function makeSlotItem(slot: SlotCtx, soldierId: string, uid: string, kind: Item['kind'] = 'new', locked = false): Item {
  return {
    uid,
    soldierId,
    dutyId: slot.dutyId,
    category: slot.category,
    date: slot.date,
    day: slot.day,
    weekday: slot.weekday,
    startMin: slot.startMin,
    endMin: slot.endMin,
    restBeforeMin: slot.restBeforeMin,
    restAfterMin: slot.restAfterMin,
    rotationDays: slot.duty.rotation.avoidRepeatDays,
    rotationMandatory: slot.duty.rotation.mandatory,
    difficulty: slot.difficulty,
    isNight: slot.isNight,
    isWeekend: slot.isWeekend,
    kind,
    slotIndex: slot.index,
    locked,
  };
}

export function toSlotCtx(slot: Slot, index: number, duty: EngineDuty): SlotCtx {
  const day = dayNumber(slot.date);
  return {
    ...slot,
    index,
    duty,
    day,
    weekday: (((day + 4) % 7) + 7) % 7, // 1970-01-01 was a Thursday
    firstDay: Math.floor(slot.startMin / DAY_MIN),
    lastDay: Math.floor((slot.endMin - 1) / DAY_MIN),
    restBeforeMin: duty.minRestBeforeHours * 60,
    restAfterMin: duty.minRestAfterHours * 60,
    fixedCount: 0,
    open: slot.required,
    candidates: [],
  };
}

/** Builds the indexed model. No assignment decisions are made here. */
export function buildModel(input: EngineInput): Model {
  const firstDay = dayNumber(input.startDate);
  const lastDay = dayNumber(input.endDate);
  const periodDays = lastDay - firstDay + 1;
  const dutyById = new Map(input.duties.map((d) => [d.id, d]));
  const warnings: string[] = [];

  // Slots
  const wanted = new Set(input.dutyIds);
  const slotDuties = input.duties.filter((d) => wanted.has(d.id));
  const onlyKeys = input.slotKeys ? new Set(input.slotKeys) : null;
  const slots = expandSlots(slotDuties, input.startDate, input.endDate)
    .filter((s) => !onlyKeys || onlyKeys.has(s.key))
    .map((s, i) => toSlotCtx(s, i, dutyById.get(s.dutyId)!));
  const slotByKey = new Map(slots.map((s) => [s.key, s]));

  // Soldiers (pool), sorted by id for a stable base order, then a seeded tie order.
  const pool = [...input.soldiers].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const perm = seededPermutation(pool.length, input.options.seed);
  const soldiers: SoldierCtx[] = pool.map((soldier, index) => ({
    index,
    soldier,
    blockedDays: new Map(),
    restrictedDays: new Set(),
    exitDays: new Set(),
    stayDays: new Set(),
    periodDays,
    availableDays: periodDays,
    availability: 1,
    historyCount: 0,
    historyLoad: 0,
    tieRank: perm[index],
    items: [],
    cost: 0,
  }));
  const soldierByIdx = new Map(soldiers.map((s) => [s.soldier.id, s]));

  for (const a of input.availability) {
    const s = soldierByIdx.get(a.soldierId);
    if (!s) continue;
    const from = Math.max(dayNumber(a.startDate), firstDay - 1);
    const to = Math.min(dayNumber(a.endDate), lastDay + 1);
    for (let d = from; d <= to; d++) {
      if (a.type === 'restricted') s.restrictedDays.add(d);
      else if (!s.blockedDays.has(d)) s.blockedDays.set(d, a.type);
    }
  }
  for (const e of input.exits) {
    const s = soldierByIdx.get(e.soldierId);
    if (!s) continue;
    (e.status === 'exit' ? s.exitDays : s.stayDays).add(dayNumber(e.date));
  }
  for (const s of soldiers) {
    let unavailable = 0;
    for (let d = firstDay; d <= lastDay; d++) {
      if (s.blockedDays.has(d) || s.stayDays.has(d) || (input.options.exitBlocksDuty && s.exitDays.has(d))) unavailable++;
    }
    s.availableDays = periodDays - unavailable;
    s.availability = Math.max(0.05, s.availableDays / periodDays);
  }

  // Existing assignments
  const historyFrom = input.options.lookbackDays > 0 ? firstDay - input.options.lookbackDays : Infinity;
  let extraFixed = 0;
  for (const a of input.existing) {
    const day = dayNumber(a.date);
    const inPeriod = day >= firstDay && day <= lastDay;
    const slot = inPeriod ? slotByKey.get(`${a.dutyId}|${a.date}`) : undefined;
    if (slot) slot.fixedCount++;
    const s = soldierByIdx.get(a.soldierId);
    if (!s) continue;
    const duty = dutyById.get(a.dutyId);
    const meta = duty ?? UNKNOWN_DUTY;
    const startMin = dateTimeToMinutes(a.start);
    let endMin = dateTimeToMinutes(a.end);
    while (endMin <= startMin) endMin += DAY_MIN;
    const weekday = (((day + 4) % 7) + 7) % 7;
    const item: Item = {
      uid: `x:${a.id}`,
      soldierId: a.soldierId,
      dutyId: a.dutyId,
      category: (duty && (duty.category || duty.name)) || a.dutyId,
      date: a.date,
      day,
      weekday,
      startMin,
      endMin,
      restBeforeMin: meta.minRestBeforeHours * 60,
      restAfterMin: meta.minRestAfterHours * 60,
      rotationDays: meta.rotation.avoidRepeatDays,
      rotationMandatory: meta.rotation.mandatory,
      difficulty: meta.difficulty,
      isNight: meta.isNight,
      isWeekend: meta.isWeekend || weekday === 0 || weekday === 6,
      kind: inPeriod ? 'fixed' : 'context',
      slotIndex: slot ? slot.index : -1,
      locked: a.locked,
    };
    s.items.push(item);
    if (inPeriod && !slot) extraFixed++;
    if (!inPeriod && day < firstDay && day >= historyFrom) {
      s.historyCount++;
      s.historyLoad += meta.difficulty / 3;
    }
  }
  for (const s of soldiers) s.items.sort(compareItems);
  for (const slot of slots) {
    slot.open = Math.max(0, slot.required - slot.fixedCount);
    if (slot.fixedCount > slot.required) {
      warnings.push(`${slot.dutyName} ${shortDate(slot.date)}: υπάρχουν ${slot.fixedCount} αναθέσεις ενώ απαιτούνται ${slot.required}.`);
    }
  }

  // Normalisers so that each criterion's marginal cost is ~2×weight at the fair share.
  const n = Math.max(1, soldiers.length);
  let total = extraFixed;
  let difficult = 0;
  let easy = 0;
  let night = 0;
  let weekend = 0;
  let load = 0;
  for (const slot of slots) {
    const r = slot.required;
    total += r;
    if (slot.difficulty >= 4) difficult += r;
    if (slot.difficulty <= 2) easy += r;
    if (slot.isNight) night += r;
    if (slot.isWeekend) weekend += r;
    load += (r * slot.difficulty) / 3;
  }
  const meanTotal = total / n;
  const meanHistory = soldiers.reduce((sum, s) => sum + s.historyLoad, 0) / n;
  const idealGap = meanTotal > 0 ? (periodDays * DAY_MIN) / meanTotal : 3 * DAY_MIN;
  const norms: Norms = {
    total: Math.max(1, meanTotal),
    difficult: Math.max(1, difficult / n),
    easy: Math.max(1, easy / n),
    night: Math.max(1, night / n),
    weekend: Math.max(1, weekend / n),
    weekday: Math.max(1, meanTotal / 7),
    history: Math.max(1, load / n + meanHistory),
    preferredGapMin: Math.min(3 * DAY_MIN, Math.max(DAY_MIN, idealGap)),
  };

  return {
    input,
    firstDay,
    lastDay,
    periodDays,
    slots,
    slotByKey,
    soldiers,
    soldierByIdx,
    dutyById,
    weights: normalizeWeights(input.weights),
    norms,
    warnings,
  };
}

/** "2026-01-12" → "12/01" */
export function shortDate(date: string): string {
  return `${date.slice(8, 10)}/${date.slice(5, 7)}`;
}
