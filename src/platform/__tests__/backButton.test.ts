import { describe, expect, it, vi } from 'vitest';

const listeners: Record<string, (e: { canGoBack: boolean }) => void> = {};
const minimizeApp = vi.fn(async () => undefined);
const remove = vi.fn(async () => undefined);
vi.mock('@capacitor/app', () => ({
  App: {
    addListener: vi.fn(async (name: string, cb: (e: { canGoBack: boolean }) => void) => {
      listeners[name] = cb;
      return { remove };
    }),
    minimizeApp,
  },
}));

const { handleBack, listenBackButton } = await import('../android/backButton');

function deps(path: string) {
  return { doc: document, path: () => path, goBack: vi.fn(), goHome: vi.fn(), minimize: vi.fn() };
}

describe('Android back button', () => {
  it('closes an open dialog (by Escape) before anything else', () => {
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    document.body.append(dialog);
    const onKey = vi.fn();
    document.addEventListener('keydown', onKey);
    const d = deps('/soldiers');
    expect(handleBack(true, d)).toBe('closed');
    expect(onKey.mock.calls[0][0].key).toBe('Escape');
    expect(d.goBack).not.toHaveBeenCalled();
    document.removeEventListener('keydown', onKey);
    dialog.remove();
  });

  it('closes the side menu too', () => {
    const drawer = document.createElement('div');
    drawer.setAttribute('data-drawer', '');
    document.body.append(drawer);
    expect(handleBack(true, deps('/'))).toBe('closed');
    drawer.remove();
  });

  it('goes to the previous page, or home when there is none', () => {
    const d = deps('/duties');
    expect(handleBack(true, d)).toBe('back');
    expect(d.goBack).toHaveBeenCalledOnce();
    const opened = deps('/settings');
    expect(handleBack(false, opened)).toBe('home');
    expect(opened.goHome).toHaveBeenCalledOnce();
  });

  it('puts the app in the background from the home page', () => {
    const d = deps('/');
    expect(handleBack(true, d)).toBe('minimize');
    expect(d.minimize).toHaveBeenCalledOnce();
    expect(d.goBack).not.toHaveBeenCalled();
  });

  it('listens to the native button and stops listening when asked', async () => {
    const goBack = vi.fn();
    const off = listenBackButton({ path: () => '/', goBack, goHome: vi.fn() });
    await Promise.resolve();
    listeners.backButton({ canGoBack: true });
    expect(minimizeApp).toHaveBeenCalledOnce();
    off();
    await vi.waitFor(() => expect(remove).toHaveBeenCalledOnce());
  });
});
