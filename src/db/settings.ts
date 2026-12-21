import { db as defaultDb, type SchedulerDB } from './schema';

export async function getSetting<T>(key: string, fallback: T, database: SchedulerDB = defaultDb): Promise<T> {
  const row = await database.appSettings.get(key);
  return row === undefined ? fallback : (row.value as T);
}

export async function setSetting(key: string, value: unknown, database: SchedulerDB = defaultDb): Promise<void> {
  await database.appSettings.put({ key, value });
}
