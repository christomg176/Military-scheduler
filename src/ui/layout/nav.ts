import { Award, CalendarDays, CalendarPlus, ClipboardList, LayoutDashboard, Scale, Settings, Users, type LucideIcon } from 'lucide-react';
import { el } from '../../i18n/el';

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  /** Match the path exactly (not its sub-paths). */
  end?: boolean;
}

export interface NavGroup {
  label?: string;
  items: NavItem[];
}

/** Only modules that exist appear here; later phases add their entries. */
export const NAV: NavGroup[] = [
  { items: [{ to: '/', label: el.nav.dashboard, icon: LayoutDashboard, end: true }] },
  {
    label: 'Προγραμματισμός',
    items: [
      { to: '/schedule', label: el.nav.schedule, icon: CalendarDays, end: true },
      { to: '/schedule/new', label: el.nav.newSchedule, icon: CalendarPlus },
      { to: '/fairness', label: el.nav.fairness, icon: Scale },
    ],
  },
  {
    label: 'Διαχείριση',
    items: [
      { to: '/soldiers', label: el.nav.soldiers, icon: Users },
      { to: '/duties', label: el.nav.duties, icon: ClipboardList },
      { to: '/qualifications', label: el.nav.qualifications, icon: Award },
    ],
  },
  { label: 'Σύστημα', items: [{ to: '/settings', label: el.nav.settings, icon: Settings }] },
];
