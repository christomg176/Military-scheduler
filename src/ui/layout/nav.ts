import { Award, BarChart3, CalendarDays, CalendarOff, CalendarPlus, ClipboardList, DoorOpen, FileDown, FileUp, History, LayoutDashboard, Scale, Settings, UserRoundPen, Users, type LucideIcon } from 'lucide-react';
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
      { to: '/statistics', label: el.nav.statistics, icon: BarChart3 },
    ],
  },
  {
    label: 'Παρουσίες',
    items: [
      { to: '/availability', label: el.nav.availability, icon: CalendarOff },
      { to: '/exits', label: el.nav.exits, icon: DoorOpen },
      { to: '/replacements', label: el.nav.replacements, icon: UserRoundPen },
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
  {
    label: 'Δεδομένα',
    items: [
      { to: '/import', label: el.nav.importData, icon: FileUp },
      { to: '/export', label: el.nav.exportData, icon: FileDown },
    ],
  },
  {
    label: 'Σύστημα',
    items: [
      { to: '/history', label: el.nav.history, icon: History },
      { to: '/settings', label: el.nav.settings, icon: Settings },
    ],
  },
];
