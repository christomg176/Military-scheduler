import { describe, expect, it } from 'vitest';
import { backupFileName, clearAllData, exportBackup, parseBackup, restoreBackup } from '../backup';
import { DEFAULT_DUTY_SEEDS } from '../seed';
import { freshDb } from '../../test/db';
import { makeAssignment, makeDuty, makeSoldier } from '../../test/factories';

describe('database', () => {
  it('seeds the default duty library (inactive), fairness weights and settings on creation', async () => {
    const db = await freshDb();
    const duties = await db.duties.toArray();
    expect(duties).toHaveLength(DEFAULT_DUTY_SEEDS.length);
    expect(duties.every((d) => d.isDefault && !d.isActive)).toBe(true);
    expect(duties.map((d) => d.name)).toEqual(expect.arrayContaining(['ΑΥΔΜ', 'Πύλη', 'Περίπολο', 'Θαλαμοφύλακας', 'Μαγειρεία', 'Καθαριότητα', 'Επόπτης']));
    expect(await db.fairnessSettings.count()).toBe(10);
    expect((await db.appSettings.get('exitBlocksDuty'))?.value).toBe(true);
  });

  it('keeps assignments when a soldier or duty is soft-deleted', async () => {
    const db = await freshDb();
    const s = makeSoldier();
    const d = makeDuty();
    await db.soldiers.add(s);
    await db.duties.add(d);
    await db.assignments.add(makeAssignment(s, d, '2026-01-05'));
    await db.soldiers.update(s.id, { deletedAt: '2026-01-06T00:00:00Z' });
    await db.duties.update(d.id, { deletedAt: '2026-01-06T00:00:00Z' });
    const history = await db.assignments.where('soldierId').equals(s.id).toArray();
    expect(history).toHaveLength(1);
    expect(history[0].soldierNameSnapshot).toBe(s.fullName);
  });
});

describe('backup and restore', () => {
  it('round-trips all data through JSON', async () => {
    const src = await freshDb();
    const s = makeSoldier({ fullName: 'Παπαδόπουλος Γιώργος' });
    const d = makeDuty({ name: 'Πύλη Βράδυ' });
    await src.soldiers.add(s);
    await src.duties.add(d);
    await src.assignments.add(makeAssignment(s, d, '2026-01-05', { isLocked: true }));
    await src.activityLog.add({ timestamp: '2026-01-05T10:00:00Z', kind: 'soldier', message: 'δοκιμή' });

    const json = JSON.parse(JSON.stringify(await exportBackup(src)));
    const parsed = parseBackup(json);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.counts.soldiers).toBe(1);
    expect(parsed.counts.duties).toBe(DEFAULT_DUTY_SEEDS.length + 1);

    const dst = await freshDb();
    await dst.soldiers.add(makeSoldier({ fullName: 'Θα σβηστεί' }));
    await restoreBackup(dst, parsed.backup);
    expect((await dst.soldiers.toArray()).map((x) => x.fullName)).toEqual(['Παπαδόπουλος Γιώργος']);
    expect((await dst.assignments.toArray())[0].isLocked).toBe(true);
    expect(await dst.duties.count()).toBe(DEFAULT_DUTY_SEEDS.length + 1);
    expect(await dst.activityLog.count()).toBe(1);
  });

  it('rejects files that are not backups, or are from a newer schema', () => {
    expect(parseBackup({ hello: 'world' }).ok).toBe(false);
    expect(parseBackup({ format: 'military-scheduler-backup', schemaVersion: 999, exportedAt: 'x', data: {} }).ok).toBe(false);
  });

  it('rejects invalid rows and reports where they are', () => {
    const r = parseBackup({
      format: 'military-scheduler-backup',
      schemaVersion: 1,
      exportedAt: '2026-01-01T00:00:00Z',
      data: { soldiers: [{ id: 'x', fullName: '' }] },
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors[0]).toMatch(/^soldiers #1/);
  });

  it('fills defaults for fields missing in older backups', () => {
    const r = parseBackup({
      format: 'military-scheduler-backup',
      schemaVersion: 1,
      exportedAt: '2026-01-01T00:00:00Z',
      data: { soldiers: [{ id: 'a', fullName: 'Νικολάου Νίκος', createdAt: 'x', updatedAt: 'x' }] },
    });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.backup.data.soldiers[0]).toMatchObject({ status: 'active', eligibleDutyIds: [], deletedAt: null });
  });

  it('clear-all wipes data and re-seeds defaults', async () => {
    const db = await freshDb();
    await db.soldiers.add(makeSoldier());
    await clearAllData(db);
    expect(await db.soldiers.count()).toBe(0);
    expect(await db.duties.count()).toBe(DEFAULT_DUTY_SEEDS.length);
  });

  it('names backup files with a timestamp', () => {
    expect(backupFileName(new Date(2026, 0, 5, 9, 7))).toBe('backup-programma-ypiresion-20260105-0907.json');
  });
});

describe('schema migrations', () => {
  it('upgrades a version 1 database to version 2 without losing data', async () => {
    const { default: Dexie } = await import('dexie');
    const { SchedulerDB } = await import('../schema');
    const name = `migration-${Math.random().toString(36).slice(2)}`;
    const v1 = new Dexie(name);
    v1.version(1).stores({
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
    await v1.open();
    const s = makeSoldier({ fullName: 'Παλιός Στρατιώτης' });
    await v1.table('soldiers').add(s);
    v1.close();

    const db = new SchedulerDB(name);
    await db.open();
    expect(db.verno).toBe(2);
    expect((await db.soldiers.get(s.id))?.fullName).toBe('Παλιός Στρατιώτης');
    expect(await db.finalizedPeriods.count()).toBe(0);
    db.close();
  });
});
