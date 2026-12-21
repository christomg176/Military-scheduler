import type { EngineDuty, EngineInput, EngineResult } from '../types';

/**
 * Independent checker for engine output. Deliberately written without any
 * engine code (own time maths, own loops) so a bug in the engine's constraint
 * module cannot hide itself. Returns human-readable violations.
 */

interface Occ {
  key: string;
  soldierId: string;
  dutyId: string;
  date: string;
  start: number;
  end: number;
  isNew: boolean;
}

const minutes = (dt: string) => Date.parse(`${dt}:00Z`) / 60000;
const dayIndex = (date: string) => Date.parse(`${date}T00:00:00Z`) / 86400000;
const isoOfDay = (d: number) => new Date(d * 86400000).toISOString().slice(0, 10);
const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();

function touchedDates(o: Occ): string[] {
  const out: string[] = [];
  for (let d = Math.floor(o.start / 1440); d <= Math.floor((o.end - 1) / 1440); d++) out.push(isoOfDay(d));
  return out;
}

function occursOn(d: EngineDuty, date: string): boolean {
  const r = d.recurrence;
  if (r.kind === 'daily') return true;
  if (r.kind === 'weekdays') return r.days.includes(weekday(date));
  return r.date === date;
}

export function validateSchedule(input: EngineInput, result: EngineResult): string[] {
  const errors: string[] = [];
  const duties = new Map(input.duties.map((d) => [d.id, d]));
  const soldiers = new Map(input.soldiers.map((s) => [s.id, s]));
  const occ: Occ[] = [];
  for (const e of input.existing) {
    let end = minutes(e.end);
    while (end <= minutes(e.start)) end += 1440;
    occ.push({ key: `x${e.id}`, soldierId: e.soldierId, dutyId: e.dutyId, date: e.date, start: minutes(e.start), end, isNew: false });
  }
  result.assignments.forEach((a, i) => occ.push({ key: `n${i}`, soldierId: a.soldierId, dutyId: a.dutyId, date: a.date, start: minutes(a.start), end: minutes(a.end), isNew: true }));

  const category = (dutyId: string) => {
    const d = duties.get(dutyId);
    return d ? d.category || d.name : dutyId;
  };

  for (const o of occ.filter((x) => x.isNew)) {
    const tag = `${o.soldierId} ${o.dutyId} ${o.date}`;
    const s = soldiers.get(o.soldierId);
    const d = duties.get(o.dutyId);
    if (!s || !d) {
      errors.push(`${tag}: unknown soldier or duty`);
      continue;
    }
    if (!input.dutyIds.includes(d.id) || !d.isActive || d.deletedAt || d.isTemplate) errors.push(`${tag}: duty not schedulable`);
    if (o.date < input.startDate || o.date > input.endDate) errors.push(`${tag}: outside period`);
    if (!occursOn(d, o.date)) errors.push(`${tag}: duty does not occur that day`);
    if (!s.active) errors.push(`${tag}: inactive soldier`);
    const dates = touchedDates(o);
    for (const av of input.availability.filter((x) => x.soldierId === s.id)) {
      const hit = dates.some((dt) => dt >= av.startDate && dt <= av.endDate);
      if (!hit) continue;
      if (av.type !== 'restricted') errors.push(`${tag}: soldier unavailable (${av.type})`);
      else if (d.isNight || d.difficulty >= 4) errors.push(`${tag}: restricted soldier on night/difficult duty`);
    }
    if (input.options.exitBlocksDuty && input.exits.some((x) => x.soldierId === s.id && x.status === 'exit' && dates.includes(x.date))) errors.push(`${tag}: exit day`);
    if (input.exits.some((x) => x.soldierId === s.id && x.status === 'stay' && dates.includes(x.date))) errors.push(`${tag}: Αδειούχος day`);
    if (s.excludedDutyIds.includes(d.id) || d.excludedSoldierIds.includes(s.id)) errors.push(`${tag}: excluded`);
    if (s.eligibleDutyIds.length && !s.eligibleDutyIds.includes(d.id)) errors.push(`${tag}: soldier not eligible`);
    if (d.eligibleSoldierIds.length && !d.eligibleSoldierIds.includes(s.id)) errors.push(`${tag}: duty does not allow soldier`);
    for (const q of d.requiredQualificationIds) if (!s.qualificationIds.includes(q)) errors.push(`${tag}: missing qualification ${q}`);
    const wd = weekday(o.date);
    if (s.restrictions.noNight && d.isNight) errors.push(`${tag}: night restriction`);
    if (s.restrictions.noWeekend && (d.isWeekend || wd === 0 || wd === 6)) errors.push(`${tag}: weekend restriction`);
    if (s.restrictions.blockedWeekdays.includes(wd)) errors.push(`${tag}: blocked weekday`);

    for (const other of occ) {
      if (other === o || other.soldierId !== s.id) continue;
      if (o.start < other.end && other.start < o.end) errors.push(`${tag}: overlaps ${other.dutyId} ${other.date}`);
      const od = duties.get(other.dutyId);
      const otherRestAfter = (od?.minRestAfterHours ?? 0) * 60;
      const otherRestBefore = (od?.minRestBeforeHours ?? 0) * 60;
      if (other.end <= o.start && o.start - other.end < Math.max(otherRestAfter, d.minRestBeforeHours * 60)) errors.push(`${tag}: too little rest after ${other.dutyId} ${other.date}`);
      if (o.end <= other.start && other.start - o.end < Math.max(d.minRestAfterHours * 60, otherRestBefore)) errors.push(`${tag}: too little rest before ${other.dutyId} ${other.date}`);
      if (category(other.dutyId) === category(d.id)) {
        const gap = Math.abs(dayIndex(other.date) - dayIndex(o.date));
        const a = d.rotation.mandatory && d.rotation.avoidRepeatDays > 0 ? d.rotation.avoidRepeatDays : -1;
        const b = od && od.rotation.mandatory && od.rotation.avoidRepeatDays > 0 ? od.rotation.avoidRepeatDays : -1;
        if (gap <= Math.max(a, b)) errors.push(`${tag}: mandatory rotation broken by ${other.dutyId} ${other.date}`);
      }
    }
    const max = s.restrictions.maxPerWeek;
    if (max != null) {
      const mine = occ.filter((x) => x.soldierId === s.id).map((x) => dayIndex(x.date));
      const day = dayIndex(o.date);
      for (let from = day - 6; from <= day; from++) {
        const n = mine.filter((x) => x >= from && x <= from + 6).length;
        if (n > max) errors.push(`${tag}: ${n} duties in the 7 days from ${isoOfDay(from)} (max ${max})`);
      }
    }
  }

  // Slot head-count: new assignments never push a slot over its requirement.
  const bySlot = new Map<string, { total: number; fresh: number }>();
  for (const o of occ) {
    if (o.date < input.startDate || o.date > input.endDate) continue;
    const k = `${o.dutyId}|${o.date}`;
    const v = bySlot.get(k) ?? { total: 0, fresh: 0 };
    v.total++;
    if (o.isNew) v.fresh++;
    bySlot.set(k, v);
  }
  for (const [k, v] of bySlot) {
    const d = duties.get(k.split('|')[0]);
    if (d && v.fresh > 0 && v.total > d.requiredPersonnel) errors.push(`${k}: ${v.total} assigned, ${d.requiredPersonnel} required`);
  }
  return errors;
}
