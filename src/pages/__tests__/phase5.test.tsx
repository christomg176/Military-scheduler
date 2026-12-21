import { screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../../db/schema';
import { getSetting } from '../../db/settings';
import { addDaysIso, formatDateEl, startOfWeekIso, todayIso } from '../../lib/dates';
import { nowIso } from '../../lib/ids';
import { clearUndo } from '../../state/undo';
import { makeAssignment, makeDuty, makeSoldier } from '../../test/factories';
import { renderApp, resetAppDb } from '../../test/render';

const today = todayIso();

beforeEach(async () => {
  await resetAppDb();
  clearUndo();
});

async function seed() {
  const soldiers = ['Άλφα Δοκιμαστικός', 'Βήτα Δοκιμαστικός', 'Γάμμα Δοκιμαστικός'].map((fullName) => makeSoldier({ fullName }));
  const duty = makeDuty({ name: 'Φρουρά Δοκιμής' });
  await db.soldiers.bulkAdd(soldiers);
  await db.duties.add(duty);
  return { soldiers, duty };
}

describe('availability page', () => {
  it('adds a leave from the list, warning about the duties it blocks', async () => {
    const { soldiers, duty } = await seed();
    const day = addDaysIso(today, 3);
    await db.assignments.add(makeAssignment(soldiers[0], duty, day));
    const { user } = renderApp('/availability');
    await user.click(await screen.findByRole('button', { name: /Νέα άδεια \/ απουσία/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Νέα άδεια / απουσία' });
    await user.selectOptions(within(dialog).getByLabelText(/Στρατιώτης/), soldiers[0].id);
    await user.type(within(dialog).getByLabelText(/^Από/), day);
    expect(await within(dialog).findByText(/έχει ήδη 1 υπηρεσία/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Αποθήκευση' }));
    await waitFor(async () => expect(await db.availability.count()).toBe(1));
    expect((await db.availability.toArray())[0]).toMatchObject({ soldierId: soldiers[0].id, type: 'leave', startDate: day, endDate: day });
    const row = (await screen.findByRole('link', { name: 'Άλφα Δοκιμαστικός' })).closest('tr')!;
    expect(within(row).getByText('Σε άδεια')).toBeInTheDocument();
  });

  it('opens a prefilled form from an empty calendar cell', async () => {
    const { soldiers } = await seed();
    const { user } = renderApp('/availability');
    await user.click(await screen.findByRole('tab', { name: 'Ημερολόγιο' }));
    await user.click(await screen.findByRole('button', { name: `Γάμμα Δοκιμαστικός ${formatDateEl(today, 'dd/MM')}: διαθέσιμος` }));
    const dialog = await screen.findByRole('dialog', { name: 'Νέα άδεια / απουσία' });
    expect(within(dialog).getByLabelText(/Στρατιώτης/)).toHaveValue(soldiers[2].id);
    await user.selectOptions(within(dialog).getByLabelText('Τύπος'), 'restricted');
    await user.click(within(dialog).getByRole('button', { name: 'Αποθήκευση' }));
    expect(await screen.findByRole('button', { name: `Γάμμα Δοκιμαστικός ${formatDateEl(today, 'dd/MM')}: Προσωρινός περιορισμός` })).toBeInTheDocument();
  });
});

describe('Εξοδούχοι / Αδειούχοι page', () => {
  it('cycles a week cell through Εξοδούχος → Αδειούχος → none', async () => {
    const { soldiers } = await seed();
    const monday = startOfWeekIso(today);
    const { user } = renderApp(`/exits?view=week&date=${monday}`);
    const name = `Άλφα Δοκιμαστικός ${formatDateEl(monday, 'dd/MM')}`;
    await user.click(await screen.findByRole('button', { name: `${name}: χωρίς χαρακτηρισμό` }));
    await user.click(await screen.findByRole('button', { name: `${name}: Εξοδούχος` }));
    await screen.findByRole('button', { name: `${name}: Αδειούχος` });
    expect(await db.exitRecords.toArray()).toEqual([expect.objectContaining({ soldierId: soldiers[0].id, date: monday, status: 'stay' })]);
    await user.click(screen.getByRole('button', { name: `${name}: Αδειούχος` }));
    await waitFor(async () => expect(await db.exitRecords.count()).toBe(0));
  });

  it('flags an Εξοδούχος who has a duty that day', async () => {
    const { soldiers, duty } = await seed();
    await db.assignments.add(makeAssignment(soldiers[1], duty, today));
    const { user } = renderApp(`/exits?view=day&date=${today}`);
    const group = await screen.findByRole('radiogroup', { name: 'Βήτα Δοκιμαστικός: χαρακτηρισμός' });
    await user.click(within(group).getByRole('radio', { name: 'Ε' }));
    expect(await screen.findByText(/Εξοδούχος με υπηρεσία/)).toBeInTheDocument();
  });

  it('flags an Αδειούχος who has a duty that day', async () => {
    const { soldiers, duty } = await seed();
    await db.assignments.add(makeAssignment(soldiers[1], duty, today));
    const { user } = renderApp(`/exits?view=day&date=${today}`);
    const group = await screen.findByRole('radiogroup', { name: 'Βήτα Δοκιμαστικός: χαρακτηρισμός' });
    await user.click(within(group).getByRole('radio', { name: 'Α' }));
    expect(await screen.findByText(/Αδειούχος με υπηρεσία/)).toBeInTheDocument();
  });

  it('applies a suggested selection', async () => {
    const { soldiers, duty } = await seed();
    await db.assignments.add(makeAssignment(soldiers[2], duty, today));
    const { user } = renderApp(`/exits?view=day&date=${today}`);
    await user.click(await screen.findByRole('button', { name: /Πρόταση/ }));
    const dialog = await screen.findByRole('dialog', { name: /Πρόταση εξοδούχων/ });
    const count = within(dialog).getByLabelText('Αδειούχοι ανά ημέρα');
    await user.clear(count);
    await user.type(count, '2');
    expect(await within(dialog).findByText(/Αδειούχοι 2\/2/)).toBeInTheDocument();
    // The soldier on duty is never proposed as Αδειούχος.
    await user.click(await within(dialog).findByRole('button', { name: 'Εφαρμογή (2)' }));
    await waitFor(async () => expect(await db.exitRecords.count()).toBe(2));
    const byId = new Map((await db.exitRecords.toArray()).map((r) => [r.soldierId, r.status]));
    expect(byId.has(soldiers[2].id)).toBe(false);
    expect([...byId.values()].filter((s) => s === 'stay')).toHaveLength(2);
    expect(await getSetting('staysPerDay', 0, db)).toBe(2);
  });
});

describe('replacements page', () => {
  it('lists a duty whose soldier went on leave and approves a replacement', async () => {
    const { soldiers, duty } = await seed();
    const day = addDaysIso(today, 2);
    const a = makeAssignment(soldiers[0], duty, day);
    await db.assignments.add(a);
    const now = nowIso();
    await db.availability.add({ id: 'l1', soldierId: soldiers[0].id, startDate: day, endDate: day, type: 'medical', reason: '', createdAt: now, updatedAt: now, deletedAt: null });
    const { user } = renderApp('/replacements');
    expect(await screen.findByText(/Χρειάζονται αντικατάσταση \(1\)/)).toBeInTheDocument();
    await user.click(screen.getAllByRole('button', { name: /^Αντικατάσταση: Φρουρά Δοκιμής/ })[0]);
    const dialog = await screen.findByRole('dialog', { name: 'Αντικατάσταση' });
    await user.click(within(dialog).getByRole('button', { name: 'Ασθένεια' }));
    await user.click(await within(dialog).findByRole('radio', { name: /Βήτα Δοκιμαστικός/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Έγκριση αντικατάστασης' }));
    await waitFor(async () => expect((await db.assignments.get(a.id))?.soldierId).toBe(soldiers[1].id));
    expect(await screen.findByText(/Καμία υπηρεσία δεν χρειάζεται αντικατάσταση/)).toBeInTheDocument();
    const history = screen.getByText(/Ιστορικό αντικαταστάσεων \(1\)/).closest('section')!;
    expect(within(history).getByText('Ασθένεια')).toBeInTheDocument();
    expect(within(history).getByRole('link', { name: 'Βήτα Δοκιμαστικός' })).toBeInTheDocument();
  });
});

describe('history page and settings', () => {
  it('shows and filters the activity log, and the generation runs', async () => {
    await db.activityLog.bulkAdd([
      { timestamp: '2026-01-01T10:00:00.000Z', kind: 'exit', message: 'Εξοδούχος: Δοκιμή.' },
      { timestamp: '2026-01-02T10:00:00.000Z', kind: 'soldier', message: 'Προσθήκη στρατιώτη: Δοκιμή.' },
    ]);
    await db.schedulingHistory.add({ id: 'run1', periodStart: '2026-01-05', periodEnd: '2026-01-11', generationDate: nowIso(), algorithmVersion: 'x', fairnessScore: 91, configurationSnapshot: { mode: 'replace' }, summary: '14 αναθέσεις' });
    const { user } = renderApp('/history');
    expect(await screen.findByText('Προσθήκη στρατιώτη: Δοκιμή.')).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Κατηγορία'), 'exit');
    expect(screen.queryByText('Προσθήκη στρατιώτη: Δοκιμή.')).not.toBeInTheDocument();
    expect(screen.getByText('Εξοδούχος: Δοκιμή.')).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'Δημιουργίες προγράμματος' }));
    expect(await screen.findByText('14 αναθέσεις')).toBeInTheDocument();
    expect(screen.getByText('91/100')).toBeInTheDocument();
  });

  it('saves the Εξοδούχος rule from Settings', async () => {
    const { user } = renderApp('/settings');
    const toggle = await screen.findByRole('switch', { name: /Ο εξοδούχος δεν παίρνει υπηρεσία/ });
    expect(toggle).toHaveAttribute('aria-checked', 'true');
    await user.click(toggle);
    await waitFor(async () => expect(await getSetting('exitBlocksDuty', true, db)).toBe(false));
  });
});
