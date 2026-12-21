import { z } from 'zod';
import { nowIso } from '../lib/ids';
import {
  activityLogSchema,
  appSettingSchema,
  assignmentSchema,
  availabilitySchema,
  dutySchema,
  exitRecordSchema,
  fairnessSettingSchema,
  finalizedPeriodSchema,
  qualificationSchema,
  replacementSchema,
  schedulingConstraintSchema,
  schedulingHistorySchema,
  soldierSchema,
} from '../validation/schemas';
import { DB_SCHEMA_VERSION, TABLE_NAMES, type SchedulerDB, type TableName } from './schema';

export const BACKUP_FORMAT = 'military-scheduler-backup';

const rowSchemas: Record<TableName, z.ZodType> = {
  soldiers: soldierSchema,
  qualifications: qualificationSchema,
  duties: dutySchema,
  assignments: assignmentSchema,
  availability: availabilitySchema,
  fairnessSettings: fairnessSettingSchema,
  schedulingConstraints: schedulingConstraintSchema,
  replacements: replacementSchema,
  exitRecords: exitRecordSchema,
  schedulingHistory: schedulingHistorySchema,
  appSettings: appSettingSchema,
  activityLog: activityLogSchema,
  finalizedPeriods: finalizedPeriodSchema,
};

const envelopeSchema = z.object({
  format: z.literal(BACKUP_FORMAT),
  schemaVersion: z.number().int().positive(),
  exportedAt: z.string(),
  data: z.record(z.string(), z.array(z.unknown())),
});

export interface Backup {
  format: typeof BACKUP_FORMAT;
  schemaVersion: number;
  exportedAt: string;
  data: Record<TableName, unknown[]>;
}

export type TableCounts = Record<TableName, number>;

export async function exportBackup(database: SchedulerDB): Promise<Backup> {
  const data = {} as Record<TableName, unknown[]>;
  await database.transaction('r', TABLE_NAMES.map((t) => database.table(t)), async () => {
    for (const t of TABLE_NAMES) data[t] = await database.table(t).toArray();
  });
  return { format: BACKUP_FORMAT, schemaVersion: DB_SCHEMA_VERSION, exportedAt: nowIso(), data };
}

export function backupFileName(date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `backup-programma-ypiresion-${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}-${p(date.getHours())}${p(date.getMinutes())}.json`;
}

export type ParseResult =
  | { ok: true; backup: Backup; counts: TableCounts }
  | { ok: false; errors: string[] };

/** Validates a parsed JSON value as a backup. Nothing is written. */
export function parseBackup(raw: unknown): ParseResult {
  const env = envelopeSchema.safeParse(raw);
  if (!env.success) {
    return { ok: false, errors: ['Το αρχείο δεν είναι έγκυρο αντίγραφο ασφαλείας αυτής της εφαρμογής.'] };
  }
  if (env.data.schemaVersion > DB_SCHEMA_VERSION) {
    return {
      ok: false,
      errors: [
        `Το αντίγραφο δημιουργήθηκε από νεότερη έκδοση (σχήμα ${env.data.schemaVersion}). Ενημερώστε την εφαρμογή πρώτα.`,
      ],
    };
  }

  const errors: string[] = [];
  const data = {} as Record<TableName, unknown[]>;
  const counts = {} as TableCounts;

  for (const t of TABLE_NAMES) {
    const rows = env.data.data[t] ?? [];
    const parsed: unknown[] = [];
    rows.forEach((row, i) => {
      const r = rowSchemas[t].safeParse(row);
      if (r.success) parsed.push(r.data);
      else if (errors.length < 20) {
        const issue = r.error.issues[0];
        errors.push(`${t} #${i + 1}: ${issue.path.join('.') || '(εγγραφή)'} — ${issue.message}`);
      }
    });
    data[t] = parsed;
    counts[t] = parsed.length;
  }

  if (errors.length) return { ok: false, errors };
  return {
    ok: true,
    backup: { format: BACKUP_FORMAT, schemaVersion: env.data.schemaVersion, exportedAt: env.data.exportedAt, data },
    counts,
  };
}

/** Replaces ALL local data with the backup, atomically. */
export async function restoreBackup(database: SchedulerDB, backup: Backup): Promise<void> {
  await database.transaction('rw', TABLE_NAMES.map((t) => database.table(t)), async () => {
    for (const t of TABLE_NAMES) {
      const table = database.table(t);
      await table.clear();
      if (backup.data[t]?.length) await table.bulkAdd(backup.data[t]);
    }
  });
}

/** Deletes every record and re-creates the database with the default seed. */
export async function clearAllData(database: SchedulerDB): Promise<void> {
  await database.delete();
  await database.open();
}
