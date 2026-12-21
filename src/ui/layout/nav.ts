import { LayoutDashboard, Settings, type LucideIcon } from 'lucide-react';
import { el } from '../../i18n/el';

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
}

export interface NavGroup {
  label?: string;
  items: NavItem[];
}

/** Only modules that exist appear here; later phases add their entries. */
export const NAV: NavGroup[] = [
  { items: [{ to: '/', label: el.nav.dashboard, icon: LayoutDashboard }] },
  { label: 'Σύστημα', items: [{ to: '/settings', label: el.nav.settings, icon: Settings }] },
];
