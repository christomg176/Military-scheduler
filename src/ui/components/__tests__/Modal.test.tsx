import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ConfirmDialog } from '../ConfirmDialog';

describe('Modal / ConfirmDialog', () => {
  it('keeps focus in the input while typing the confirmation word', async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    render(
      <ConfirmDialog open title="Δοκιμή" requireText="ΔΙΑΓΡΑΦΗ" requireTextLabel="Πληκτρολογήστε" onConfirm={onConfirm} onCancel={() => {}}>
        <p>κείμενο</p>
      </ConfirmDialog>,
    );
    const input = screen.getByLabelText('Πληκτρολογήστε');
    const confirm = screen.getByRole('button', { name: 'Επιβεβαίωση' });
    expect(confirm).toBeDisabled();
    await user.click(input);
    await user.keyboard('ΔΙΑΓΡΑΦΗ');
    expect(input).toHaveFocus();
    expect(input).toHaveValue('ΔΙΑΓΡΑΦΗ');
    await user.click(confirm);
    expect(onConfirm).toHaveBeenCalledOnce();
  });

  it('closes on Escape', async () => {
    const user = userEvent.setup();
    const onCancel = vi.fn();
    render(<ConfirmDialog open title="Δοκιμή" onConfirm={() => {}} onCancel={onCancel}>x</ConfirmDialog>);
    await user.keyboard('{Escape}');
    expect(onCancel).toHaveBeenCalledOnce();
  });
});
