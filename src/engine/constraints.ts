import { DIFFICULT_MIN } from './types';
import type { Item, SlotCtx, SoldierCtx } from './model';

/**
 * Hard constraints. A violation means the soldier can NEVER take the slot in
 * the current state. Static rules depend only on soldier and slot; dynamic
 * rules depend on the soldier's other assignments.
 */
export type ViolationCode =
  | 'inactive'
  | 'unavailable'
  | 'exit'
  | 'stay'
  | 'excluded'
  | 'notEligible'
  | 'qualification'
  | 'noNight'
  | 'noWeekend'
  | 'blockedWeekday'
  | 'restricted'
  | 'overlap'
  | 'rest'
  | 'rotation'
  | 'maxPerWeek';

/** Greek labels, phrased to follow a count: "σε άδεια/απουσία: 3". */
export const VIOLATION_LABELS: Record<ViolationCode, string> = {
  inactive: 'ανενεργοί',
  unavailable: 'σε άδεια/απουσία',
  exit: 'εξοδούχοι',
  stay: 'αδειούχοι',
  excluded: 'αποκλεισμένοι από την υπηρεσία',
  notEligible: 'μη επιλέξιμοι',
  qualification: 'χωρίς το απαιτούμενο προσόν',
  noNight: 'χωρίς νυχτερινές (περιορισμός)',
  noWeekend: 'χωρίς Σαββατοκύριακο (περιορισμός)',
  blockedWeekday: 'αποκλεισμένη ημέρα εβδομάδας',
  restricted: 'σε προσωρινό περιορισμό',
  overlap: 'ήδη σε άλλη υπηρεσία',
  rest: 'χωρίς επαρκή ανάπαυση',
  rotation: 'υποχρεωτική εναλλαγή',
  maxPerWeek: 'στο όριο υπηρεσιών εβδομάδας',
};

/** Singular description used for one soldier, e.g. in replacement ranking. */
export const VIOLATION_REASONS: Record<ViolationCode, string> = {
  inactive: 'Ανενεργός στρατιώτης',
  unavailable: 'Σε άδεια ή απουσία',
  exit: 'Εξοδούχος',
  stay: 'Αδειούχος',
  excluded: 'Αποκλεισμένος από αυτή την υπηρεσία',
  notEligible: 'Μη επιλέξιμος για αυτή την υπηρεσία',
  qualification: 'Δεν έχει το απαιτούμενο προσόν',
  noNight: 'Δεν εκτελεί νυχτερινές υπηρεσίες',
  noWeekend: 'Δεν εκτελεί υπηρεσίες Σαββατοκύριακου',
  blockedWeekday: 'Αποκλεισμένη ημέρα εβδομάδας',
  restricted: 'Προσωρινός περιορισμός: όχι νυχτερινές ή δύσκολες',
  overlap: 'Έχει ήδη υπηρεσία που επικαλύπτεται',
  rest: 'Δεν συμπληρώνει τις ώρες ανάπαυσης',
  rotation: 'Έκανε πρόσφατα την ίδια κατηγορία υπηρεσίας (υποχρεωτική εναλλαγή)',
  maxPerWeek: 'Έχει φτάσει το όριο υπηρεσιών της εβδομάδας',
};

export interface StaticOptions {
  exitBlocksDuty: boolean;
}

function touches(set: { has(d: number): boolean }, slot: SlotCtx): boolean {
  for (let d = slot.firstDay; d <= slot.lastDay; d++) if (set.has(d)) return true;
  return false;
}

export function checkActive(s: SoldierCtx): ViolationCode | null {
  return s.soldier.active ? null : 'inactive';
}

export function checkAvailability(s: SoldierCtx, slot: SlotCtx): ViolationCode | null {
  return touches(s.blockedDays, slot) ? 'unavailable' : null;
}

/** An Αδειούχος never takes a duty touching the day; an Εξοδούχος only if `exitBlocksDuty` is off. */
export function checkExit(s: SoldierCtx, slot: SlotCtx, opts: StaticOptions): ViolationCode | null {
  if (touches(s.stayDays, slot)) return 'stay';
  return opts.exitBlocksDuty && touches(s.exitDays, slot) ? 'exit' : null;
}

export function checkEligibility(s: SoldierCtx, slot: SlotCtx): ViolationCode | null {
  const soldier = s.soldier;
  const duty = slot.duty;
  if (soldier.excludedDutyIds.includes(duty.id) || duty.excludedSoldierIds.includes(soldier.id)) return 'excluded';
  if (soldier.eligibleDutyIds.length > 0 && !soldier.eligibleDutyIds.includes(duty.id)) return 'notEligible';
  if (duty.eligibleSoldierIds.length > 0 && !duty.eligibleSoldierIds.includes(soldier.id)) return 'notEligible';
  return null;
}

export function checkQualifications(s: SoldierCtx, slot: SlotCtx): ViolationCode | null {
  const has = s.soldier.qualificationIds;
  return slot.duty.requiredQualificationIds.every((q) => has.includes(q)) ? null : 'qualification';
}

export function checkRestrictions(s: SoldierCtx, slot: SlotCtx): ViolationCode | null {
  const r = s.soldier.restrictions;
  if (r.noNight && slot.isNight) return 'noNight';
  if (r.noWeekend && slot.isWeekend) return 'noWeekend';
  if (r.blockedWeekdays.includes(slot.weekday)) return 'blockedWeekday';
  return null;
}

/** "Προσωρινός περιορισμός" availability: no night and no difficult duties on those days. */
export function checkTemporaryRestriction(s: SoldierCtx, slot: SlotCtx): ViolationCode | null {
  return touches(s.restrictedDays, slot) && (slot.isNight || slot.difficulty >= DIFFICULT_MIN) ? 'restricted' : null;
}

/** Rules that never change while the schedule is built. */
export function checkStatic(s: SoldierCtx, slot: SlotCtx, opts: StaticOptions): ViolationCode | null {
  return (
    checkActive(s) ??
    checkAvailability(s, slot) ??
    checkExit(s, slot, opts) ??
    checkEligibility(s, slot) ??
    checkQualifications(s, slot) ??
    checkRestrictions(s, slot) ??
    checkTemporaryRestriction(s, slot)
  );
}

export function overlaps(it: Item, slot: SlotCtx): boolean {
  return it.startMin < slot.endMin && it.endMin > slot.startMin;
}

/** True when the gap between an item and the slot is shorter than either side's required rest. */
export function restShortfall(it: Item, slot: SlotCtx): boolean {
  if (it.endMin <= slot.startMin) {
    const need = Math.max(it.restAfterMin, slot.restBeforeMin);
    return slot.startMin - it.endMin < need;
  }
  if (it.startMin >= slot.endMin) {
    const need = Math.max(slot.restAfterMin, it.restBeforeMin);
    return it.startMin - slot.endMin < need;
  }
  return false;
}

export function rotationClash(it: Item, slot: SlotCtx): boolean {
  if (it.category !== slot.category) return false;
  const diff = Math.abs(it.day - slot.day);
  const own = slot.duty.rotation.mandatory && slot.duty.rotation.avoidRepeatDays > 0 ? slot.duty.rotation.avoidRepeatDays : -1;
  const other = it.rotationMandatory && it.rotationDays > 0 ? it.rotationDays : -1;
  return diff <= Math.max(own, other);
}

export function weeklyLimitReached(items: Item[], slot: SlotCtx, max: number | null, ignoreUid?: string): boolean {
  if (max == null) return false;
  const days: number[] = [];
  for (const it of items) if (it.uid !== ignoreUid && Math.abs(it.day - slot.day) <= 6) days.push(it.day);
  if (days.length < max) return false;
  for (let start = slot.day - 6; start <= slot.day; start++) {
    let count = 1;
    for (const d of days) if (d >= start && d <= start + 6) count++;
    if (count > max) return true;
  }
  return false;
}

/**
 * Rules that depend on the soldier's current assignments. `ignoreUid` treats
 * one item as removed (used when moving or swapping it).
 */
export function checkDynamic(s: SoldierCtx, slot: SlotCtx, items: Item[] = s.items, ignoreUid?: string): ViolationCode | null {
  let rest = false;
  let rotation = false;
  for (const it of items) {
    if (it.uid === ignoreUid) continue;
    if (overlaps(it, slot)) return 'overlap';
    if (!rest && restShortfall(it, slot)) rest = true;
    if (!rotation && rotationClash(it, slot)) rotation = true;
  }
  if (rest) return 'rest';
  if (rotation) return 'rotation';
  if (weeklyLimitReached(items, slot, s.soldier.restrictions.maxPerWeek, ignoreUid)) return 'maxPerWeek';
  return null;
}

export function checkAll(s: SoldierCtx, slot: SlotCtx, opts: StaticOptions, items: Item[] = s.items, ignoreUid?: string): ViolationCode | null {
  return checkStatic(s, slot, opts) ?? checkDynamic(s, slot, items, ignoreUid);
}

const nonNull = <T,>(v: T | null): v is T => v !== null;

/** Every static rule the soldier breaks for the slot (not only the first). */
export function staticViolations(s: SoldierCtx, slot: SlotCtx, opts: StaticOptions): ViolationCode[] {
  return [
    checkActive(s),
    checkAvailability(s, slot),
    checkExit(s, slot, opts),
    checkEligibility(s, slot),
    checkQualifications(s, slot),
    checkRestrictions(s, slot),
    checkTemporaryRestriction(s, slot),
  ].filter(nonNull);
}

/** Every dynamic rule the soldier breaks, in the order overlap, rest, rotation, weekly limit. */
export function dynamicViolations(s: SoldierCtx, slot: SlotCtx, items: Item[] = s.items, ignoreUid?: string): ViolationCode[] {
  let overlap = false;
  let rest = false;
  let rotation = false;
  for (const it of items) {
    if (it.uid === ignoreUid) continue;
    if (overlaps(it, slot)) overlap = true;
    else if (restShortfall(it, slot)) rest = true;
    if (rotationClash(it, slot)) rotation = true;
  }
  const out: ViolationCode[] = [];
  if (overlap) out.push('overlap');
  if (rest) out.push('rest');
  if (rotation) out.push('rotation');
  if (weeklyLimitReached(items, slot, s.soldier.restrictions.maxPerWeek, ignoreUid)) out.push('maxPerWeek');
  return out;
}

export function allViolations(s: SoldierCtx, slot: SlotCtx, opts: StaticOptions, items: Item[] = s.items, ignoreUid?: string): ViolationCode[] {
  return [...staticViolations(s, slot, opts), ...dynamicViolations(s, slot, items, ignoreUid)];
}
