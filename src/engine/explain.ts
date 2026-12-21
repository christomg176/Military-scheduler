import { el } from '../i18n/el';
import { checkDynamic, checkStatic, VIOLATION_REASONS } from './constraints';
import { periodCounts, type PeriodCounts } from './fairness';
import { shortDate, type Model, type SlotCtx, type SoldierCtx } from './model';
import { DIFFICULT_MIN, EASY_MAX, type SoldierReport } from './types';
import type { AvailabilityType } from '../validation/schemas';

export const WEEKDAY_SHORT = ['Κυρ', 'Δευ', 'Τρι', 'Τετ', 'Πεμ', 'Παρ', 'Σαβ'];

type CountKey = 'total' | 'difficult' | 'easy' | 'night' | 'weekend';
const COUNT_KEYS: CountKey[] = ['total', 'difficult', 'easy', 'night', 'weekend'];

const slotIs: Record<CountKey, (s: { difficulty: number; isNight: boolean; isWeekend: boolean }) => boolean> = {
  total: () => true,
  difficult: (s) => s.difficulty >= DIFFICULT_MIN,
  easy: (s) => s.difficulty <= EASY_MAX,
  night: (s) => s.isNight,
  weekend: (s) => s.isWeekend,
};

/** The soldier as if never absent: separates "cannot do this kind" from "was away". */
function ignoringAbsence(s: SoldierCtx): SoldierCtx {
  return { ...s, blockedDays: new Map(), exitDays: new Set(), restrictedDays: new Set() };
}

function fmt(n: number): string {
  return n.toLocaleString('el-GR', { maximumFractionDigits: 1 });
}

/**
 * Fair-share expectations. Each criterion's actual total is shared among the
 * soldiers able to do that kind of duty, in proportion to available days.
 */
function expectations(model: Model, counts: PeriodCounts[]): Record<CountKey, number>[] {
  const opts = { exitBlocksDuty: model.input.options.exitBlocksDuty };
  const kindSlots = Object.fromEntries(COUNT_KEYS.map((key) => [key, model.slots.filter(slotIs[key])])) as Record<CountKey, SlotCtx[]>;
  const capable = model.soldiers.map((s, i) => {
    const always = ignoringAbsence(s);
    const out = {} as Record<CountKey, boolean>;
    for (const key of COUNT_KEYS) {
      out[key] = counts[i][key] > 0 || kindSlots[key].length === 0 || kindSlots[key].some((slot) => checkStatic(always, slot, opts) === null);
    }
    return out;
  });
  const result = model.soldiers.map(() => ({}) as Record<CountKey, number>);
  for (const key of COUNT_KEYS) {
    const actual = counts.reduce((sum, c) => sum + c[key], 0);
    const share = model.soldiers.reduce((sum, s, i) => sum + (capable[i][key] ? s.availableDays : 0), 0);
    model.soldiers.forEach((s, i) => {
      result[i][key] = capable[i][key] && share > 0 ? (actual * s.availableDays) / share : 0;
    });
  }
  return result;
}

/** Distance from the fair share beyond unavoidable rounding: floor(E) and ceil(E) are both fair. */
export function excess(actual: number, expected: number): number {
  const lo = Math.floor(expected + 1e-9);
  const hi = Math.ceil(expected - 1e-9);
  return actual < lo ? lo - actual : actual > hi ? actual - hi : 0;
}

/** 0–100: weighted relative deviation from the fair share. */
export function soldierScore(model: Model, c: PeriodCounts, e: Record<CountKey, number>): number {
  let wSum = 0;
  let dev = 0;
  for (const key of COUNT_KEYS) {
    const w = model.weights[key] || 0;
    wSum += w;
    dev += (w * excess(c[key], e[key])) / Math.max(1, e[key]);
  }
  // All count criteria disabled: score the total only.
  const relative = wSum === 0 ? excess(c.total, e.total) / Math.max(1, e.total) : dev / wSum;
  return Math.round(100 * (1 - Math.min(1, relative)));
}

function unavailabilityText(model: Model, s: SoldierCtx): string[] {
  const out: string[] = [];
  const byType = new Map<AvailabilityType, number>();
  let exitDays = 0;
  let stayDays = 0;
  for (let d = model.firstDay; d <= model.lastDay; d++) {
    const t = s.blockedDays.get(d);
    if (t) byType.set(t, (byType.get(t) ?? 0) + 1);
    else if (s.exitDays.has(d)) exitDays++;
    if (s.stayDays.has(d)) stayDays++;
  }
  if (byType.size) {
    const total = [...byType.values()].reduce((a, b) => a + b, 0);
    const kinds = [...byType].map(([t, n]) => `${el.availability[t].toLocaleLowerCase('el')} ${n}`).join(', ');
    out.push(`Μη διαθέσιμος ${total} από ${model.periodDays} ημέρες (${kinds}): αναλογικά λιγότερες υπηρεσίες.`);
  }
  if (exitDays && model.input.options.exitBlocksDuty) out.push(`Εξοδούχος ${exitDays} ${exitDays === 1 ? 'ημέρα' : 'ημέρες'}: χωρίς υπηρεσία εκείνες τις ημέρες.`);
  if (stayDays && model.input.options.preferStayForDuty) out.push(`Μαδιούχος ${stayDays} ${stayDays === 1 ? 'ημέρα' : 'ημέρες'}: προτιμάται για υπηρεσίες εκείνες τις ημέρες.`);
  return out;
}

export function buildSoldierReports(model: Model): SoldierReport[] {
  const counts = model.soldiers.map((s) => periodCounts(s));
  const exp = expectations(model, counts);
  const lookback = model.input.options.lookbackDays;
  const meanHistory = model.soldiers.reduce((sum, s) => sum + s.historyCount, 0) / Math.max(1, model.soldiers.length);
  const opts = { exitBlocksDuty: model.input.options.exitBlocksDuty };
  const scheduledDuties = [...new Set(model.slots.map((s) => s.dutyId))];

  return model.soldiers.map((s, i) => {
    const c = counts[i];
    const e = exp[i];
    const r = s.soldier.restrictions;
    const explanations: string[] = [...unavailabilityText(model, s)];

    if (lookback > 0 && model.soldiers.length > 1) {
      if (s.historyCount >= meanHistory * 1.25 && s.historyCount - meanHistory >= 1) {
        explanations.push(`Υψηλό ιστορικό φορτίο: ${s.historyCount} υπηρεσίες τις τελευταίες ${lookback} ημέρες (μέσος όρος ${fmt(meanHistory)}).`);
      } else if (s.historyCount <= meanHistory * 0.75 && meanHistory - s.historyCount >= 1) {
        explanations.push(`Χαμηλό ιστορικό φορτίο: ${s.historyCount} υπηρεσίες τις τελευταίες ${lookback} ημέρες (μέσος όρος ${fmt(meanHistory)}).`);
      }
    }
    if (r.noNight) explanations.push('Δεν εκτελεί νυχτερινές υπηρεσίες.');
    if (r.noWeekend) explanations.push('Δεν εκτελεί υπηρεσίες Σαββατοκύριακου.');
    if (r.blockedWeekdays.length) explanations.push(`Αποκλεισμένες ημέρες: ${[...r.blockedWeekdays].sort().map((d) => WEEKDAY_SHORT[d]).join(', ')}.`);
    if (r.maxPerWeek != null) explanations.push(`Έως ${r.maxPerWeek} υπηρεσίες ανά εβδομάδα.`);
    if (!s.soldier.active) explanations.push('Ανενεργός: δεν λαμβάνει νέες υπηρεσίες.');

    if (scheduledDuties.length > 1) {
      const always = ignoringAbsence(s);
      const eligible = scheduledDuties.filter((dutyId) => model.slots.some((slot) => slot.dutyId === dutyId && checkStatic(always, slot, opts) === null)).length;
      if (eligible < scheduledDuties.length) explanations.push(`Επιλέξιμος για ${eligible} από ${scheduledDuties.length} υπηρεσίες.`);
    }
    if (c.fixed > 0) explanations.push(`${c.fixed} ${c.fixed === 1 ? 'υπάρχουσα ανάθεση διατηρήθηκε' : 'υπάρχουσες αναθέσεις διατηρήθηκαν'}.`);

    const diff = c.total - e.total;
    if (model.soldiers.length > 1) {
      if (Math.abs(diff) >= 1) {
        explanations.push(`${diff > 0 ? 'Περισσότερες' : 'Λιγότερες'} υπηρεσίες από το δίκαιο μερίδιο (${c.total} έναντι ~${fmt(e.total)}).`);
      } else {
        explanations.push(`Εντός δίκαιου μεριδίου (~${fmt(e.total)} υπηρεσίες).`);
      }
    }

    return {
      soldierId: s.soldier.id,
      name: s.soldier.name,
      total: c.total,
      difficult: c.difficult,
      easy: c.easy,
      night: c.night,
      weekend: c.weekend,
      hours: Math.round(c.hours * 10) / 10,
      fixed: c.fixed,
      periodDays: model.periodDays,
      availableDays: s.availableDays,
      historyCount: s.historyCount,
      expectedTotal: Math.round(e.total * 10) / 10,
      score: soldierScore(model, c, e),
      explanations,
    };
  });
}

/** Existing assignments that already break a hard rule. They are kept, never dropped. */
export function fixedConflicts(model: Model): string[] {
  const opts = { exitBlocksDuty: model.input.options.exitBlocksDuty };
  const out: string[] = [];
  for (const s of model.soldiers) {
    for (const it of s.items) {
      if (it.kind !== 'fixed' || it.slotIndex < 0) continue;
      const slot = model.slots[it.slotIndex];
      const v = checkStatic(s, slot, opts) ?? checkDynamic(s, slot, s.items, it.uid);
      if (v) {
        out.push(`${it.locked ? 'Κλειδωμένη' : 'Υπάρχουσα'} ανάθεση ${s.soldier.name} – ${slot.dutyName} ${shortDate(slot.date)}: ${VIOLATION_REASONS[v]}.`);
      }
    }
  }
  return out;
}
