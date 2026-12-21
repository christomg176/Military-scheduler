import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../../db/schema';
import { addDaysIso, startOfWeekIso, todayIso } from '../../lib/dates';
import { makeAssignment, makeDuty, makeSoldier } from '../../test/factories';
import { renderApp, resetAppDb } from '../../test/render';

beforeEach(resetAppDb);

async function activate(name: string) {
  const d = (await db.duties.filter((x) => x.name === name).first())!;
  await db.duties.update(d.id, { isActive: true });
  return { ...d, isActive: true };
}

describe('Νέο πρόγραμμα wizard', () => {
  it('generates a weekly schedule, previews it and saves it', async () => {
    await db.soldiers.bulkAdd([makeSoldier({ fullName: 'Αλφα Δοκιμαστικός' }), makeSoldier({ fullName: 'Βήτα Δοκιμαστικός' }), makeSoldier({ fullName: 'Γάμμα Δοκιμαστικός' })]);
    await activate('Θυρωρός');
    const { user } = renderApp('/schedule/new');

    expect(await screen.findByRole('radio', { name: 'Εβδομαδιαίο' })).toHaveAttribute('aria-checked', 'true');
    await user.click(screen.getByRole('button', { name: /Επόμενο/ }));
    expect(screen.getByText('3 από 3')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Επόμενο/ }));
    expect(screen.getByText('Θυρωρός')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Επόμενο/ }));
    expect(screen.getByLabelText('Βάρος: Νυχτερινές υπηρεσίες')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Δημιουργία προγράμματος/ }));

    expect(await screen.findByRole('heading', { name: 'Προεπισκόπηση προγράμματος' }, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByText('Κάλυψη θέσεων').previousElementSibling).toHaveTextContent('7/7');
    expect(await db.assignments.count()).toBe(0); // nothing saved before confirmation

    await user.click(screen.getByRole('button', { name: /Αποθήκευση προγράμματος/ }));
    await waitFor(async () => expect(await db.assignments.count()).toBe(7));
    expect(await screen.findByRole('heading', { name: 'Πρόγραμμα' })).toBeInTheDocument();
    expect(await db.schedulingHistory.count()).toBe(1);
  });

  it('asks before replacing existing assignments', async () => {
    const s = makeSoldier({ fullName: 'Δέλτα Δοκιμαστικός' });
    await db.soldiers.add(s);
    const duty = await activate('Θυρωρός');
    const tomorrow = addDaysIso(todayIso(), 1);
    const old = makeAssignment(s, duty, tomorrow);
    await db.assignments.add(old);
    const { user } = renderApp('/schedule/new');
    expect(await screen.findByText(/Υπάρχουν ήδη 1 αναθέσεις/)).toBeInTheDocument();
    for (let i = 0; i < 3; i++) await user.click(screen.getByRole('button', { name: /Επόμενο/ }));
    await user.click(screen.getByRole('button', { name: /Δημιουργία προγράμματος/ }));
    await user.click(await screen.findByRole('button', { name: /Αποθήκευση προγράμματος/ }, { timeout: 5000 }));
    const dialog = await screen.findByRole('dialog', { name: 'Αντικατάσταση υπαρχουσών αναθέσεων' });
    await user.click(within(dialog).getByRole('button', { name: 'Αποθήκευση' }));
    await waitFor(async () => expect(await db.assignments.get(old.id)).toBeUndefined());
    expect(await db.assignments.count()).toBe(7);
  });

  it('blocks the next step when there is nothing to schedule', async () => {
    await db.soldiers.add(makeSoldier());
    const { user } = renderApp('/schedule/new');
    await user.click(await screen.findByRole('button', { name: /Επόμενο/ }));
    await user.click(screen.getByRole('button', { name: /Επόμενο/ }));
    expect(screen.getByText('Δεν υπάρχουν ενεργές υπηρεσίες.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Επόμενο/ })).toBeDisabled();
    expect(screen.getByRole('link', { name: 'Ενεργοποίηση υπηρεσιών' })).toBeInTheDocument();
  });

  it('validates a custom period', async () => {
    const { user } = renderApp('/schedule/new');
    await user.click(await screen.findByRole('radio', { name: 'Προσαρμοσμένο' }));
    fireEvent.change(screen.getByLabelText(/Λήξη/), { target: { value: '2000-01-01' } });
    expect(screen.getByText('Η λήξη πρέπει να είναι μετά την έναρξη.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Επόμενο/ })).toBeDisabled();
  });
});

describe('Πρόγραμμα page', () => {
  it('shows the week grid with names and unfilled positions', async () => {
    const s = makeSoldier({ fullName: 'Ψι Δοκιμαστικός' });
    await db.soldiers.add(s);
    const d = makeDuty({ name: 'Φρουρά Δοκιμής', requiredPersonnel: 2 });
    await db.duties.add(d);
    const monday = startOfWeekIso(todayIso());
    await db.assignments.add(makeAssignment(s, d, monday));
    renderApp(`/schedule?view=week&date=${monday}`);
    const table = await screen.findByRole('table', { name: /Πρόγραμμα εβδομάδας/ });
    expect(await within(table).findByText('Ψι Δοκιμαστικός')).toBeInTheDocument();
    expect(within(table).getByText('Ακάλυπτη')).toBeInTheDocument(); // Monday: 1 of 2
    expect(within(table).getAllByText('Ακάλυπτη ×2')).toHaveLength(6);
  });

  it('switches to the day view and the fairness report', async () => {
    const s = makeSoldier({ fullName: 'Ωμέγα Δοκιμαστικός' });
    await db.soldiers.add(s);
    const d = makeDuty({ name: 'Φρουρά Δοκιμής' });
    await db.duties.add(d);
    const day = todayIso();
    await db.assignments.add(makeAssignment(s, d, day));
    const { user } = renderApp(`/schedule?view=day&date=${day}`);
    expect(await screen.findByRole('button', { name: 'Ωμέγα Δοκιμαστικός' })).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'Δικαιοσύνη' }));
    expect(await screen.findByText('Συνολική δικαιοσύνη')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Ωμέγα Δοκιμαστικός' })).toBeInTheDocument();
  });
});

describe('Κριτήρια δικαιοσύνης page', () => {
  it('saves weights, toggles and the history window', async () => {
    const { user } = renderApp('/fairness');
    const night = await screen.findByLabelText('Τιμή βάρους: Νυχτερινές υπηρεσίες');
    fireEvent.change(night, { target: { value: '40' } });
    await user.click(screen.getByRole('switch', { name: 'Ποικιλία ημερών' }));
    const lookback = screen.getByLabelText('Ημέρες ιστορικού');
    await user.clear(lookback);
    await user.type(lookback, '60');
    await user.click(screen.getByRole('button', { name: /Αποθήκευση/ }));
    await waitFor(async () => expect(await db.fairnessSettings.get('night')).toEqual({ id: 'night', weight: 40, enabled: true }));
    expect(await db.fairnessSettings.get('weekday')).toMatchObject({ enabled: false });
    expect((await db.appSettings.get('lookbackDays'))?.value).toBe(60);
  });
});
