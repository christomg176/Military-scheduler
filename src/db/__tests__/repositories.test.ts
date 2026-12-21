import { describe, expect, it } from 'vitest';
import { ValidationError } from '../../lib/errors';
import { expandSlots } from '../../engine/slots';
import { freshDb } from '../../test/db';
import { makeAssignment } from '../../test/factories';
import {
  createDuty,
  createFromTemplate,
  deleteDuty,
  describeRecurrence,
  duplicateDuty,
  emptyDutyInput,
  restoreDefaultLibrary,
  restoreDuty,
  saveAsTemplate,
  setDutyActive,
  updateDuty,
} from '../repositories/duties';
import { createQualification, deleteQualification } from '../repositories/qualifications';
import { createSoldier, deleteSoldier, emptySoldierInput, rankOrder, restoreSoldier, setSoldierStatus, updateSoldier } from '../repositories/soldiers';

describe('soldier repository', () => {
  it('creates, edits, deactivates, deletes and restores a soldier', async () => {
    const db = await freshDb();
    const s = await createSoldier({ ...emptySoldierInput(), fullName: '  Γεωργίου Γιάννης ', rank: 'Δεκανέας' }, db);
    expect(s.fullName).toBe('Γεωργίου Γιάννης');
    expect(s.status).toBe('active');

    await updateSoldier(s.id, { ...emptySoldierInput(), fullName: 'Γεωργίου Ιωάννης', department: 'Β Διμοιρία' }, db);
    expect((await db.soldiers.get(s.id))!.department).toBe('Β Διμοιρία');

    await setSoldierStatus(s.id, 'inactive', db);
    expect((await db.soldiers.get(s.id))!.status).toBe('inactive');

    await deleteSoldier(s.id, db);
    expect((await db.soldiers.get(s.id))!.deletedAt).not.toBeNull();
    await restoreSoldier(s.id, db);
    expect((await db.soldiers.get(s.id))!.deletedAt).toBeNull();
    expect(await db.activityLog.count()).toBe(5);
  });

  it('rejects an empty name and contradictory duty rules', async () => {
    const db = await freshDb();
    await expect(createSoldier({ ...emptySoldierInput(), fullName: '' }, db)).rejects.toBeInstanceOf(ValidationError);
    try {
      await createSoldier({ ...emptySoldierInput(), fullName: 'Α', eligibleDutyIds: ['d1'], excludedDutyIds: ['d1'] }, db);
      expect.unreachable();
    } catch (e) {
      expect((e as ValidationError).fieldErrors.excludedDutyIds).toBeDefined();
    }
    expect(await db.soldiers.count()).toBe(0);
  });

  it('keeps assignment history when a soldier is deleted', async () => {
    const db = await freshDb();
    const s = await createSoldier({ ...emptySoldierInput(), fullName: 'Ιστορικός Στρατιώτης' }, db);
    const d = await createDuty({ ...emptyDutyInput(), name: 'Πύλη' }, db);
    await db.assignments.add(makeAssignment(s, d, '2026-01-05'));
    await deleteSoldier(s.id, db);
    await deleteDuty(d.id, db);
    expect(await db.assignments.where('soldierId').equals(s.id).count()).toBe(1);
  });

  it('orders ranks by seniority, unknown ranks last', () => {
    expect(rankOrder('Στρατιώτης')).toBeLessThan(rankOrder('Λοχίας'));
    expect(rankOrder('Κάτι άλλο')).toBeGreaterThan(rankOrder('Λοχαγός'));
  });
});

describe('duty repository', () => {
  it('creates an unlimited number of custom duties', async () => {
    const db = await freshDb();
    for (let i = 1; i <= 60; i++) await createDuty({ ...emptyDutyInput(), name: `Ειδική Υπηρεσία ${i}` }, db);
    const custom = await db.duties.filter((d) => !d.isDefault).count();
    expect(custom).toBe(60);
  });

  it('validates times and ranges', async () => {
    const db = await freshDb();
    await expect(createDuty({ ...emptyDutyInput(), name: 'Χ', startTime: '25:00' }, db)).rejects.toBeInstanceOf(ValidationError);
    await expect(createDuty({ ...emptyDutyInput(), name: 'Χ', requiredPersonnel: 0 }, db)).rejects.toBeInstanceOf(ValidationError);
    await expect(createDuty({ ...emptyDutyInput(), name: 'Χ', difficulty: 9 }, db)).rejects.toBeInstanceOf(ValidationError);
    await expect(
      createDuty({ ...emptyDutyInput(), name: 'Χ', eligibleSoldierIds: ['s'], excludedSoldierIds: ['s'] }, db),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it('edits and renames a default duty without turning it into a custom one', async () => {
    const db = await freshDb();
    const gate = (await db.duties.filter((d) => d.name === 'Πύλη').first())!;
    await updateDuty(gate.id, { ...gate, name: 'Πύλη Κεντρική', requiredPersonnel: 3, isDefault: false }, db);
    const after = (await db.duties.get(gate.id))!;
    expect(after).toMatchObject({ name: 'Πύλη Κεντρική', requiredPersonnel: 3, isDefault: true });
  });

  it('duplicates a duty as an independent custom variation', async () => {
    const db = await freshDb();
    const gate = (await db.duties.filter((d) => d.name === 'Πύλη').first())!;
    const evening = await duplicateDuty(gate.id, { name: 'Πύλη Βράδυ', startTime: '20:00', endTime: '08:00' }, db);
    expect(evening).toMatchObject({ name: 'Πύλη Βράδυ', isDefault: false, parentId: gate.id, category: 'Πύλη', startTime: '20:00' });
    expect((await db.duties.get(gate.id))!.startTime).toBe('08:00');
  });

  it('templates are never scheduled, and duties created from them are', async () => {
    const db = await freshDb();
    const d = await createDuty({ ...emptyDutyInput(), name: 'Περίπολο 1η Βάρδια' }, db);
    const tpl = await saveAsTemplate(d.id, undefined, db);
    expect(tpl).toMatchObject({ isTemplate: true, isActive: false, name: 'Πρότυπο: Περίπολο 1η Βάρδια' });

    // Even if someone activates a template, expandSlots skips it.
    await setDutyActive(tpl.id, true, db);
    const fromTpl = await createFromTemplate(tpl.id, 'Περίπολο 2η Βάρδια', db);
    const all = await db.duties.toArray();
    const names = expandSlots(all, '2026-01-05', '2026-01-05').map((s) => s.dutyName).sort();
    expect(names).toEqual(['Περίπολο 1η Βάρδια', 'Περίπολο 2η Βάρδια']);
    expect(fromTpl.isTemplate).toBe(false);
  });

  it('deleting deactivates; restoring brings it back inactive', async () => {
    const db = await freshDb();
    const d = await createDuty({ ...emptyDutyInput(), name: 'Έκτακτη Υπηρεσία' }, db);
    await deleteDuty(d.id, db);
    expect((await db.duties.get(d.id))!).toMatchObject({ isActive: false });
    await restoreDuty(d.id, db);
    expect((await db.duties.get(d.id))!.deletedAt).toBeNull();
  });

  it('restores missing default duties only', async () => {
    const db = await freshDb();
    const gate = (await db.duties.filter((d) => d.name === 'Πύλη').first())!;
    await deleteDuty(gate.id, db);
    expect(await restoreDefaultLibrary(db)).toBe(1);
    expect(await restoreDefaultLibrary(db)).toBe(0);
  });

  it('describes recurrence in Greek, Monday first', () => {
    expect(describeRecurrence({ kind: 'daily' })).toBe('Καθημερινά');
    expect(describeRecurrence({ kind: 'weekdays', days: [0, 6, 1] })).toBe('Δευ, Σαβ, Κυρ');
    expect(describeRecurrence({ kind: 'once', date: '2026-02-03' })).toBe('Μία φορά: 03/02/2026');
  });
});

describe('qualification repository', () => {
  it('creates qualifications with unique names and soft-deletes them', async () => {
    const db = await freshDb();
    const q = await createQualification({ name: 'Οδηγός' }, db);
    await expect(createQualification({ name: 'οδηγός' }, db)).rejects.toBeInstanceOf(ValidationError);
    await deleteQualification(q.id, db);
    await expect(createQualification({ name: 'Οδηγός' }, db)).resolves.toBeTruthy();
  });
});
