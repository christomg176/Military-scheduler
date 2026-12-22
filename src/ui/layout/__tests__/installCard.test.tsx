import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { InstallCard } from '../PwaStatus';

describe('InstallCard', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('explains that the dev server cannot be installed', () => {
    // Vitest runs in development mode, like `npm run dev`.
    render(<InstallCard />);
    expect(screen.getByText(/Τρέχει ο διακομιστής ανάπτυξης/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Εγκατάσταση εφαρμογής' })).not.toBeInTheDocument();
  });

  it('says so when it already runs as the installed app', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(display-mode: standalone)',
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    render(<InstallCard />);
    expect(screen.getByText('Η εφαρμογή είναι εγκατεστημένη και τρέχει στο δικό της παράθυρο.')).toBeInTheDocument();
  });
});
