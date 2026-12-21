import { SchedulerDB } from '../db/schema';

let counter = 0;

/** A fresh, isolated database per test (fake-indexeddb). */
export async function freshDb(): Promise<SchedulerDB> {
  counter += 1;
  const database = new SchedulerDB(`test-db-${counter}-${Math.random().toString(36).slice(2)}`);
  await database.open();
  return database;
}
