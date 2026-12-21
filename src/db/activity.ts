import { nowIso } from '../lib/ids';
import { db as defaultDb, type SchedulerDB } from './schema';

export type ActivityKind = 'backup' | 'restore' | 'clear' | 'soldier' | 'duty' | 'schedule' | 'import' | 'export' | 'replacement' | 'availability' | 'exit';

export async function logActivity(kind: ActivityKind, message: string, database: SchedulerDB = defaultDb): Promise<void> {
  await database.activityLog.add({ timestamp: nowIso(), kind, message });
}
