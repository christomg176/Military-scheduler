import { useSyncExternalStore } from 'react';

/*
 * Browser state the layout reacts to: connectivity and the "install app"
 * offer. Both are plain subscriptions, readable outside React too.
 */

function subscribeOnline(cb: () => void) {
  addEventListener('online', cb);
  addEventListener('offline', cb);
  return () => {
    removeEventListener('online', cb);
    removeEventListener('offline', cb);
  };
}

export function useOnline(): boolean {
  return useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true);
}

/** Chromium's install prompt event (not in the DOM typings). */
export interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let installEvent: InstallPromptEvent | null = null;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

/** Call once at startup: the event can fire before React renders. */
export function captureInstallPrompt(): void {
  addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    installEvent = e as InstallPromptEvent;
    notify();
  });
  addEventListener('appinstalled', () => {
    installEvent = null;
    notify();
  });
}

export function useInstallPrompt(): InstallPromptEvent | null {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => installEvent,
    () => null,
  );
}

/** Shows the browser's install dialog; the offer can be used only once. */
export async function promptInstall(): Promise<boolean> {
  const e = installEvent;
  if (!e) return false;
  installEvent = null;
  notify();
  await e.prompt();
  return (await e.userChoice).outcome === 'accepted';
}
