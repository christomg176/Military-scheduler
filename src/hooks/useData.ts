import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/schema';
import { todayIso } from '../lib/dates';
import type { Availability } from '../validation/schemas';

/** All soldiers including soft-deleted (pages filter as needed). `undefined` while loading. */
export function useAllSoldiers() {
  return useLiveQuery(() => db.soldiers.orderBy('fullName').toArray(), []);
}

export function useAllDuties() {
  return useLiveQuery(() => db.duties.orderBy('name').toArray(), []);
}

export function useQualifications() {
  return useLiveQuery(() => db.qualifications.orderBy('name').filter((q) => !q.deletedAt).toArray(), []);
}

/** Availability record active today per soldier (the most restrictive one wins). */
export function useTodayAvailability() {
  const today = todayIso();
  return useLiveQuery(async () => {
    const rows = await db.availability.where('startDate').belowOrEqual(today).filter((a) => a.endDate >= today && !a.deletedAt).toArray();
    const map = new Map<string, Availability>();
    for (const r of rows) {
      const prev = map.get(r.soldierId);
      if (!prev || prev.type === 'restricted') map.set(r.soldierId, r);
    }
    return map;
  }, [today]);
}
