import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Link, useSearchParams } from 'react-router-dom';
import type { ActivityKind } from '../db/activity';
import { db } from '../db/schema';
import { el } from '../i18n/el';
import { formatDateEl, formatDateTimeEl } from '../lib/dates';
import { scoreTone } from '../lib/score';
import { Badge } from '../ui/components/Badge';
import { Button } from '../ui/components/Button';
import { SelectField } from '../ui/components/form';
import { PageHeader } from '../ui/components/PageHeader';
import { Tabs } from '../ui/components/Tabs';

type View = 'activity' | 'runs' | 'finalized';
const VIEWS: { value: View; label: string }[] = [
  { value: 'activity', label: 'Δραστηριότητα' },
  { value: 'runs', label: 'Δημιουργίες προγράμματος' },
  { value: 'finalized', label: 'Οριστικοποιήσεις' },
];

const KIND_LABEL: Record<ActivityKind, string> = {
  schedule: 'Πρόγραμμα',
  replacement: 'Αντικαταστάσεις',
  availability: 'Διαθεσιμότητα',
  exit: 'Εξοδούχοι / Αδειούχοι',
  soldier: 'Στρατιώτες',
  duty: 'Υπηρεσίες',
  import: 'Εισαγωγή',
  export: 'Εξαγωγή',
  backup: 'Αντίγραφα ασφαλείας',
  restore: 'Επαναφορά',
  clear: 'Διαγραφή δεδομένων',
};

const MODE_LABEL: Record<string, string> = {
  replace: 'Νέο πρόγραμμα (αντικατάσταση)',
  keep: 'Συμπλήρωση κενών',
  partial: 'Μερική αναδημιουργία',
};

const PAGE = 100;

const span = (from: string, to: string) => (from === to ? formatDateEl(from, 'dd/MM/yyyy') : `${formatDateEl(from, 'dd/MM')} – ${formatDateEl(to, 'dd/MM/yyyy')}`);

export function HistoryPage() {
  const [sp, setSp] = useSearchParams();
  const view = (VIEWS.some((v) => v.value === sp.get('view')) ? sp.get('view') : 'activity') as View;
  return (
    <>
      <PageHeader title={el.nav.history} subtitle="Όλες οι ενέργειες που έγιναν στην εφαρμογή, τα προγράμματα που δημιουργήθηκαν και οι οριστικοποιήσεις." />
      <Tabs label="Ιστορικό" tabs={VIEWS} value={view} onChange={(v) => setSp({ view: v })} />
      <div className="mt-4">
        {view === 'activity' && <ActivityView />}
        {view === 'runs' && <RunsView />}
        {view === 'finalized' && <FinalizedView />}
      </div>
    </>
  );
}

function ActivityView() {
  const [kind, setKind] = useState<ActivityKind | 'all'>('all');
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const rows = useLiveQuery(() => db.activityLog.orderBy('timestamp').reverse().toArray(), []);
  const q = query.trim().toLocaleLowerCase('el');
  const filtered = (rows ?? []).filter((r) => (kind === 'all' || r.kind === kind) && (!q || r.message.toLocaleLowerCase('el').includes(q)));
  const shown = filtered.slice(0, limit);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <SelectField<ActivityKind | 'all'>
          label="Κατηγορία"
          value={kind}
          onChange={(v) => { setKind(v); setLimit(PAGE); }}
          options={[{ value: 'all', label: 'Όλες' }, ...(Object.keys(KIND_LABEL) as ActivityKind[]).map((k) => ({ value: k, label: KIND_LABEL[k] }))]}
        />
        <label className="min-w-48 flex-1">
          <span className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300">Αναζήτηση</span>
          <input type="search" className="input" value={query} onChange={(e) => { setQuery(e.target.value); setLimit(PAGE); }} placeholder="Κείμενο ενέργειας" />
        </label>
      </div>
      {!rows ? (
        <p className="text-sm text-slate-500">{el.common.loading}</p>
      ) : filtered.length === 0 ? (
        <p className="text-sm text-slate-500">Δεν υπάρχουν εγγραφές.</p>
      ) : (
        <>
          <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
            {shown.map((r) => (
              <li key={r.id} className="flex flex-wrap items-start justify-between gap-2 px-4 py-2 text-sm">
                <span className="min-w-0 flex-1">{r.message}</span>
                <span className="flex shrink-0 items-center gap-2 text-xs text-slate-500">
                  <Badge>{KIND_LABEL[r.kind as ActivityKind] ?? r.kind}</Badge>
                  <time dateTime={r.timestamp}>{formatDateTimeEl(r.timestamp)}</time>
                </span>
              </li>
            ))}
          </ul>
          <p className="text-xs text-slate-500">Εμφανίζονται {shown.length} από {filtered.length}.</p>
          {shown.length < filtered.length && <Button variant="secondary" onClick={() => setLimit(limit + PAGE)}>Εμφάνιση περισσότερων</Button>}
        </>
      )}
    </div>
  );
}

function RunsView() {
  const rows = useLiveQuery(() => db.schedulingHistory.orderBy('generationDate').reverse().toArray(), []);
  if (!rows) return <p className="text-sm text-slate-500">{el.common.loading}</p>;
  if (!rows.length) return <p className="text-sm text-slate-500">Δεν έχει δημιουργηθεί πρόγραμμα ακόμα. <Link to="/schedule/new" className="text-brand-700 underline">Νέο πρόγραμμα</Link></p>;
  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
      <table className="w-full min-w-[720px] text-sm">
        <thead className="bg-slate-50 text-left text-xs text-slate-500 dark:bg-slate-800/50">
          <tr>
            <th className="px-4 py-2 font-semibold">Δημιουργία</th>
            <th className="px-4 py-2 font-semibold">Περίοδος</th>
            <th className="px-4 py-2 font-semibold">Είδος</th>
            <th className="px-4 py-2 font-semibold">Δικαιοσύνη</th>
            <th className="px-4 py-2 font-semibold">Σύνοψη</th>
            <th className="px-4 py-2" />
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
          {rows.map((r) => {
            const mode = (r.configurationSnapshot as { mode?: string } | null)?.mode;
            return (
              <tr key={r.id}>
                <td className="px-4 py-2 text-xs text-slate-500">{formatDateTimeEl(r.generationDate)}</td>
                <td className="px-4 py-2">{span(r.periodStart, r.periodEnd)}</td>
                <td className="px-4 py-2">{(mode && MODE_LABEL[mode]) ?? '—'}</td>
                <td className="px-4 py-2">{r.fairnessScore != null ? <Badge tone={scoreTone(r.fairnessScore)}>{r.fairnessScore}/100</Badge> : '—'}</td>
                <td className="px-4 py-2 text-slate-600 dark:text-slate-300">{r.summary}</td>
                <td className="px-4 py-2 text-right"><Link to={`/schedule?view=week&date=${r.periodStart}`} className="text-brand-700 hover:underline dark:text-brand-300">Προβολή</Link></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function FinalizedView() {
  const rows = useLiveQuery(() => db.finalizedPeriods.orderBy('startDate').reverse().toArray(), []);
  if (!rows) return <p className="text-sm text-slate-500">{el.common.loading}</p>;
  if (!rows.length) return <p className="text-sm text-slate-500">Δεν υπάρχουν οριστικοποιημένα προγράμματα.</p>;
  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
      <table className="w-full min-w-[560px] text-sm">
        <thead className="bg-slate-50 text-left text-xs text-slate-500 dark:bg-slate-800/50">
          <tr>
            <th className="px-4 py-2 font-semibold">Περίοδος</th>
            <th className="px-4 py-2 font-semibold">Οριστικοποιήθηκε</th>
            <th className="px-4 py-2 font-semibold">Κλείδωσε αναθέσεις</th>
            <th className="px-4 py-2" />
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
          {rows.map((r) => (
            <tr key={r.id}>
              <td className="px-4 py-2 font-medium">{span(r.startDate, r.endDate)}</td>
              <td className="px-4 py-2 text-xs text-slate-500">{formatDateTimeEl(r.finalizedAt)}</td>
              <td className="px-4 py-2 tabular-nums">{r.lockedAssignmentIds.length}</td>
              <td className="px-4 py-2 text-right"><Link to={`/schedule?view=week&date=${r.startDate}`} className="text-brand-700 hover:underline dark:text-brand-300">Προβολή</Link></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
