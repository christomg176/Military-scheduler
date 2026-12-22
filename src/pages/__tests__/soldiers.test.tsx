import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../../db/schema';
import { createSoldier, emptySoldierInput } from '../../db/repositories/soldiers';
import { makeAssignment } from '../../test/factories';
import { renderApp, resetAppDb } from '../../test/render';

beforeEach(resetAppDb);

describe('Στρατιώτες page', () => {
  it('adds a soldier through the form', async () => {
    const { user } = renderApp('/soldiers');
    await user.click(await screen.findByRole('button', { name: /Νέος στρατιώτης/ }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText(/Ονοματεπώνυμο/), 'Αντωνίου Πέτρος');
    await user.type(within(dialog).getByLabelText('Βαθμός'), 'Δεκανέας');
    await user.click(within(dialog).getByRole('switch', { name: /Όχι νυχτερινές/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Αποθήκευση' }));

    expect(await screen.findByRole('link', { name: 'Αντωνίου Πέτρος' })).toBeInTheDocument();
    const saved = await db.soldiers.toArray();
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ rank: 'Δεκανέας', restrictions: { noNight: true } });
  });

  it('shows a validation error and does not save an empty name', async () => {
    const { user } = renderApp('/soldiers?new=1');
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Αποθήκευση' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('υποχρεωτικό');
    expect(await db.soldiers.count()).toBe(0);
  });

  it('searches, deletes (soft) and restores', async () => {
    await createSoldier({ ...emptySoldierInput(), fullName: 'Βασιλείου Άγγελος', department: 'Α Διμοιρία' });
    await createSoldier({ ...emptySoldierInput(), fullName: 'Δημητρίου Κώστας', department: 'Β Διμοιρία' });
    const { user } = renderApp('/soldiers');
    await screen.findByText('Βασιλείου Άγγελος');

    await user.type(screen.getByLabelText('Αναζήτηση στρατιωτών'), 'β διμοιρία');
    await waitFor(() => expect(screen.queryByText('Βασιλείου Άγγελος')).not.toBeInTheDocument());
    expect(screen.getByText('Δημητρίου Κώστας')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Διαγραφή Δημητρίου Κώστας' }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Διαγραφή' }));
    await waitFor(() => expect(screen.queryByText('Δημητρίου Κώστας')).not.toBeInTheDocument());

    fireEvent.change(screen.getByLabelText('Φίλτρο κατάστασης'), { target: { value: 'deleted' } });
    await user.click(await screen.findByRole('button', { name: /Επαναφορά/ }));
    await waitFor(async () => expect((await db.soldiers.toArray()).every((s) => !s.deletedAt)).toBe(true));
  });

  it('shows a soldier profile with duty history and statistics', async () => {
    const s = await createSoldier({ ...emptySoldierInput(), fullName: 'Ευαγγέλου Μάριος' });
    const gate = (await db.duties.filter((d) => d.name === 'Πύλη').first())!;
    await db.assignments.bulkAdd([makeAssignment(s, gate, '2026-01-03'), makeAssignment(s, gate, '2026-01-07')]);
    renderApp(`/soldiers/${s.id}`);
    expect(await screen.findByRole('heading', { level: 1, name: 'Ευαγγέλου Μάριος' })).toBeInTheDocument();
    expect(await screen.findByText('Ιστορικό υπηρεσιών (2)')).toBeInTheDocument();
    // Πύλη is difficulty 4 and night; 2026-01-03 is a Saturday
    const stats = screen.getByRole('heading', { name: 'Συνολικά στατιστικά' }).closest('section')!;
    expect(within(stats).getByText('Δύσκολες').previousSibling).toHaveTextContent('2');
    expect(within(stats).getByText('Νυχτερινές').previousSibling).toHaveTextContent('2');
    expect(within(stats).getByText('Σαββατοκύριακα').previousSibling).toHaveTextContent('1');
  });
});
