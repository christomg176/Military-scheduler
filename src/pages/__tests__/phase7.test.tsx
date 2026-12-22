import { screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../../db/schema';
import { endOfMonthIso, startOfMonthIso, todayIso } from '../../lib/dates';
import { makeAssignment, makeDuty, makeSoldier } from '../../test/factories';
import { renderApp, resetAppDb } from '../../test/render';

const FROM = '2026-01-01';
const TO = '2026-01-31';

beforeEach(async () => {
  await resetAppDb();
});

/** Αλφα gets 4 duties, Βήτα 1, Γάμμα (Β Διμοιρία) 1, Δέλτα 2 (= fair share): Αλφα is clearly overloaded. */
async function seed(month = FROM) {
  const day = (n: number) => `${month.slice(0, 8)}${String(n).padStart(2, '0')}`;
  const a = makeSoldier({ fullName: 'Αλφα Στατιστικός', department: 'Α Διμοιρία' });
  const b = makeSoldier({ fullName: 'Βήτα Στατιστικός', department: 'Α Διμοιρία' });
  const c = makeSoldier({ fullName: 'Γάμμα Στατιστικός', department: 'Β Διμοιρία' });
  const d = makeSoldier({ fullName: 'Δέλτα Στατιστικός', department: 'Α Διμοιρία' });
  await db.soldiers.bulkAdd([a, b, c, d]);
  const gate = makeDuty({ name: 'Πύλη Δοκιμής', category: 'Φρουρά', difficulty: 4, isActive: false });
  const kitchen = makeDuty({ name: 'Κουζίνα Δοκιμής', difficulty: 2, isActive: false });
  await db.duties.bulkAdd([gate, kitchen]);
  await db.assignments.bulkAdd([
    makeAssignment(a, gate, day(5)),
    makeAssignment(a, gate, day(5), { start: `${day(5)}T20:00`, end: `${day(5)}T23:00` }),
    makeAssignment(a, kitchen, day(8)),
    makeAssignment(a, kitchen, day(12)),
    makeAssignment(b, kitchen, day(6)),
    makeAssignment(c, kitchen, day(7)),
    makeAssignment(d, kitchen, day(9)),
    makeAssignment(d, kitchen, day(14)),
  ]);
  return { a, b, c, gate, kitchen };
}

const tableOf = async () => {
  const card = (await screen.findByRole('heading', { name: /Αναλυτικά ανά στρατιώτη/ }, { timeout: 15000 })).closest('section')!;
  return within(card);
};

describe('statistics page', () => {
  it('is in the menu and shows summary, charts and the per-soldier table', async () => {
    await seed();
    renderApp(`/statistics?from=${FROM}&to=${TO}`);
    // The first visit loads the page chunk with Recharts.
    expect(await screen.findByRole('heading', { level: 1, name: 'Στατιστικά' }, { timeout: 15000 })).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Στατιστικά' })[0]).toHaveAttribute('href', '/statistics');

    const table = await tableOf();
    expect(await table.findByRole('link', { name: 'Αλφα Στατιστικός' })).toHaveAttribute('href', expect.stringMatching(/^\/soldiers\//));
    const alpha = table.getByRole('link', { name: 'Αλφα Στατιστικός' }).closest('tr')!;
    expect(alpha).toHaveAttribute('data-imbalance', 'high');
    expect(within(alpha).getByText('Υπερφόρτωση')).toBeInTheDocument();
    // Two duties on the 5th, 4 hours apart: shortest rest is flagged.
    expect(within(alpha).getByText('4 ώ.')).toHaveClass('text-red-700');
    expect(table.getByRole('link', { name: 'Δέλτα Στατιστικός' }).closest('tr')).toHaveAttribute('data-imbalance', 'none');

    expect(screen.getByText('Δείκτης δικαιοσύνης')).toBeInTheDocument();
    expect(screen.getByText('Αναθέσεις').previousElementSibling).toHaveTextContent('8');
    expect(screen.getByText(/1 διάστημα κάτω από 12 ώρες/)).toBeInTheDocument();
    expect(screen.getByRole('figure', { name: 'Σύνολο υπηρεσιών ανά στρατιώτη' })).toBeInTheDocument();
    expect(screen.getByRole('figure', { name: 'Υπηρεσίες ανά κατηγορία' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Εξαγωγή' })).toHaveAttribute('href', `/export?from=${FROM}&to=${TO}`);
  });

  it('filters to imbalanced soldiers, sorts and explains a row', async () => {
    await seed();
    const { user } = renderApp(`/statistics?from=${FROM}&to=${TO}`);
    const table = await tableOf();
    await table.findByRole('link', { name: 'Αλφα Στατιστικός' });

    await user.click(table.getByRole('button', { name: /Στρατιώτης/ }));
    const names = () => table.getAllByRole('link').map((l) => l.textContent);
    expect(names()).toEqual(['Αλφα Στατιστικός', 'Βήτα Στατιστικός', 'Γάμμα Στατιστικός', 'Δέλτα Στατιστικός']);
    await user.click(table.getByRole('button', { name: /Στρατιώτης/ }));
    expect(names()).toEqual(['Δέλτα Στατιστικός', 'Γάμμα Στατιστικός', 'Βήτα Στατιστικός', 'Αλφα Στατιστικός']);

    await user.click(table.getByRole('button', { name: 'Εξήγηση για Αλφα Στατιστικός' }));
    expect(await table.findByText(/Περισσότερες υπηρεσίες από το δίκαιο μερίδιο/)).toBeInTheDocument();

    const before = names().length;
    await user.click(table.getByRole('switch', { name: 'Μόνο ανισορροπίες' }));
    await waitFor(() => expect(names().length).toBeLessThan(before));
    expect(names()).toContain('Αλφα Στατιστικός');
    expect(names()).not.toContain('Δέλτα Στατιστικός');
  });

  it('filters by department and offers each category as a chart metric', async () => {
    await seed();
    const { user } = renderApp(`/statistics?from=${FROM}&to=${TO}`);
    const table = await tableOf();
    await table.findByRole('link', { name: 'Αλφα Στατιστικός' });

    const metric = screen.getByLabelText('Μέτρηση');
    expect(within(metric).getByRole('option', { name: 'Κατηγορία: Φρουρά' })).toBeInTheDocument();
    await user.selectOptions(metric, 'cat:Φρουρά');
    expect(screen.getByRole('figure', { name: 'Κατηγορία: Φρουρά ανά στρατιώτη' })).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText('Τμήμα'), 'Β Διμοιρία');
    await waitFor(() => expect(table.queryByRole('link', { name: 'Αλφα Στατιστικός' })).not.toBeInTheDocument());
    expect(table.getByRole('link', { name: 'Γάμμα Στατιστικός' })).toBeInTheDocument();
  });

  it('shows an empty state when there is nothing to analyse', async () => {
    renderApp(`/statistics?from=${FROM}&to=${TO}`);
    const empty = (await screen.findByText('Δεν υπάρχουν δεδομένα για την περίοδο')).parentElement!;
    expect(within(empty).getByRole('link', { name: /Νέο πρόγραμμα/ })).toHaveAttribute('href', '/schedule/new');
  });
});

describe('dashboard and soldier page analytics', () => {
  it('shows this month’s fairness and the coverage of the coming days', async () => {
    const { a } = await seed(startOfMonthIso(todayIso()));
    const active = makeDuty({ name: 'Σκοπιά Δοκιμής', requiredPersonnel: 2 });
    await db.duties.add(active);
    await db.assignments.add(makeAssignment(a, active, todayIso()));
    renderApp('/');
    const fairness = (await screen.findByRole('heading', { name: 'Δικαιοσύνη μήνα' })).closest('section')!;
    expect(await within(fairness).findByText('Περισσότερες από το μερίδιο')).toBeInTheDocument();
    expect(within(fairness).getByRole('link', { name: 'Αλφα Στατιστικός' })).toBeInTheDocument();
    const coverage = screen.getByRole('heading', { name: 'Κάλυψη επόμενων 7 ημερών' }).closest('section')!;
    expect(await within(coverage).findByText('13 από 14 θέσεις χωρίς στρατιώτη.')).toBeInTheDocument();
    expect(await within(coverage).findByRole('figure', { name: 'Κάλυψη θέσεων ανά ημέρα' })).toBeInTheDocument();
  });

  it('shows monthly analysis on the soldier page', async () => {
    const { a } = await seed(startOfMonthIso(todayIso()));
    renderApp(`/soldiers/${a.id}`);
    const card = (await screen.findByRole('heading', { name: 'Δικαιοσύνη τρέχοντος μήνα' })).closest('section')!;
    expect(await within(card).findByText(/4 υπηρεσίες · μερίδιο ~2/)).toBeInTheDocument();
    expect(within(card).getByText(`Διαθέσιμος ${Number(endOfMonthIso(todayIso()).slice(8))} από ${Number(endOfMonthIso(todayIso()).slice(8))} ημέρες.`)).toBeInTheDocument();
    expect(await screen.findByRole('figure', { name: 'Υπηρεσίες ανά μήνα' })).toBeInTheDocument();
  });
});
