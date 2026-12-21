import { logActivity } from '../activity';
import { db as defaultDb, type SchedulerDB } from '../schema';
import { ValidationError } from '../../lib/errors';
import { newId, nowIso } from '../../lib/ids';
import { issuesToFieldErrors, qualificationInputSchema, type Qualification } from '../../validation/schemas';

function validate(input: unknown) {
  const r = qualificationInputSchema.safeParse(input);
  if (!r.success) throw new ValidationError(issuesToFieldErrors(r.error));
  return r.data;
}

async function assertUniqueName(name: string, exceptId: string | null, database: SchedulerDB) {
  const clash = await database.qualifications
    .filter((q) => !q.deletedAt && q.id !== exceptId && q.name.toLocaleLowerCase('el') === name.toLocaleLowerCase('el'))
    .first();
  if (clash) throw new ValidationError({ name: 'Υπάρχει ήδη προσόν με αυτό το όνομα.' });
}

export async function createQualification(input: unknown, database: SchedulerDB = defaultDb): Promise<Qualification> {
  const data = validate(input);
  await assertUniqueName(data.name, null, database);
  const now = nowIso();
  const q: Qualification = { ...data, id: newId(), createdAt: now, updatedAt: now, deletedAt: null };
  await database.qualifications.add(q);
  await logActivity('soldier', `Νέο προσόν: ${q.name}`, database);
  return q;
}

export async function updateQualification(id: string, input: unknown, database: SchedulerDB = defaultDb): Promise<void> {
  const data = validate(input);
  await assertUniqueName(data.name, id, database);
  await database.qualifications.update(id, { ...data, updatedAt: nowIso() });
}

export async function deleteQualification(id: string, database: SchedulerDB = defaultDb): Promise<void> {
  const q = await database.qualifications.get(id);
  if (!q) return;
  await database.qualifications.update(id, { deletedAt: nowIso(), updatedAt: nowIso() });
  await logActivity('soldier', `Διαγραφή προσόντος: ${q.name}`, database);
}
