import { checkDynamic, checkStatic, VIOLATION_LABELS, type ViolationCode } from './constraints';
import { shortDate, type Model, type SlotCtx } from './model';
import type { ReasonCount, UnfilledSlot } from './types';

/** Pre-pass: for each slot, the pool soldiers that pass every static rule. */
export function computeCandidates(model: Model): void {
  const opts = { exitBlocksDuty: model.input.options.exitBlocksDuty };
  for (const slot of model.slots) {
    slot.candidates = [];
    for (const s of model.soldiers) if (checkStatic(s, slot, opts) === null) slot.candidates.push(s.index);
  }
}

/** Soldiers currently holding a position in the slot (pool soldiers only). */
export function holders(model: Model, slot: SlotCtx): Set<string> {
  const out = new Set<string>();
  for (const s of model.soldiers) if (s.items.some((it) => it.slotIndex === slot.index)) out.add(s.soldier.id);
  return out;
}

/** Why each pool soldier cannot take (another position in) the slot now. */
export function explainSlot(model: Model, slot: SlotCtx): { available: number; reasons: ReasonCount[] } {
  const opts = { exitBlocksDuty: model.input.options.exitBlocksDuty };
  const inSlot = holders(model, slot);
  const counts = new Map<ViolationCode | 'sameSlot', number>();
  let available = 0;
  for (const s of model.soldiers) {
    if (inSlot.has(s.soldier.id)) {
      counts.set('sameSlot', (counts.get('sameSlot') ?? 0) + 1);
      continue;
    }
    const v = checkStatic(s, slot, opts) ?? checkDynamic(s, slot);
    if (v === null) available++;
    else counts.set(v, (counts.get(v) ?? 0) + 1);
  }
  const reasons = [...counts]
    .map(([code, count]) => ({ code, label: code === 'sameSlot' ? 'ήδη σε αυτή την υπηρεσία' : VIOLATION_LABELS[code], count }))
    .sort((a, b) => b.count - a.count || a.code.localeCompare(b.code));
  return { available, reasons };
}

/** Filled positions per slot index: existing assignments plus new ones. */
export function filledCounts(model: Model): number[] {
  const out = model.slots.map((s) => s.fixedCount);
  for (const s of model.soldiers) for (const it of s.items) if (it.kind === 'new' && it.slotIndex >= 0) out[it.slotIndex]++;
  return out;
}

export function formatUnfilled(slot: SlotCtx, filled: number, available: number, reasons: ReasonCount[], poolSize: number): string {
  const head = `${slot.dutyName} ${shortDate(slot.date)}: απαιτούνται ${slot.required}, καλύφθηκαν ${filled}`;
  if (poolSize === 0) return `${head} — δεν επιλέχθηκαν στρατιώτες.`;
  const parts = reasons.map((r) => `${r.label}: ${r.count}`);
  if (available > 0) parts.unshift(`διαθέσιμοι: ${available}`);
  return parts.length ? `${head} — ${parts.join(', ')}.` : `${head}.`;
}

export function collectUnfilled(model: Model): UnfilledSlot[] {
  const out: UnfilledSlot[] = [];
  const filledBySlot = filledCounts(model);
  for (const slot of model.slots) {
    const filled = filledBySlot[slot.index];
    if (filled >= slot.required) continue;
    const { available, reasons } = explainSlot(model, slot);
    out.push({
      slotKey: slot.key,
      dutyId: slot.dutyId,
      dutyName: slot.dutyName,
      date: slot.date,
      start: slot.start,
      end: slot.end,
      required: slot.required,
      filled,
      available,
      reasons,
      message: formatUnfilled(slot, filled, available, reasons, model.soldiers.length),
    });
  }
  return out;
}
