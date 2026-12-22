import { useLiveQuery } from 'dexie-react-hooks';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  BarChart3,
  CalendarCheck,
  CalendarDays,
  CalendarPlus,
  CalendarX,
  CheckCircle2,
  Circle,
  ClipboardList,
  ClipboardPlus,
  DatabaseBackup,
  DoorOpen,
  HeartPulse,
  Home,
  UserCheck,
  UserPlus,
  UserX,
  Users,
} from 'lucide-react';
import { db } from '../db/schema';
import { getSetting } from '../db/settings';
import { el } from '../i18n/el';
import { addDaysIso, formatDateEl, formatDateTimeEl, todayIso } from '../lib/dates';
import { coverageAhead, fairnessOverview, getDashboardStats, type LoadedSoldier } from '../services/dashboard';
import { assignmentsNeedingReplacement } from '../services/replacements';
import { Card } from '../ui/components/Card';
import { PageHeader } from '../ui/components/PageHeader';
import { StatCard } from '../ui/components/StatCard';
import { Badge } from '../ui/components/Badge';
import { LazyCoverageChart } from '../ui/charts/LazyCharts';
import { scoreTone } from '../lib/score';

const t = el.dashboard;
const WEEK_MS = 7 * 24 * 3600 * 1000;

export function Dashboard() {
  const today = todayIso();
  const stats = useLiveQuery(() => getDashboardStats(db, today), [today]);
  const backup = useLiveQuery(async () => {
    const at = await getSetting<string | null>('lastBackupAt', null);
    return { at, old: !at || Date.now() - new Date(at).getTime() > WEEK_MS };
  }, []);
  const lastBackupAt = backup?.at;
  const coverage = useLiveQuery(() => coverageAhead(db, today, 7), [today]);
  const fairness = useLiveQuery(() => fairnessOverview(db, today), [today]);
  const needReplacement = useLiveQuery(async () => (await assignmentsNeedingReplacement(db, today, addDaysIso(today, 6))).length, [today]);

  const hasData = !!stats && (stats.totalSoldiers > 0 || stats.totalAssignments > 0);
  const backupStale = !!backup?.old && hasData;

  const steps = stats
    ? [
        { done: stats.totalSoldiers > 0, label: 'Προσθέστε στρατιώτες', to: '/soldiers' },
        { done: stats.activeDuties > 0, label: 'Ενεργοποιήστε ή δημιουργήστε υπηρεσίες', to: '/duties' },
        { done: stats.totalAssignments > 0, label: 'Δημιουργήστε το πρώτο πρόγραμμα υπηρεσιών', to: '/schedule/new' },
        { done: !!lastBackupAt, label: 'Κρατήστε αντίγραφο ασφαλείας', to: '/settings' },
      ]
    : [];

  return (
    <>
      <PageHeader title={t.title} subtitle={formatDateEl(today, 'EEEE dd MMMM yyyy')} />

      {backupStale && (
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
          <span className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4" aria-hidden />
            {lastBackupAt ? t.backupReminderOld : t.backupReminderNever}
          </span>
          <Link to="/settings" className="font-medium underline">
            {el.settings.exportBackup}
          </Link>
        </div>
      )}

      {!!needReplacement && (
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-900 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200" role="status">
          <span className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4" aria-hidden />
            {needReplacement === 1 ? '1 υπηρεσία των επόμενων 7 ημερών χρειάζεται αντικατάσταση.' : `${needReplacement} υπηρεσίες των επόμενων 7 ημερών χρειάζονται αντικατάσταση.`}
          </span>
          <Link to="/replacements" className="font-medium underline">Αντικαταστάσεις</Link>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label={t.totalSoldiers} value={stats?.totalSoldiers} icon={Users} />
        <StatCard label={t.activeSoldiers} value={stats?.activeSoldiers} icon={UserCheck} tone="good" />
        <StatCard label={t.activeDuties} value={stats?.activeDuties} icon={ClipboardList} hint={stats ? `από ${stats.totalDuties} συνολικά` : undefined} />
        <StatCard label={t.todayAssigned} value={stats?.todayAssigned} icon={CalendarCheck} tone="good" hint={stats ? `από ${stats.todayRequired} απαιτούμενες θέσεις` : undefined} />
        <StatCard label={t.todayUnfilled} value={stats?.todayUnfilled} icon={CalendarX} tone={stats?.todayUnfilled ? 'bad' : 'neutral'} />
        <StatCard label={t.unavailable} value={stats?.unavailableToday} icon={UserX} tone={stats?.unavailableToday ? 'warn' : 'neutral'} />
        <StatCard label={t.onLeave} value={stats?.onLeaveToday} icon={HeartPulse} />
        <div className="grid grid-cols-2 gap-4">
          <StatCard label={t.exits} value={stats?.exitsToday} icon={DoorOpen} />
          <StatCard label={t.stays} value={stats?.staysToday} icon={Home} />
        </div>
      </div>

      {hasData && (
        <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-3">
          <Card
            title="Κάλυψη επόμενων 7 ημερών"
            className="lg:col-span-2"
            actions={<Link to="/schedule" className="text-sm text-brand-700 hover:underline dark:text-brand-300">{el.nav.schedule}</Link>}
          >
            {coverage && <CoverageSummary days={coverage} />}
          </Card>
          <Card
            title="Δικαιοσύνη μήνα"
            actions={
              <Link to="/statistics" className="inline-flex items-center gap-1 text-sm text-brand-700 hover:underline dark:text-brand-300">
                <BarChart3 className="h-4 w-4" aria-hidden /> {el.nav.statistics}
              </Link>
            }
          >
            {fairness && (fairness.assignments === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">Δεν υπάρχουν υπηρεσίες αυτόν τον μήνα.</p>
            ) : (
              <>
                <div className="flex items-center gap-3">
                  <span className="text-3xl font-semibold tabular-nums">{fairness.score ?? '—'}</span>
                  <span className="text-sm text-slate-500">/100</span>
                  {fairness.score != null && <Badge tone={scoreTone(fairness.score)}>{fairness.score >= 90 ? 'Δίκαιη κατανομή' : fairness.score >= 70 ? 'Μικρές αποκλίσεις' : 'Χρειάζεται εξισορρόπηση'}</Badge>}
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  {fairness.assignments} αναθέσεις · {fairness.imbalanced === 0 ? 'όλοι εντός δίκαιου μεριδίου' : `${fairness.imbalanced} εκτός δίκαιου μεριδίου`}
                </p>
                <LoadList title="Περισσότερες από το μερίδιο" rows={fairness.over} />
                <LoadList title="Λιγότερες από το μερίδιο" rows={fairness.under} />
              </>
            ))}
          </Card>
        </div>
      )}

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card title={t.upcoming} className="lg:col-span-2">
          {stats?.upcoming.length ? (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {stats.upcoming.map((a) => (
                <li key={a.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                  <span className="font-medium">{a.soldierNameSnapshot}</span>
                  <span className="text-slate-500 dark:text-slate-400">
                    {a.dutyNameSnapshot} · {formatDateEl(a.date, 'EEE dd/MM')} {a.start.slice(11)}–{a.end.slice(11)}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-slate-500 dark:text-slate-400">{t.noUpcoming}</p>
          )}
        </Card>

        <div className="space-y-6">
          <Card title={t.gettingStarted}>
            <ol className="space-y-2 text-sm">
              {steps.map((s) => (
                <li key={s.label} className="flex items-center gap-2">
                  {s.done ? <CheckCircle2 className="h-4 w-4 text-brand-600" aria-label="Ολοκληρώθηκε" /> : <Circle className="h-4 w-4 text-slate-300" aria-label="Εκκρεμεί" />}
                  {s.to && !s.done ? (
                    <Link to={s.to} className="text-brand-700 hover:underline dark:text-brand-300">{s.label}</Link>
                  ) : (
                    <span className={s.done ? 'text-slate-400 line-through' : ''}>{s.label}</span>
                  )}
                </li>
              ))}
            </ol>
          </Card>

          <Card title={t.quickActions}>
            <div className="flex flex-wrap gap-2">
              {[
                { to: '/schedule/new', label: el.nav.newSchedule, icon: CalendarPlus },
                { to: '/schedule', label: el.nav.schedule, icon: CalendarDays },
                { to: '/soldiers?new=1', label: 'Νέος στρατιώτης', icon: UserPlus },
                { to: '/duties?new=1', label: 'Νέα υπηρεσία', icon: ClipboardPlus },
                { to: '/settings', label: el.settings.backup, icon: DatabaseBackup },
              ].map(({ to, label, icon: Icon }) => (
                <Link key={to} to={to} className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800">
                  <Icon className="h-4 w-4" aria-hidden />
                  {label}
                </Link>
              ))}
            </div>
          </Card>

          <Card title={t.activity} actions={<Link to="/history" className="text-sm text-brand-700 hover:underline dark:text-brand-300">Όλο το ιστορικό</Link>}>
            {stats?.recentActivity.length ? (
              <ul className="space-y-2 text-sm">
                {stats.recentActivity.map((a) => (
                  <li key={a.id}>
                    <div>{a.message}</div>
                    <div className="text-xs text-slate-400">{formatDateTimeEl(a.timestamp)}</div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-slate-500 dark:text-slate-400">{t.noActivity}</p>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}

function CoverageSummary({ days }: { days: { label: string; required: number; assigned: number }[] }) {
  const required = days.reduce((sum, d) => sum + d.required, 0);
  const gaps = days.reduce((sum, d) => sum + d.required - d.assigned, 0);
  if (required === 0) return <p className="text-sm text-slate-500 dark:text-slate-400">Καμία ενεργή υπηρεσία τις επόμενες 7 ημέρες.</p>;
  return (
    <>
      <p className={gaps ? 'mb-2 text-sm text-red-700 dark:text-red-300' : 'mb-2 text-sm text-brand-700 dark:text-brand-300'}>
        {gaps ? `${gaps} από ${required} θέσεις χωρίς στρατιώτη.` : `Όλες οι ${required} θέσεις είναι καλυμμένες.`}
      </p>
      <LazyCoverageChart data={days} />
    </>
  );
}

function LoadList({ title, rows }: { title: string; rows: LoadedSoldier[] }) {
  if (!rows.length) return null;
  return (
    <div className="mt-3">
      <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">{title}</div>
      <ul className="mt-1 space-y-1 text-sm">
        {rows.map((r) => (
          <li key={r.soldierId} className="flex justify-between gap-2">
            <Link to={`/soldiers/${r.soldierId}`} className="truncate hover:underline">{r.name}</Link>
            <span className="tabular-nums text-slate-500">
              {r.total} <span className="text-xs">(~{r.expected.toLocaleString('el-GR', { maximumFractionDigits: 1 })})</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
