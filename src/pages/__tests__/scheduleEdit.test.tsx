import { screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../../db/schema';
import { addDaysIso, startOfWeekIso, todayIso } from '../../lib/dates';
import { nowIso } from '../../lib/ids';
import { clearUndo } from '../../state/undo';
import { makeAssignment, makeDuty, makeSoldier } from '../../test/factories';
import { renderApp, resetAppDb } from '../../test/render';

const monday = startOfWeekIso(addDaysIso(todayIso(), 14));
const week = `/schedule?view=week&date=${monday}`;

beforeEach(async () => {
  await resetAppDb();
  clearUndo();
});

async function seed(n = 3, dutyOver: Parameters<typeof makeDuty>[0] = {}) {
  const soldiers = ['Άλφα Δοκιμαστικός', 'Βήτα Δοκιμαστικός', 'Γάμμα Δοκιμαστικός', 'Δέλτα Δοκιμαστικός'].slice(0, n).map((fullName) => makeSoldier({ fullName }));
  const duty = makeDuty({ name: 'Φρουρά Δοκιμής', ...dutyOver });
  await db.soldiers.bulkAdd(soldiers);
  await db.duties.add(duty);
  return { soldiers, duty };
}

const table = () => screen.findByRole('table', { name: /Πρόγραμμα εβδομάδας/ });

describe('schedule editing', () => {
  it('fills an empty position from ranked candidates, then undoes and redoes it', async () => {
    const { soldiers } = await seed();
    const { user } = renderApp(week);
    const slots = await within(await table()).findAllByRole('button', { name: /Κάλυψη θέσης: Φρουρά Δοκιμής/ });
    expect(slots).toHaveLength(7);
    await user.click(slots[0]);
    const dialog = await screen.findByRole('dialog', { name: 'Προσθήκη στρατιώτη' });
    expect(await within(dialog).findByText('Προτείνεται')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('radio', { name: /Βήτα Δοκιμαστικός/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Προσθήκη' }));
    await waitFor(async () => expect(await db.assignments.count()).toBe(1));
    expect((await db.assignments.toArray())[0]).toMatchObject({ soldierId: soldiers[1].id, source: 'manual' });

    await user.click(screen.getByRole('button', { name: /^Αναίρεση/ }));
    await waitFor(async () => expect(await db.assignments.count()).toBe(0));
    await user.click(screen.getByRole('button', { name: /^Επανάληψη/ }));
    await waitFor(async () => expect(await db.assignments.count()).toBe(1));
  });

  it('asks for an explicit override before saving a rule-breaking assignment', async () => {
    const { soldiers } = await seed(2);
    const now = nowIso();
    await db.availability.add({ id: 'leave', soldierId: soldiers[0].id, startDate: monday, endDate: addDaysIso(monday, 6), type: 'leave', reason: '', createdAt: now, updatedAt: now, deletedAt: null });
    const { user } = renderApp(week);
    await user.click(within(await table()).getAllByRole('button', { name: /Κάλυψη θέσης/ })[0]);
    const dialog = await screen.findByRole('dialog', { name: 'Προσθήκη στρατιώτη' });
    const option = await within(dialog).findByRole('radio', { name: /Άλφα Δοκιμαστικός.*Σε άδεια ή απουσία/ });
    await user.click(option);
    expect(within(dialog).getByText('Η αλλαγή παραβιάζει κανόνες')).toBeInTheDocument();
    const save = within(dialog).getByRole('button', { name: 'Προσθήκη' });
    expect(save).toBeDisabled();
    await user.click(within(dialog).getByRole('checkbox', { name: /παράκαμψη/ }));
    await user.click(save);
    await waitFor(async () => expect(await db.assignments.count()).toBe(1));
    expect((await db.assignments.toArray())[0].notes).toMatch(/Παράκαμψη κανόνων/);
    expect(await screen.findByText(/1 ανάθεση παραβιάζει κανόνες/)).toBeInTheDocument();
  });

  it('locks, unlocks and deletes an assignment from its dialog', async () => {
    const { soldiers, duty } = await seed();
    const a = makeAssignment(soldiers[0], duty, monday);
    await db.assignments.add(a);
    const { user } = renderApp(week);
    await user.click(await within(await table()).findByRole('button', { name: 'Άλφα Δοκιμαστικός' }));
    let dialog = await screen.findByRole('dialog', { name: 'Ανάθεση' });
    await user.click(within(dialog).getByRole('button', { name: /Κλείδωμα/ }));
    await waitFor(async () => expect((await db.assignments.get(a.id))?.isLocked).toBe(true));
    expect(await within(dialog).findByRole('button', { name: /Ξεκλείδωμα/ })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: /Αλλαγή στρατιώτη/ })).toBeDisabled();
    expect(within(dialog).getByRole('button', { name: /Διαγραφή/ })).toBeDisabled();
    await user.click(within(dialog).getByRole('button', { name: /Ξεκλείδωμα/ }));
    await waitFor(async () => expect((await db.assignments.get(a.id))?.isLocked).toBe(false));
    dialog = screen.getByRole('dialog', { name: 'Ανάθεση' });
    // The dialog re-renders from the live query a moment after the write.
    await waitFor(() => expect(within(dialog).getByRole('button', { name: /Διαγραφή/ })).toBeEnabled());
    await user.click(within(dialog).getByRole('button', { name: /Διαγραφή/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Ναι, διαγραφή' }));
    await waitFor(async () => expect(await db.assignments.get(a.id)).toBeUndefined());
  });

  it('changes the soldier and moves an assignment', async () => {
    const { soldiers, duty } = await seed();
    const a = makeAssignment(soldiers[0], duty, monday);
    await db.assignments.add(a);
    const { user } = renderApp(week);
    await user.click(await within(await table()).findByRole('button', { name: 'Άλφα Δοκιμαστικός' }));
    let dialog = await screen.findByRole('dialog', { name: 'Ανάθεση' });
    await user.click(within(dialog).getByRole('button', { name: /Αλλαγή στρατιώτη/ }));
    dialog = await screen.findByRole('dialog', { name: 'Αλλαγή στρατιώτη' });
    await user.click(await within(dialog).findByRole('radio', { name: /Γάμμα Δοκιμαστικός/ }));
    // Recorded as a replacement by default, with the chosen reason.
    await user.click(within(dialog).getByRole('button', { name: 'Ασθένεια' }));
    await user.click(within(dialog).getByRole('button', { name: 'Έγκριση αντικατάστασης' }));
    await waitFor(async () => expect((await db.assignments.get(a.id))?.soldierId).toBe(soldiers[2].id));
    expect(await db.replacements.toArray()).toEqual([expect.objectContaining({ originalSoldierId: soldiers[0].id, replacementSoldierId: soldiers[2].id, reason: 'Ασθένεια' })]);

    // Unticking the box makes it a plain correction (no replacement record).
    await user.click(await within(await table()).findByRole('button', { name: 'Γάμμα Δοκιμαστικός' }));
    dialog = await screen.findByRole('dialog', { name: 'Ανάθεση' });
    await user.click(within(dialog).getByRole('button', { name: /Αλλαγή στρατιώτη/ }));
    dialog = await screen.findByRole('dialog', { name: 'Αλλαγή στρατιώτη' });
    await user.click(await within(dialog).findByRole('radio', { name: /Βήτα Δοκιμαστικός/ }));
    await user.click(within(dialog).getByRole('checkbox', { name: /Καταγραφή ως αντικατάσταση/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Αλλαγή' }));
    await waitFor(async () => expect((await db.assignments.get(a.id))?.soldierId).toBe(soldiers[1].id));
    expect(await db.replacements.count()).toBe(1);
    await user.click(await within(await table()).findByRole('button', { name: 'Βήτα Δοκιμαστικός' }));
    dialog = await screen.findByRole('dialog', { name: 'Ανάθεση' });
    await user.click(within(dialog).getByRole('button', { name: /Αλλαγή στρατιώτη/ }));
    dialog = await screen.findByRole('dialog', { name: 'Αλλαγή στρατιώτη' });
    await user.click(await within(dialog).findByRole('radio', { name: /Γάμμα Δοκιμαστικός/ }));
    await user.click(within(dialog).getByRole('checkbox', { name: /Καταγραφή ως αντικατάσταση/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Αλλαγή' }));
    await waitFor(async () => expect((await db.assignments.get(a.id))?.soldierId).toBe(soldiers[2].id));

    await user.click(await within(await table()).findByRole('button', { name: 'Γάμμα Δοκιμαστικός' }));
    dialog = await screen.findByRole('dialog', { name: 'Ανάθεση' });
    await user.click(within(dialog).getByRole('button', { name: /Μετακίνηση/ }));
    dialog = await screen.findByRole('dialog', { name: 'Μετακίνηση' });
    const dateInput = within(dialog).getByLabelText('Ημέρα');
    await user.clear(dateInput);
    await user.type(dateInput, addDaysIso(monday, 2));
    expect(await within(dialog).findByText('Χωρίς συγκρούσεις.')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Μετακίνηση' }));
    await waitFor(async () => expect((await db.assignments.get(a.id))?.date).toBe(addDaysIso(monday, 2)));
  });

  it('shows live conflict warnings for saved assignments', async () => {
    const { soldiers, duty } = await seed();
    const other = makeDuty({ name: 'Περίπολος Δοκιμής', startTime: '10:00', endTime: '12:00' });
    await db.duties.add(other);
    await db.assignments.bulkAdd([makeAssignment(soldiers[0], duty, monday), makeAssignment(soldiers[0], other, monday)]);
    renderApp(week);
    expect(await screen.findByText(/2 αναθέσεις παραβιάζουν κανόνες/)).toBeInTheDocument();
    expect(within(await table()).getAllByRole('button', { name: /Άλφα Δοκιμαστικός, Σύγκρουση: Έχει ήδη υπηρεσία που επικαλύπτεται/ })).toHaveLength(2);
  });

  it('regenerates the period with a diff preview and applies it', async () => {
    const { soldiers, duty } = await seed();
    await db.assignments.bulkAdd([0, 1, 2, 3, 4, 5, 6].map((i) => makeAssignment(soldiers[0], duty, addDaysIso(monday, i))));
    const { user } = renderApp(week);
    await within(await table()).findAllByRole('button', { name: 'Άλφα Δοκιμαστικός' });
    await user.click(screen.getByRole('button', { name: /Αναδημιουργία…/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Αναδημιουργία προγράμματος' });
    expect(within(dialog).getByRole('radio', { name: 'Όλη η περίοδος' })).toHaveAttribute('aria-checked', 'true');
    await user.click(within(dialog).getByRole('button', { name: /Προεπισκόπηση/ }));
    const changes = await within(dialog).findByRole('table', { name: 'Αλλαγές ανά θέση' }, { timeout: 5000 });
    expect(within(changes).getAllByRole('row').length).toBeGreaterThan(2);
    expect(await db.assignments.where('soldierId').equals(soldiers[0].id).count()).toBe(7); // nothing written yet
    await user.click(within(dialog).getByRole('button', { name: 'Εφαρμογή αλλαγών' }));
    await waitFor(async () => expect(await db.assignments.where('soldierId').equals(soldiers[0].id).count()).toBeLessThanOrEqual(3));
    expect(await db.assignments.count()).toBe(7);
  });

  it('locks a selection in selection mode', async () => {
    const { soldiers, duty } = await seed();
    const rows = [makeAssignment(soldiers[0], duty, monday), makeAssignment(soldiers[1], duty, addDaysIso(monday, 1)), makeAssignment(soldiers[2], duty, addDaysIso(monday, 2))];
    await db.assignments.bulkAdd(rows);
    const { user } = renderApp(week);
    const t = await table();
    await within(t).findByRole('button', { name: 'Άλφα Δοκιμαστικός' });
    await user.click(screen.getByRole('button', { name: /Επιλογή/ }));
    await user.click(within(t).getByRole('button', { name: 'Άλφα Δοκιμαστικός' }));
    await user.click(within(t).getByRole('button', { name: 'Βήτα Δοκιμαστικός' }));
    expect(screen.getByText('2 επιλεγμένες')).toBeInTheDocument();
    const bar = screen.getByText('2 επιλεγμένες').parentElement!;
    await user.click(within(bar).getByRole('button', { name: /^Κλείδωμα/ }));
    await waitFor(async () => expect((await db.assignments.bulkGet(rows.map((r) => r.id))).map((r) => r?.isLocked)).toEqual([true, true, false]));
  });

  it('finalizes a week (read-only) and lifts it', async () => {
    const { soldiers, duty } = await seed();
    const a = makeAssignment(soldiers[0], duty, monday);
    await db.assignments.add(a);
    const { user } = renderApp(week);
    await within(await table()).findByRole('button', { name: 'Άλφα Δοκιμαστικός' });
    await user.click(screen.getByRole('button', { name: /^Οριστικοποίηση/ }));
    await user.click(within(await screen.findByRole('dialog', { name: 'Οριστικοποίηση προγράμματος' })).getByRole('button', { name: 'Οριστικοποίηση' }));
    expect(await screen.findByText(/Οι ημέρες αυτές είναι μόνο για ανάγνωση/)).toBeInTheDocument();
    expect((await db.assignments.get(a.id))?.isLocked).toBe(true);
    expect(within(await table()).queryAllByRole('button', { name: /Κάλυψη θέσης/ })).toHaveLength(0);
    expect(screen.getByRole('button', { name: /Αναδημιουργία…/ })).toBeDisabled();

    await user.click(screen.getByRole('button', { name: /Άρση οριστικοποίησης/ }));
    await user.click(within(await screen.findByRole('dialog', { name: 'Άρση οριστικοποίησης' })).getByRole('button', { name: 'Άρση' }));
    await waitFor(async () => expect(await db.finalizedPeriods.count()).toBe(0));
    expect((await db.assignments.get(a.id))?.isLocked).toBe(false);
  });
});
