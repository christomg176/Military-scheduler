import { App } from '@capacitor/app';

/*
 * Android's back button (or back gesture), as people expect it in an app:
 *  1. an open dialog or the side menu closes;
 *  2. otherwise the previous page opens;
 *  3. on the home page the app goes to the background (data and state stay).
 */

export type BackAction = 'closed' | 'back' | 'home' | 'minimize';

export interface BackDeps {
  doc: Document;
  path: () => string;
  goBack: () => void;
  goHome: () => void;
  minimize: () => void;
}

/** Something on screen that Escape closes: a dialog, or the mobile side menu. */
const CLOSABLE = '[role="dialog"], [data-drawer]';

export function handleBack(canGoBack: boolean, deps: BackDeps): BackAction {
  if (deps.doc.querySelector(CLOSABLE)) {
    deps.doc.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    return 'closed';
  }
  if (deps.path() === '/') {
    deps.minimize();
    return 'minimize';
  }
  if (canGoBack) {
    deps.goBack();
    return 'back';
  }
  deps.goHome();
  return 'home';
}

/** Takes over the back button; returns a function that gives it back. */
export function listenBackButton(deps: Omit<BackDeps, 'doc' | 'minimize'>): () => void {
  const handle = App.addListener('backButton', ({ canGoBack }) => {
    handleBack(canGoBack, { ...deps, doc: document, minimize: () => void App.minimizeApp() });
  });
  return () => void handle.then((h) => h.remove());
}
