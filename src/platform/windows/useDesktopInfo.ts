import { useEffect, useState } from 'react';
import { desktop, type DesktopInfo } from './bridge';

/** The Windows app's version, data folder and update settings (null elsewhere). */
export function useDesktopInfo(): [DesktopInfo | null, (next: DesktopInfo) => void] {
  const [info, setInfo] = useState<DesktopInfo | null>(null);
  useEffect(() => {
    desktop()?.info().then(setInfo, () => setInfo(null));
  }, []);
  return [info, setInfo];
}
