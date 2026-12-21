import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../../db/schema';
import { renderApp, resetAppDb } from '../../test/render';

beforeEach(resetAppDb);

describe('Υπηρεσίες page', () => {
  it('lists the default library and activates a default duty', async () => {
    const { user } = renderApp('/duties');
    expect(await screen.findByRole('heading', { name: 'ΑΥΔΜ' })).toBeInTheDocument();
    await user.click(screen.getByRole('switch', { name: 'Ενεργή: Πύλη' }));
    await waitFor(async () => expect((await db.duties.filter((d) => d.name === 'Πύλη').first())!.isActive).toBe(true));
  });

  it('creates a custom duty with + ΝΕΑ ΥΠΗΡΕΣΙΑ, auto-detecting night hours', async () => {
    const { user } = renderApp('/duties');
    await user.click(await screen.findByRole('button', { name: /ΝΕΑ ΥΠΗΡΕΣΙΑ/ }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText(/Όνομα υπηρεσίας/), 'Περίπολο 2η Βάρδια');
    await user.type(within(dialog).getByLabelText('Κατηγορία'), 'Περίπολο');
    fireEvent.change(within(dialog).getByLabelText('Ώρα έναρξης'), { target: { value: '22:00' } });
    fireEvent.change(within(dialog).getByLabelText('Ώρα λήξης'), { target: { value: '04:00' } });
    expect(within(dialog).getByText('6 ώρες')).toBeInTheDocument();
    expect(within(dialog).getByText('Λήγει την επόμενη ημέρα.')).toBeInTheDocument();
    expect(within(dialog).getByRole('switch', { name: /Νυχτερινή υπηρεσία/ })).toHaveAttribute('aria-checked', 'true');
    await user.click(within(within(dialog).getByRole('radiogroup', { name: 'Δυσκολία' })).getByRole('radio', { name: '5' }));
    await user.click(within(dialog).getByRole('button', { name: 'Αποθήκευση' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    const created = (await db.duties.filter((d) => d.name === 'Περίπολο 2η Βάρδια').first())!;
    expect(created).toMatchObject({ isDefault: false, isNight: true, startTime: '22:00', endTime: '04:00', category: 'Περίπολο' });

    await user.click(screen.getByRole('tab', { name: /Οι υπηρεσίες μου/ }));
    expect(await screen.findByText('Περίπολο 2η Βάρδια')).toBeInTheDocument();
  });

  it('duplicates a duty as a variation and opens it for editing', async () => {
    const { user } = renderApp('/duties');
    const card = (await screen.findByRole('heading', { name: 'Μαγειρεία' })).closest('article')!;
    await user.click(within(card).getByRole('button', { name: /Παραλλαγή/ }));
    const dialog = await screen.findByRole('dialog', { name: /Μαγειρεία \(αντίγραφο\)/ });
    expect(dialog).toBeInTheDocument();
    expect(await db.duties.filter((d) => d.name === 'Μαγειρεία (αντίγραφο)').count()).toBe(1);
  });

  it('saves a template and creates a new duty from it', async () => {
    const { user } = renderApp('/duties');
    const card = (await screen.findByRole('heading', { name: 'Επόπτης' })).closest('article')!;
    await user.click(within(card).getByRole('button', { name: /Πρότυπο/ }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Αποθήκευση' }));

    await user.click(await screen.findByRole('button', { name: /Από πρότυπο/ }));
    const dialog = await screen.findByRole('dialog');
    const name = within(dialog).getByLabelText(/Όνομα νέας υπηρεσίας/);
    await user.clear(name);
    await user.type(name, 'Επόπτης Εξωτερικών');
    await user.click(within(dialog).getByRole('button', { name: 'Αποθήκευση' }));
    await waitFor(async () => expect(await db.duties.filter((d) => d.name === 'Επόπτης Εξωτερικών' && !d.isTemplate && d.isActive).count()).toBe(1));
  });

  it('deletes a duty without touching history, and restores it', async () => {
    const { user } = renderApp('/duties');
    await user.click(await screen.findByRole('button', { name: 'Διαγραφή Θυρωρός' }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Διαγραφή' }));
    await user.click(screen.getByRole('tab', { name: /Διαγραμμένες/ }));
    await user.click(await screen.findByRole('button', { name: /Επαναφορά/ }));
    await waitFor(async () => expect((await db.duties.filter((d) => d.name === 'Θυρωρός').first())!.deletedAt).toBeNull());
  });
});
