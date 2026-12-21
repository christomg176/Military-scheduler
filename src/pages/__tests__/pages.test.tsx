import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { App } from '../../App';

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );
}

describe('pages', () => {
  it('renders the dashboard with live stats from the database', async () => {
    renderAt('/');
    expect(await screen.findByRole('heading', { level: 1, name: 'Αρχική' })).toBeInTheDocument();
    expect(await screen.findByText('Ενεργές υπηρεσίες')).toBeInTheDocument();
    // 8 default duties are seeded, all inactive
    expect(await screen.findByText('από 8 συνολικά')).toBeInTheDocument();
  });

  it('renders settings with backup and clear-all controls', async () => {
    renderAt('/settings');
    expect(await screen.findByRole('heading', { level: 1, name: 'Ρυθμίσεις' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Εξαγωγή αντιγράφου/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Διαγραφή όλων/ })).toBeInTheDocument();
  });

  it('shows a not-found page for unknown routes', async () => {
    renderAt('/does-not-exist');
    expect(await screen.findByText('Η σελίδα δεν βρέθηκε')).toBeInTheDocument();
  });
});
