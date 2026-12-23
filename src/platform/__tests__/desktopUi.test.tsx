import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DesktopBridge, DesktopInfo } from '../windows/bridge';

function bridge(info: DesktopInfo, over: Partial<DesktopBridge> = {}): DesktopBridge {
  let enabled = info.updates.enabled;
  return {
    info: vi.fn(async () => ({ ...info, updates: { ...info.updates, enabled } })),
    setUpdateChecks: vi.fn(async (on: boolean) => (enabled = on)),
    checkForUpdates: vi.fn(async () => ({ status: 'available' as const, version: '1.4.0', notes: 'Νέες λειτουργίες' })),
    openUpdate: vi.fn(async () => true),
    ...over,
  };
}

const base: DesktopInfo = { version: '1.0.0', portable: false, dataDir: 'C:\\Users\\x\\AppData\\Roaming\\Πρόγραμμα Υπηρεσιών', updates: { configured: true, enabled: false } };

afterEach(() => {
  delete window.desktop;
  vi.resetModules();
});

describe('Windows app: update notices in the page', () => {
  it('shows nothing about updates when the build has no update address', async () => {
    window.desktop = bridge({ ...base, updates: { configured: false, enabled: false } });
    const { DesktopUpdateSettings } = await import('../windows/DesktopUpdates');
    const { container } = render(<DesktopUpdateSettings info={{ ...base, updates: { configured: false, enabled: false } }} onChange={() => undefined} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('turns the check on, checks now, and opens the download', async () => {
    const b = (window.desktop = bridge(base));
    const { DesktopUpdateSettings } = await import('../windows/DesktopUpdates');
    let info = base;
    const { rerender } = render(<DesktopUpdateSettings info={info} onChange={(next) => (info = next)} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('switch'));
    expect(b.setUpdateChecks).toHaveBeenCalledWith(true);
    await waitFor(() => expect(info.updates.enabled).toBe(true));
    rerender(<DesktopUpdateSettings info={info} onChange={(next) => (info = next)} />);
    await user.click(screen.getByRole('button', { name: 'Έλεγχος τώρα' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Νέα έκδοση 1.4.0 διαθέσιμη.');
    await user.click(screen.getByRole('button', { name: 'Λήψη' }));
    expect(b.openUpdate).toHaveBeenCalledOnce();
  });

  it('notifies at start-up only when the user allowed the check', async () => {
    const off = (window.desktop = bridge(base));
    let mod = await import('../windows/DesktopUpdates');
    const first = render(<mod.DesktopUpdateNotice />);
    await waitFor(() => expect(off.info).toHaveBeenCalled());
    expect(off.checkForUpdates).not.toHaveBeenCalled();
    expect(screen.queryByText(/Νέα έκδοση/)).toBeNull();
    first.unmount();

    vi.resetModules();
    const on = (window.desktop = bridge({ ...base, updates: { configured: true, enabled: true } }));
    mod = await import('../windows/DesktopUpdates');
    render(<mod.DesktopUpdateNotice />);
    expect(await screen.findByText('Νέα έκδοση 1.4.0 διαθέσιμη')).toBeInTheDocument();
    expect(screen.getByText('Νέες λειτουργίες')).toBeInTheDocument();
    expect(on.checkForUpdates).toHaveBeenCalledOnce();
  });
});
