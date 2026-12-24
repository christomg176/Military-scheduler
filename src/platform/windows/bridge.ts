/**
 * The Windows app's bridge (desktop/preload.cjs). Undefined on the website
 * and on Android, and in the Windows app only these four calls exist.
 */
export interface DesktopInfo {
  version: string;
  portable: boolean;
  /** Installed from the Microsoft Store (MSIX). */
  store?: boolean;
  dataDir: string;
  updates: { configured: boolean; enabled: boolean };
}

export type UpdateResult =
  | { status: 'off' }
  | { status: 'current'; version: string }
  | { status: 'available'; version: string; notes: string }
  | { status: 'error'; message: string };

export interface DesktopBridge {
  info(): Promise<DesktopInfo>;
  setUpdateChecks(on: boolean): Promise<boolean>;
  checkForUpdates(): Promise<UpdateResult>;
  openUpdate(): Promise<boolean>;
}

declare global {
  interface Window {
    desktop?: DesktopBridge;
  }
}

export function desktop(): DesktopBridge | undefined {
  return typeof window === 'undefined' ? undefined : window.desktop;
}
