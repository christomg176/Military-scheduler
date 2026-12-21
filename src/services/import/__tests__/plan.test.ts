import { describe, expect, it } from 'vitest';
import type { SchedulerDB } from '../../../db/schema';
import { setSetting } from '../../../db/settings';
import { freshDb } from '../../../test/db';
import { makeAssignment, makeDuty, makeSoldier } from '../../../test/factories';
import { auditPeriod, finalizePeriod } from '../../editing';
import { autoMap, detectHeaderRow, detectKind, type ImportKind } from '../entities';
import { planImport, runImport, sheetRequest, type ImportMode } from '../plan';
import { templateWorkbook } from '../templates';
import type { Cell } from '../values';
import { readWorkbook } from '../workbook';

/** What the wizard does: header row 0, automatic mapping. */
function req(kind: ImportKind, rows: Cell[][], mode: ImportMode = 'add') {
  return sheetRequest({ rows }, { kind, headerRow: 0, mapping: autoMap(kind, rows[0]), mode, fileName: 'δοκιμή.xlsx' });
}

const byRow = (plan: Awaited<ReturnType<typeof planImport>>) => new Map(plan.rows.map((r) => [r.row, r]));

describe('importing soldiers', () => {
  it('creates soldiers and missing qualifications, flags duplicates and bad values', async () => {
    const db = await freshDb();
    await db.qualifications.add({ id: 'q1', name: 'Οδηγός', description: '', createdAt: '', updatedAt: '', deletedAt: null });
    const rows: Cell[][] = [
      ['Ονοματεπώνυμο', 'ΑΜ', 'Βαθμός', 'Προσόντα', 'Χωρίς νυχτερινές', 'Μέγιστες υπηρεσίες / εβδομάδα'],
      ['Άλφα Δοκιμαστικός', 'Τ-1', 'Στρ.', 'οδηγός, Ασυρματιστής', 'ναι', 3],
      ['Βήτα Δοκιμαστικός', '', 'Δνέας', '', 'όχι', ''],
      ['άλφα δοκιμαστικός', 'Τ-1', '', '', '', ''],
      ['Γάμμα Δοκιμαστικός', '', '', '', 'ίσως', 9],
      ['', '', '', '', '', ''],
      ['', 'Τ-9', 'Στρ.', '', '', ''],
    ];
    const plan = await planImport(db, req('soldiers', rows));
    const r = byRow(plan);
    expect(r.get(2)).toMatchObject({ action: 'create', warnings: ['Νέο προσόν: Ασυρματιστής'] });
    expect(r.get(3)?.action).toBe('create');
    expect(r.get(4)?.errors[0]).toMatch(/Διπλή εγγραφή.*γραμμή 2/);
    expect(r.get(5)?.errors).toEqual([expect.stringMatching(/^Χωρίς νυχτερινές/), expect.stringMatching(/^Μέγιστες/)]);
    expect(r.has(6)).toBe(false); // blank row ignored
    expect(r.get(7)?.errors).toEqual(['Λείπει το ονοματεπώνυμο.']);
    expect(plan.counts).toEqual({ create: 2, update: 0, skip: 0, error: 3 });
    expect(plan.newQualifications).toEqual(['Ασυρματιστής']);
    expect(await db.soldiers.count()).toBe(0); // planning writes nothing

    const result = await runImport(db, req('soldiers', rows));
    expect(result.created).toBe(2);
    const alpha = (await db.soldiers.toArray()).find((s) => s.fullName === 'Άλφα Δοκιμαστικός')!;
    const quals = await db.qualifications.toArray();
    expect(alpha.qualificationIds.map((id) => quals.find((q) => q.id === id)?.name).sort()).toEqual(['Ασυρματιστής', 'Οδηγός']);
    expect(alpha.restrictions).toMatchObject({ noNight: true, maxPerWeek: 3 });
    const log = await db.activityLog.toArray();
    expect(log.at(-1)?.message).toBe('Εισαγωγή (Στρατιώτες) από «δοκιμή.xlsx»: 2 νέες, 0 ενημερώσεις, 1 νέα προσόντα, 0 παραλείφθηκαν, 3 με σφάλματα.');
  });

  it('add skips existing, update overwrites, merge only fills blanks', async () => {
    const db = await freshDb();
    await db.soldiers.add(makeSoldier({ fullName: 'Άλφα Δοκιμαστικός', rank: 'Στρ.', department: '', notes: 'παλιά' }));
    const rows: Cell[][] = [
      ['Ονοματεπώνυμο', 'Βαθμός', 'Τμήμα', 'Σημειώσεις'],
      ['ΑΛΦΑ ΔΟΚΙΜΑΣΤΙΚΟΣ', 'Δνέας', 'Β Διμοιρία', ''],
    ];
    expect((await planImport(db, req('soldiers', rows, 'add'))).rows[0]).toMatchObject({ action: 'skip', note: 'Υπάρχει ήδη.' });

    const update = (await planImport(db, req('soldiers', rows, 'update'))).rows[0];
    expect(update.action).toBe('update');
    expect(update.changes).toEqual(['Βαθμός: Στρ. → Δνέας', 'Τμήμα: — → Β Διμοιρία', 'Σημειώσεις: παλιά → —']);

    const merge = (await planImport(db, req('soldiers', rows, 'merge'))).rows[0];
    expect(merge.changes).toEqual(['Τμήμα: — → Β Διμοιρία']);
    await runImport(db, req('soldiers', rows, 'merge'));
    expect(await db.soldiers.toArray()).toEqual([expect.objectContaining({ fullName: 'Άλφα Δοκιμαστικός', rank: 'Στρ.', department: 'Β Διμοιρία', notes: 'παλιά' })]);
    expect((await planImport(db, req('soldiers', rows, 'merge'))).rows[0]).toMatchObject({ action: 'skip', note: 'Χωρίς αλλαγές.' });
  });

  it('joins surname and first name, and refuses an ambiguous name', async () => {
    const db = await freshDb();
    await db.soldiers.bulkAdd([makeSoldier({ fullName: 'Ίδιος Όνομα' }), makeSoldier({ fullName: 'Ίδιος Όνομα' })]);
    const plan = await planImport(db, req('soldiers', [['Επώνυμο', 'Όνομα'], ['Νέος', 'Στρατιώτης'], ['Ίδιος', 'Όνομα']], 'update'));
    expect(plan.rows[0]).toMatchObject({ label: 'Νέος Στρατιώτης', action: 'create' });
    expect(plan.rows[1].errors[0]).toMatch(/Υπάρχουν 2 στρατιώτες/);
  });
});

describe('importing duties', () => {
  it('reads time ranges and weekdays, infers the night flag, rejects bad times', async () => {
    const db = await freshDb();
    const rows: Cell[][] = [
      ['Υπηρεσία', 'Ωράριο', 'Άτομα', 'Δυσκολία', 'Ημέρες'],
      ['Βάρδια Νύχτας', '22:00-06:00', 2, 4, 'Δευ-Παρ'],
      ['Γραφείο', '08:00-14:00', 1, '', ''],
      ['Λάθος', '25:00-26:00', 1, 3, ''],
      ['Χωρίς ώρες', '', 1, 3, ''],
    ];
    const plan = await planImport(db, req('duties', rows));
    expect(plan.rows.map((r) => r.action)).toEqual(['create', 'create', 'error', 'error']);
    expect(plan.rows[2].errors[0]).toMatch(/^Ωράριο/);
    expect(plan.rows[3].errors).toEqual(['Λείπει το ωράριο (ώρα έναρξης και λήξης).']);
    await runImport(db, req('duties', rows));
    const night = (await db.duties.toArray()).find((d) => d.name === 'Βάρδια Νύχτας')!;
    expect(night).toMatchObject({ startTime: '22:00', endTime: '06:00', isNight: true, requiredPersonnel: 2, difficulty: 4, recurrence: { kind: 'weekdays', days: [1, 2, 3, 4, 5] } });
    const office = (await db.duties.toArray()).find((d) => d.name === 'Γραφείο')!;
    expect(office).toMatchObject({ isNight: false, recurrence: { kind: 'daily' } });

    const again = await planImport(db, req('duties', [['Υπηρεσία', 'Ώρα έναρξης', 'Ώρα λήξης'], ['γραφείο', '07:00', '14:00']], 'update'));
    expect(again.rows[0]).toMatchObject({ action: 'update', changes: ['Ώρα έναρξης: 08:00 → 07:00'] });
  });
});

async function world(): Promise<{ db: SchedulerDB; a: ReturnType<typeof makeSoldier>; b: ReturnType<typeof makeSoldier>; gate: ReturnType<typeof makeDuty> }> {
  const db = await freshDb();
  const a = makeSoldier({ fullName: 'Άλφα Δοκιμαστικός', militaryId: 'Τ-1' });
  const b = makeSoldier({ fullName: 'Βήτα Δοκιμαστικός' });
  const gate = makeDuty({ name: 'Πύλη Δοκιμής', requiredPersonnel: 1 });
  await db.soldiers.bulkAdd([a, b]);
  await db.duties.add(gate);
  return { db, a, b, gate };
}

describe('importing assignments (history)', () => {
  it('resolves soldiers and duties, warns about overfilled slots, skips existing rows', async () => {
    const { db, a, b, gate } = await world();
    await db.assignments.add(makeAssignment(a, gate, '2026-01-04'));
    const rows: Cell[][] = [
      ['Ημερομηνία', 'Υπηρεσία', 'Στρατιώτης', 'ΑΜ', 'Σημειώσεις'],
      ['05/01/2026', 'πύλη δοκιμής', '', 'Τ-1', 'από χαρτί'],
      ['05/01/2026', 'Πύλη Δοκιμής', 'Βήτα Δοκιμαστικός', '', ''],
      ['04/01/2026', 'Πύλη Δοκιμής', 'Άλφα Δοκιμαστικός', '', ''],
      ['06/01/2026', 'Σκοπιά', 'Άγνωστος', '', ''],
      ['32/01/2026', 'Πύλη Δοκιμής', 'Βήτα Δοκιμαστικός', '', ''],
    ];
    const plan = await planImport(db, req('assignments', rows));
    const r = byRow(plan);
    expect(r.get(2)).toMatchObject({ action: 'create', label: '05/01/2026 · πύλη δοκιμής · Άλφα Δοκιμαστικός' });
    expect(r.get(3)?.warnings).toEqual(['Περισσότερα άτομα από τα απαιτούμενα (2/1).']);
    expect(r.get(4)).toMatchObject({ action: 'skip', note: 'Υπάρχει ήδη.' });
    expect(r.get(5)?.errors).toEqual([expect.stringMatching(/^Άγνωστη υπηρεσία «Σκοπιά»/), expect.stringMatching(/^Άγνωστος στρατιώτης «Άγνωστος»/)]);
    expect(r.get(6)?.errors[0]).toMatch(/^Ημερομηνία/);
    expect(plan.dateRange).toEqual({ from: '2026-01-04', to: '2026-01-06' });

    await runImport(db, req('assignments', rows));
    const saved = (await db.assignments.where('date').equals('2026-01-05').toArray()).sort((x, y) => x.soldierNameSnapshot.localeCompare(y.soldierNameSnapshot));
    expect(saved).toEqual([
      expect.objectContaining({ soldierId: a.id, dutyId: gate.id, source: 'import', notes: 'από χαρτί', start: '2026-01-05T08:00', dutyNameSnapshot: 'Πύλη Δοκιμής' }),
      expect.objectContaining({ soldierId: b.id, source: 'import' }),
    ]);
  });

  it('refuses finalized days and lets the audit flag imported conflicts', async () => {
    const { db, a, gate } = await world();
    await finalizePeriod(db, '2026-01-01', '2026-01-03');
    await db.availability.add({ id: 'l1', soldierId: a.id, type: 'leave', startDate: '2026-01-05', endDate: '2026-01-05', reason: '', createdAt: '', updatedAt: '', deletedAt: null });
    const rows: Cell[][] = [
      ['Ημερομηνία', 'Υπηρεσία', 'Στρατιώτης'],
      ['02/01/2026', 'Πύλη Δοκιμής', 'Άλφα Δοκιμαστικός'],
      ['05/01/2026', 'Πύλη Δοκιμής', 'Άλφα Δοκιμαστικός'],
    ];
    const plan = await planImport(db, req('assignments', rows));
    expect(plan.rows[0].errors[0]).toMatch(/οριστικοποιημένο/);
    await runImport(db, req('assignments', rows));
    const imported = (await db.assignments.toArray()).find((x) => x.date === '2026-01-05' && x.dutyId === gate.id)!;
    expect((await auditPeriod(db, '2026-01-05', '2026-01-05')).get(imported.id)).toContain('unavailable');
  });
});

describe('importing availability and exits', () => {
  it('creates leave records, defaulting the end to the start, and warns about blocked duties', async () => {
    const { db, a, gate } = await world();
    await db.assignments.add(makeAssignment(a, gate, '2026-01-06'));
    const rows: Cell[][] = [
      ['Στρατιώτης', 'Τύπος', 'Από', 'Έως', 'Αιτιολογία'],
      ['Άλφα Δοκιμαστικός', 'Κανονική άδεια', '05/01/2026', '07/01/2026', ''],
      ['Βήτα Δοκιμαστικός', 'αναρρωτική', '05/01/2026', '', 'γρίπη'],
      ['Βήτα Δοκιμαστικός', 'διακοπές', '05/01/2026', '', ''],
      ['Βήτα Δοκιμαστικός', 'άδεια', '09/01/2026', '08/01/2026', ''],
    ];
    const plan = await planImport(db, req('availability', rows));
    expect(plan.rows[0]).toMatchObject({ action: 'create', warnings: ['Έχει 1 υπηρεσία σε αυτές τις ημέρες: θα χρειαστεί αντικατάσταση.'] });
    expect(plan.rows[1].action).toBe('create');
    expect(plan.rows[2].errors[0]).toMatch(/^Άγνωστος τύπος/);
    expect(plan.rows[3].errors).toEqual(['Η λήξη είναι πριν από την έναρξη.']);
    await runImport(db, req('availability', rows));
    expect((await db.availability.toArray()).find((x) => x.type === 'medical')).toMatchObject({ startDate: '2026-01-05', endDate: '2026-01-05', reason: 'γρίπη' });
    // Same record again: skipped in add mode.
    expect((await planImport(db, req('availability', rows))).counts).toMatchObject({ create: 0, skip: 2 });
  });

  it('marks Εξοδούχοι / Αδειούχοι, warning when the soldier has a duty that day', async () => {
    const { db, a, b, gate } = await world();
    await setSetting('exitBlocksDuty', true, db);
    await db.assignments.add(makeAssignment(a, gate, '2026-01-05'));
    const rows: Cell[][] = [
      ['Στρατιώτης', 'Ημερομηνία', 'Χαρακτηρισμός'],
      ['Άλφα Δοκιμαστικός', '05/01/2026', 'Α'],
      ['Βήτα Δοκιμαστικός', '05/01/2026', 'Εξοδούχος'],
      ['Βήτα Δοκιμαστικός', '06/01/2026', 'ίσως'],
    ];
    const plan = await planImport(db, req('exits', rows));
    expect(plan.rows.map((r) => r.action)).toEqual(['create', 'create', 'error']);
    expect(plan.rows[0].warnings).toEqual(['Έχει υπηρεσία εκείνη την ημέρα: θα χρειαστεί αντικατάσταση.']);
    await runImport(db, req('exits', rows));
    expect((await db.exitRecords.toArray()).map((e) => [e.soldierId, e.status]).sort()).toEqual([[a.id, 'stay'], [b.id, 'exit']].sort());

    const change: Cell[][] = [['Στρατιώτης', 'Ημερομηνία', 'Χαρακτηρισμός'], ['Βήτα Δοκιμαστικός', '05/01/2026', 'Α']];
    expect((await planImport(db, req('exits', change, 'add'))).rows[0]).toMatchObject({ action: 'skip', note: 'Υπάρχει ήδη χαρακτηρισμός (Εξοδούχος).' });
    expect((await planImport(db, req('exits', change, 'merge'))).rows[0].action).toBe('skip');
    await runImport(db, req('exits', change, 'update'));
    const rec = await db.exitRecords.where('[soldierId+date]').equals([b.id, '2026-01-05']).toArray();
    expect(rec).toEqual([expect.objectContaining({ status: 'stay' })]);
  });
});

describe('templates', () => {
  it('every template is recognised, fully mapped and imports cleanly', async () => {
    const db = await freshDb();
    for (const kind of ['soldiers', 'duties', 'assignments', 'availability', 'exits'] as const) {
      const sheet = readWorkbook(templateWorkbook(kind), 't.xlsx').sheets[0];
      const headerRow = detectHeaderRow(sheet.rows);
      expect(headerRow).toBe(0);
      expect(detectKind(sheet.rows[0], sheet.name)).toBe(kind);
      const mapping = autoMap(kind, sheet.rows[0]);
      expect(mapping.every((m) => m !== null)).toBe(true);
      const result = await runImport(db, sheetRequest(sheet, { kind, headerRow, mapping, mode: 'add', fileName: 't.xlsx' }));
      expect(result.plan.rows.flatMap((r) => r.errors)).toEqual([]);
      expect(result.created).toBe(2);
    }
  });
});
