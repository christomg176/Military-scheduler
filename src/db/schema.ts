import Dexie, { type EntityTable, type Table } from 'dexie';
import type {
  ActivityLog,
  AppSetting,
  Assignment,
  Availability,
  Duty,
  ExitRecord,
  FairnessSetting,
  Qualification,
  Replacement,
  SchedulingConstraint,
  SchedulingHistory,
  Soldier,
} from '../validation/schemas';
import { seedDatabase } from './seed';

export const DB_NAME = 'military-scheduler';

/**
 * Current schema version. Every change to stores must add a new `version(n)`
 * block below (never edit an old one) with an `.upgrade()` if data must move.
 */
export const DB_SCHEMA_VERSION = 1;

export class SchedulerDB extends Dexie {
  soldiers!: EntityTable<Soldier, 'id'>;
  qualifications!: EntityTable<Qualification, 'id'>;
  duties!: EntityTable<Duty, 'id'>;
  assignments!: EntityTable<Assignment, 'id'>;
  availability!: EntityTable<Availability, 'id'>;
  fairnessSettings!: EntityTable<FairnessSetting, 'id'>;
  schedulingConstraints!: EntityTable<SchedulingConstraint, 'id'>;
  replacements!: EntityTable<Replacement, 'id'>;
  exitRecords!: EntityTable<ExitRecord, 'id'>;
  schedulingHistory!: EntityTable<SchedulingHistory, 'id'>;
  appSettings!: Table<AppSetting, string>;
  activityLog!: EntityTable<ActivityLog, 'id'>;

  constructor(name = DB_NAME) {
    super(name);

    // Booleans are not indexable in IndexedDB, so they are filtered in memory.
    this.version(1).stores({
      soldiers: 'id, fullName, status, department',
      qualifications: 'id, name',
      duties: 'id, name, category',
      assignments: 'id, date, soldierId, dutyId, [date+dutyId], [soldierId+date]',
      availability: 'id, soldierId, startDate, endDate',
      fairnessSettings: 'id',
      schedulingConstraints: 'id, type',
      replacements: 'id, assignmentId, date, createdAt',
      exitRecords: 'id, date, soldierId, status, [date+status], [soldierId+date]',
      schedulingHistory: 'id, generationDate',
      appSettings: 'key',
      activityLog: '++id, timestamp',
    });

    this.on('populate', (tx) => seedDatabase(tx));
  }
}

/** Table names, in a stable order, used by backup/restore and clear-all. */
export const TABLE_NAMES = [
  'soldiers',
  'qualifications',
  'duties',
  'assignments',
  'availability',
  'fairnessSettings',
  'schedulingConstraints',
  'replacements',
  'exitRecords',
  'schedulingHistory',
  'appSettings',
  'activityLog',
] as const;

export type TableName = (typeof TABLE_NAMES)[number];

export const db = new SchedulerDB();
