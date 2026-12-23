import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { IS_PACKAGED_APP, PLATFORM } from './index';

/*
 * Platform start-up. PLATFORM is fixed at build time, so the website build
 * contains none of the Android or Windows code below.
 */

export function startPlatform(): void {
  // The installed apps are the user's only copy of the data: ask that it is never cleared to free space.
  if (IS_PACKAGED_APP) navigator.storage?.persist?.().catch(() => false);
  if (PLATFORM === 'android') {
    void import('./android/autoBackup').then((m) => m.startAutoBackup());
  }
}

/** Android back button: closes dialogs, goes to the previous page, leaves from the home page. */
export function usePlatformNavigation(): void {
  const navigate = useNavigate();
  useEffect(() => {
    if (PLATFORM !== 'android') return;
    let off: (() => void) | undefined;
    let cancelled = false;
    void import('./android/backButton').then((m) => {
      if (cancelled) return;
      off = m.listenBackButton({
        path: () => window.location.pathname,
        goBack: () => void navigate(-1),
        goHome: () => void navigate('/', { replace: true }),
      });
    });
    return () => {
      cancelled = true;
      off?.();
    };
  }, [navigate]);
}
