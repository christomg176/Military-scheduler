import { z } from 'zod';

/**
 * Domain schemas. These are the single source of truth for entity shapes:
 * TypeScript types are inferred from them, and they validate forms, imports
 * and backup restores.
 */

export const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Μη έγκυρη ημερομηνία (ΕΕΕΕ-ΜΜ-ΗΗ)');
export const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Μη έγκυρη ώρα (ΩΩ:ΛΛ)');
export const isoDateTime = z.string().min(1);
export const id = z.string().min(1);

const timestamps = {
  createdAt: isoDateTime,
  updatedAt: isoDateTime,
  /** Soft delete marker. Records are hidden from active lists but kept for history. */
  deletedAt: isoDateTime.nullable().default(null),
};

// ---------- Soldiers ----------

export const soldierStatus = z.enum(['active', 'inactive']);

export const soldierRestrictionsSchema = z.object({
  noNight: z.boolean().default(false),
  noWeekend: z.boolean().default(false),
  /** Maximum duties in any 7-day window; null = unlimited. */
  maxPerWeek: z.number().int().positive().nullable().default(null),
  /** 0 = Sunday … 6 = Saturday (JS convention). */
  blockedWeekdays: z.array(z.number().int().min(0).max(6)).default([]),
});

export const soldierSchema = z.object({
  id,
  fullName: z.string().trim().min(1, 'Το ονοματεπώνυμο είναι υποχρεωτικό'),
  militaryId: z.string().trim().default(''),
  rank: z.string().trim().default(''),
  specialty: z.string().trim().default(''),
  department: z.string().trim().default(''),
  status: soldierStatus.default('active'),
  notes: z.string().default(''),
  /** Empty array = eligible for every duty (subject to the duty's own rules). */
  eligibleDutyIds: z.array(id).default([]),
  excludedDutyIds: z.array(id).default([]),
  qualificationIds: z.array(id).default([]),
  restrictions: soldierRestrictionsSchema.default({
    noNight: false,
    noWeekend: false,
    maxPerWeek: null,
    blockedWeekdays: [],
  }),
  ...timestamps,
});

// ---------- Qualifications ----------

export const qualificationSchema = z.object({
  id,
  name: z.string().trim().min(1),
  description: z.string().default(''),
  ...timestamps,
});

// ---------- Duties ----------

export const recurrenceSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('daily') }),
  z.object({ kind: z.literal('weekdays'), days: z.array(z.number().int().min(0).max(6)).min(1) }),
  z.object({ kind: z.literal('once'), date: isoDate }),
]);

export const rotationSchema = z.object({
  /** Try not to give the same duty category to a soldier within this many days. */
  avoidRepeatDays: z.number().int().min(0).default(2),
  /** When true, the rotation window becomes a hard constraint. */
  mandatory: z.boolean().default(false),
});

export const dutySchema = z.object({
  id,
  name: z.string().trim().min(1, 'Το όνομα υπηρεσίας είναι υποχρεωτικό'),
  description: z.string().default(''),
  /** Rotation/statistics grouping, e.g. "Πύλη" for both "Πύλη Πρωί" and "Πύλη Βράδυ". */
  category: z.string().trim().default(''),
  color: z.string().default('#4f7a5f'),
  isDefault: z.boolean().default(false),
  isActive: z.boolean().default(true),
  requiredPersonnel: z.number().int().min(1).default(1),
  startTime: hhmm,
  /** If endTime <= startTime the duty ends on the next day. */
  endTime: hhmm,
  difficulty: z.number().int().min(1).max(5).default(3),
  importance: z.number().int().min(1).max(5).default(3),
  isNight: z.boolean().default(false),
  /** Counts as a weekend duty even on weekdays (Sat/Sun slots always count). */
  isWeekend: z.boolean().default(false),
  minRestBeforeHours: z.number().min(0).default(0),
  minRestAfterHours: z.number().min(0).default(0),
  /** Empty = all soldiers eligible. */
  eligibleSoldierIds: z.array(id).default([]),
  excludedSoldierIds: z.array(id).default([]),
  requiredQualificationIds: z.array(id).default([]),
  rotation: rotationSchema.default({ avoidRepeatDays: 2, mandatory: false }),
  recurrence: recurrenceSchema.default({ kind: 'daily' }),
  /** Set when this duty was created as a variation/duplicate of another. */
  parentId: id.nullable().default(null),
  /** Marks a duty saved as a reusable template. */
  isTemplate: z.boolean().default(false),
  notes: z.string().default(''),
  ...timestamps,
});

// ---------- Assignments ----------

export const assignmentSource = z.enum(['auto', 'manual', 'import', 'replacement']);

export const assignmentSchema = z.object({
  id,
  soldierId: id,
  dutyId: id,
  /** The calendar day the duty belongs to (its start day). */
  date: isoDate,
  /** Local date-times "YYYY-MM-DDTHH:mm". */
  start: z.string().min(16),
  end: z.string().min(16),
  isLocked: z.boolean().default(false),
  source: assignmentSource.default('manual'),
  notes: z.string().default(''),
  /** Snapshots so history stays readable after renames or deletions. */
  dutyNameSnapshot: z.string().default(''),
  soldierNameSnapshot: z.string().default(''),
  scheduleRunId: id.nullable().default(null),
  ...timestamps,
});

// ---------- Availability ----------

export const availabilityType = z.enum(['unavailable', 'leave', 'medical', 'absence', 'restricted', 'other']);

export const availabilitySchema = z.object({
  id,
  soldierId: id,
  startDate: isoDate,
  endDate: isoDate,
  type: availabilityType,
  reason: z.string().default(''),
  ...timestamps,
});

// ---------- Fairness & constraints ----------

export const fairnessCriterion = z.enum([
  'total',
  'difficult',
  'easy',
  'night',
  'weekend',
  'weekday',
  'rest',
  'rotation',
  'consecutiveHard',
  'history',
]);

export const fairnessSettingSchema = z.object({
  id: fairnessCriterion,
  weight: z.number().min(0).max(100),
  enabled: z.boolean(),
});

export const schedulingConstraintSchema = z.object({
  id,
  name: z.string().min(1),
  type: z.string().min(1),
  parameters: z.record(z.string(), z.unknown()).default({}),
  enabled: z.boolean().default(true),
  priority: z.number().int().default(0),
  ...timestamps,
});

// ---------- Replacements, exits, history ----------

export const replacementSchema = z.object({
  id,
  assignmentId: id,
  dutyId: id,
  date: isoDate,
  originalSoldierId: id,
  replacementSoldierId: id,
  reason: z.string().default(''),
  createdAt: isoDateTime,
});

/** exit = Εξοδούχος, stay = Αδειούχος (on leave that day: never on duty). */
export const exitStatus = z.enum(['exit', 'stay']);

export const exitRecordSchema = z.object({
  id,
  soldierId: id,
  date: isoDate,
  status: exitStatus,
  notes: z.string().default(''),
  ...timestamps,
});

export const schedulingHistorySchema = z.object({
  id,
  periodStart: isoDate,
  periodEnd: isoDate,
  generationDate: isoDateTime,
  algorithmVersion: z.string(),
  fairnessScore: z.number().nullable(),
  configurationSnapshot: z.unknown(),
  summary: z.string().default(''),
});

/**
 * A period marked as final ("Οριστικοποίηση"). Its days become read-only:
 * no edits, no regeneration. `lockedAssignmentIds` are the assignments this
 * finalization locked, so lifting it unlocks only those.
 */
export const finalizedPeriodSchema = z.object({
  id,
  startDate: isoDate,
  endDate: isoDate,
  finalizedAt: isoDateTime,
  lockedAssignmentIds: z.array(id).default([]),
  notes: z.string().default(''),
});

export const appSettingSchema = z.object({
  key: z.string().min(1),
  value: z.unknown(),
});

export const activityLogSchema = z.object({
  id: z.number().int().optional(),
  timestamp: isoDateTime,
  kind: z.string(),
  message: z.string(),
});

export type Soldier = z.infer<typeof soldierSchema>;
export type SoldierRestrictions = z.infer<typeof soldierRestrictionsSchema>;
export type Qualification = z.infer<typeof qualificationSchema>;
export type Recurrence = z.infer<typeof recurrenceSchema>;
export type Duty = z.infer<typeof dutySchema>;
export type Assignment = z.infer<typeof assignmentSchema>;
export type AssignmentSource = z.infer<typeof assignmentSource>;
export type Availability = z.infer<typeof availabilitySchema>;
export type AvailabilityType = z.infer<typeof availabilityType>;
export type FairnessCriterion = z.infer<typeof fairnessCriterion>;
export type FairnessSetting = z.infer<typeof fairnessSettingSchema>;
export type SchedulingConstraint = z.infer<typeof schedulingConstraintSchema>;
export type Replacement = z.infer<typeof replacementSchema>;
export type ExitStatus = z.infer<typeof exitStatus>;
export type ExitRecord = z.infer<typeof exitRecordSchema>;
export type SchedulingHistory = z.infer<typeof schedulingHistorySchema>;
export type FinalizedPeriod = z.infer<typeof finalizedPeriodSchema>;
export type AppSetting = z.infer<typeof appSettingSchema>;
export type ActivityLog = z.infer<typeof activityLogSchema>;

// ---------- Input schemas (what forms and imports submit) ----------

const systemFields = { id: true, createdAt: true, updatedAt: true, deletedAt: true } as const;

export const soldierInputSchema = soldierSchema.omit(systemFields).superRefine((s, ctx) => {
  const clash = s.eligibleDutyIds.filter((d) => s.excludedDutyIds.includes(d));
  if (clash.length) {
    ctx.addIssue({ code: 'custom', path: ['excludedDutyIds'], message: 'Μια υπηρεσία δεν μπορεί να είναι ταυτόχρονα επιτρεπτή και αποκλεισμένη.' });
  }
});

export const dutyInputSchema = dutySchema.omit(systemFields).superRefine((d, ctx) => {
  const clash = d.eligibleSoldierIds.filter((s) => d.excludedSoldierIds.includes(s));
  if (clash.length) {
    ctx.addIssue({ code: 'custom', path: ['excludedSoldierIds'], message: 'Ένας στρατιώτης δεν μπορεί να είναι ταυτόχρονα επιτρεπτός και αποκλεισμένος.' });
  }
});

export const qualificationInputSchema = qualificationSchema.omit(systemFields);

export const availabilityInputSchema = availabilitySchema.omit(systemFields).superRefine((a, ctx) => {
  if (a.endDate < a.startDate) ctx.addIssue({ code: 'custom', path: ['endDate'], message: 'Η λήξη πρέπει να είναι ίδια ή μετά την έναρξη.' });
});

export type SoldierInput = z.infer<typeof soldierInputSchema>;
export type DutyInput = z.infer<typeof dutyInputSchema>;
export type QualificationInput = z.infer<typeof qualificationInputSchema>;
export type AvailabilityInput = z.infer<typeof availabilityInputSchema>;

/** Maps Zod issues to { "field.path": "message" } for forms. First message per field wins. */
export function issuesToFieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join('.') || '_';
    if (!(key in out)) out[key] = issue.message;
  }
  return out;
}
