import { Fragment, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { AlertTriangle, BarChart3, CalendarPlus, ChevronDown, ChevronRight, Clock, FileDown, Scale, Sigma, TriangleAlert } from 'lucide-react';
import { db } from '../../db/schema';
import { MAX_PERIOD_DAYS } from '../../engine';
import { el } from '../../i18n/el';
import { addDaysIso, addMonthsIso, endOfMonthIso, formatDateEl, isIsoDate, startOfMonthIso, todayIso } from '../../lib/dates';
import { cn } from '../../lib/cn';
import { scoreTone } from '../../lib/score';
import { nextSort, type SortDir } from '../../lib/sort';
import { loadStatistics, SHORT_REST_HOURS, type SoldierScope, type SoldierStatRow, type StatisticsData } from '../../services/statistics';
import { Badge } from '../../ui/components/Badge';
import { Button } from '../../ui/components/Button';
import { Card } from '../../ui/components/Card';
import { EmptyState } from '../../ui/components/EmptyState';
import { SelectField, TextField, Toggle } from '../../ui/components/form';
import { PageHeader } from '../../ui/components/PageHeader';
import { SortHeader } from '../../ui/components/SortHeader';
import { StatCard } from '../../ui/components/StatCard';
import { CategoryStackChart, CategoryTotalsChart, RestChart, SoldierBarChart, TrendChart } from '../../ui/charts/Charts';
import { IMBALANCE_COLORS, type ChartRow } from '../../ui/charts/chartModel';

const fmt = (n: number | null | undefined, digits = 1) => (n == null ? '—' : n.toLocaleString('el-GR', { maximumFractionDigits: digits }));
const signed = (n: number) => `${n > 0 ? '+' : ''}${fmt(n)}`;

function quickRanges(): { label: string; from: string; to: string }[] {
  const today = todayIso();
  const month = startOfMonthIso(today);
  const prev = addMonthsIso(month, -1);
  return [
    { label: 'Αυτός ο μήνας', from: month, to: endOfMonthIso(month) },
    { label: 'Προηγούμενος μήνας', from: prev, to: endOfMonthIso(prev) },
    { label: 'Τελευταίες 30 ημέρες', from: addDaysIso(today, -29), to: today },
    { label: 'Τελευταίοι 3 μήνες', from: addMonthsIso(month, -2), to: endOfMonthIso(month) },
    { label: 'Φέτος', from: `${today.slice(0, 4)}-01-01`, to: `${today.slice(0, 4)}-12-31` },
  ];
}

// ── Metrics shown in the per-soldier chart ──────────────────────────────────

type Metric = 'total' | 'difficult' | 'easy' | 'night' | 'weekend' | 'hours' | 'history' | 'score' | 'restMin' | `cat:${string}`;

const METRICS: { value: Metric; label: string }[] = [
  { value: 'total', label: 'Σύνολο υπηρεσιών (με δίκαιο μερίδιο)' },
  { value: 'difficult', label: 'Δύσκολες' },
  { value: 'easy', label: 'Εύκολες' },
  { value: 'night', label: 'Νυχτερινές' },
  { value: 'weekend', label: 'Σαββατοκύριακα' },
  { value: 'hours', label: 'Ώρες υπηρεσίας' },
  { value: 'history', label: 'Ιστορικό φορτίο (πριν την περίοδο)' },
  { value: 'score', label: 'Σκορ δικαιοσύνης' },
  { value: 'restMin', label: 'Ελάχιστη ανάπαυση (ώρες)' },
];

function metricValue(r: SoldierStatRow, m: Metric): number | null {
  if (m.startsWith('cat:')) return r.byCategory[m.slice(4)] ?? 0;
  switch (m) {
    case 'history':
      return r.historyCount;
    case 'score':
      return r.score;
    case 'restMin':
      return r.rest.min;
    default:
      return r[m as 'total' | 'difficult' | 'easy' | 'night' | 'weekend' | 'hours'];
  }
}

// ── Table ───────────────────────────────────────────────────────────────────

type SortKey = 'name' | 'total' | 'expected' | 'deviation' | 'difficult' | 'night' | 'weekend' | 'hours' | 'restMin' | 'restAvg' | 'history' | 'available' | 'score';

const sortValue: Record<SortKey, (r: SoldierStatRow) => number | string | null> = {
  name: (r) => r.name,
  total: (r) => r.total,
  expected: (r) => r.expectedTotal,
  deviation: (r) => r.deviation,
  difficult: (r) => r.difficult,
  night: (r) => r.night,
  weekend: (r) => r.weekend,
  hours: (r) => r.hours,
  restMin: (r) => r.rest.min,
  restAvg: (r) => r.rest.avg,
  history: (r) => r.historyCount,
  available: (r) => r.availableDays,
  score: (r) => r.score,
};

function compareRows(key: SortKey, dir: SortDir) {
  return (a: SoldierStatRow, b: SoldierStatRow) => {
    const va = sortValue[key](a);
    const vb = sortValue[key](b);
    // Missing values always last.
    if (va == null || vb == null) return va == null && vb == null ? a.name.localeCompare(b.name, 'el') : va == null ? 1 : -1;
    const c = typeof va === 'string' ? va.localeCompare(vb as string, 'el') : va - (vb as number);
    return (dir === 'asc' ? c : -c) || a.name.localeCompare(b.name, 'el');
  };
}

const IMBALANCE_TEXT = { over: 'Υπερφόρτωση', under: 'Υποφόρτωση', mix: 'Άνιση κατανομή ειδών' } as const;

function ImbalanceBadge({ r }: { r: SoldierStatRow }) {
  if (r.imbalance === 'none' || !r.direction) return null;
  return <Badge tone={r.imbalance === 'high' ? 'red' : 'amber'}>{IMBALANCE_TEXT[r.direction]}</Badge>;
}

function SoldierTable({ rows, fairness }: { rows: SoldierStatRow[]; fairness: boolean }) {
  const [sort, setSort] = useState<{ key: SortKey; dir: SortDir }>({ key: 'total', dir: 'desc' });
  const [onlyImbalanced, setOnlyImbalanced] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const visible = useMemo(() => rows.filter((r) => !onlyImbalanced || r.imbalance !== 'none').sort(compareRows(sort.key, sort.dir)), [rows, onlyImbalanced, sort]);
  const onSort = (k: SortKey) => setSort((s) => nextSort(s, k));
  const th = 'px-2 py-2 text-left whitespace-nowrap';
  const header = (label: string, column: SortKey, className = th) => <SortHeader label={label} column={column} sortKey={sort.key} dir={sort.dir} onSort={onSort} className={className} />;
  const columns = fairness ? 13 : 9;

  return (
    <Card
      title={`Αναλυτικά ανά στρατιώτη (${visible.length})`}
      actions={fairness && <Toggle label="Μόνο ανισορροπίες" checked={onlyImbalanced} onChange={setOnlyImbalanced} />}
    >
      {visible.length === 0 ? (
        <p className="text-sm text-slate-500">{onlyImbalanced ? 'Κανείς δεν απέχει από το δίκαιο μερίδιο.' : el.common.none}</p>
      ) : (
        <div className="max-h-[640px] overflow-auto">
          <table className="w-full min-w-[900px] text-sm">
            <thead className="sticky top-0 z-10 bg-white text-xs text-slate-500 dark:bg-slate-900">
              <tr>
                <th className="w-8" aria-label="Εξήγηση" />
                {header('Στρατιώτης', 'name')}
                {header('Σύνολο', 'total')}
                {fairness && header('Μερίδιο', 'expected')}
                {fairness && header('Απόκλιση', 'deviation')}
                {header('Δύσκολες', 'difficult')}
                {header('Νυχτερινές', 'night')}
                {header('ΣΚ', 'weekend')}
                {header('Ώρες', 'hours')}
                {header('Ελάχ. ανάπαυση', 'restMin')}
                {header('Μ.Ο. ανάπαυσης', 'restAvg')}
                {fairness && header('Ιστορικό', 'history')}
                {fairness && header('Διαθέσιμος', 'available')}
                {fairness && header('Σκορ', 'score')}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {visible.map((r) => {
                const expanded = open === r.soldierId;
                return (
                  <Fragment key={r.soldierId}>
                    <tr
                      className={cn(r.imbalance === 'high' && 'bg-red-50/70 dark:bg-red-950/30', r.imbalance === 'mild' && 'bg-amber-50/70 dark:bg-amber-950/20')}
                      data-imbalance={r.imbalance}
                    >
                      <td className="px-1 py-1.5">
                        {r.explanations.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setOpen(expanded ? null : r.soldierId)}
                            aria-expanded={expanded}
                            aria-label={`Εξήγηση για ${r.name}`}
                            className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
                          >
                            {expanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                          </button>
                        )}
                      </td>
                      <td className="px-2 py-1.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Link to={`/soldiers/${r.soldierId}`} className="font-medium text-brand-700 hover:underline dark:text-brand-300">
                            {r.name}
                          </Link>
                          {r.state === 'inactive' && <Badge>{el.status.inactive}</Badge>}
                          {r.state === 'deleted' && <Badge>{el.status.deleted}</Badge>}
                          <ImbalanceBadge r={r} />
                        </div>
                        <div className="text-xs text-slate-500">{[r.rank, r.department].filter(Boolean).join(' · ')}</div>
                      </td>
                      <td className="px-2 py-1.5 font-semibold tabular-nums">{r.total}</td>
                      {fairness && <td className="px-2 py-1.5 tabular-nums text-slate-500">{fmt(r.expectedTotal)}</td>}
                      {fairness && (
                        <td className={cn('px-2 py-1.5 tabular-nums', r.direction === 'over' && 'text-red-700 dark:text-red-300', r.direction === 'under' && 'text-amber-700 dark:text-amber-300')}>
                          {r.deviation == null ? '—' : signed(r.deviation)}
                        </td>
                      )}
                      <td className="px-2 py-1.5 tabular-nums">{r.difficult}</td>
                      <td className="px-2 py-1.5 tabular-nums">{r.night}</td>
                      <td className="px-2 py-1.5 tabular-nums">{r.weekend}</td>
                      <td className="px-2 py-1.5 tabular-nums">{fmt(r.hours)}</td>
                      <td className={cn('px-2 py-1.5 tabular-nums', r.rest.min != null && r.rest.min < SHORT_REST_HOURS && 'font-semibold text-red-700 dark:text-red-300')}>
                        {r.rest.min == null ? '—' : `${fmt(r.rest.min)} ώ.`}
                      </td>
                      <td className="px-2 py-1.5 tabular-nums">{r.rest.avg == null ? '—' : `${fmt(r.rest.avg)} ώ.`}</td>
                      {fairness && <td className="px-2 py-1.5 tabular-nums">{fmt(r.historyCount)}</td>}
                      {fairness && <td className="px-2 py-1.5 tabular-nums">{r.availableDays == null ? '—' : `${r.availableDays} ημ.`}</td>}
                      {fairness && <td className="px-2 py-1.5">{r.score == null ? '—' : <Badge tone={scoreTone(r.score)}>{r.score}</Badge>}</td>}
                    </tr>
                    {expanded && (
                      <tr className="bg-slate-50 dark:bg-slate-800/40">
                        <td />
                        <td colSpan={columns - 1} className="px-2 py-2">
                          <ul className="list-disc space-y-0.5 pl-5 text-xs text-slate-600 dark:text-slate-300">
                            {r.explanations.map((e) => (
                              <li key={e}>{e}</li>
                            ))}
                          </ul>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

// ── Charts ──────────────────────────────────────────────────────────────────

const MAX_STACK_CATEGORIES = 7;
const OTHER = 'Άλλες';

function Charts({ data }: { data: StatisticsData }) {
  const navigate = useNavigate();
  const [metric, setMetric] = useState<Metric>('total');
  const metrics = useMemo(() => [...METRICS.filter((m) => data.fairnessAvailable || !['history', 'score'].includes(m.value)), ...data.categories.map((c) => ({ value: `cat:${c.name}` as Metric, label: `Κατηγορία: ${c.name}` }))], [data]);
  const current = metrics.some((m) => m.value === metric) ? metric : 'total';
  const label = metrics.find((m) => m.value === current)!.label.replace(/ \(.*\)$/, '');

  const chartRows: ChartRow[] = data.rows
    .map((r) => ({ r, v: metricValue(r, current) }))
    .filter((x): x is { r: SoldierStatRow; v: number } => x.v != null)
    .sort((a, b) => b.v - a.v || a.r.name.localeCompare(b.r.name, 'el'))
    .map(({ r, v }) => ({
      id: r.soldierId,
      name: r.name,
      value: v,
      expected: current === 'total' ? r.expectedTotal : undefined,
      tone: current === 'restMin' ? (v < SHORT_REST_HOURS ? 'high' : 'none') : r.imbalance,
    }));

  const top = data.categories.slice(0, MAX_STACK_CATEGORIES);
  const rest = data.categories.slice(MAX_STACK_CATEGORIES);
  const stackCategories = rest.length ? [...top, { name: OTHER, color: '#94a3b8', count: rest.reduce((s, c) => s + c.count, 0) }] : top;
  const stackRows = data.rows
    .filter((r) => r.total > 0)
    .map((r) => {
      const row: Record<string, number | string> & { id: string; name: string } = { id: r.soldierId, name: r.name };
      for (const c of top) row[c.name] = r.byCategory[c.name] ?? 0;
      if (rest.length) row[OTHER] = rest.reduce((s, c) => s + (r.byCategory[c.name] ?? 0), 0);
      return row;
    });
  const shortRests = data.rest[0]?.count ?? 0;

  return (
    <>
      <Card
        title="Ανά στρατιώτη"
        className="mb-4"
        actions={<SelectField label="Μέτρηση" value={current} onChange={setMetric} options={metrics} className="w-64" />}
      >
        <p className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
          {current === 'restMin' ? (
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full" style={{ background: IMBALANCE_COLORS.high }} aria-hidden /> κάτω από {SHORT_REST_HOURS} ώρες
            </span>
          ) : (
            [
              ['none', 'εντός δίκαιου μεριδίου'],
              ['mild', 'μικρή απόκλιση'],
              ['high', 'μεγάλη απόκλιση'],
            ].map(([tone, text]) => (
              <span key={tone} className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: IMBALANCE_COLORS[tone as keyof typeof IMBALANCE_COLORS] }} aria-hidden /> {text}
              </span>
            ))
          )}
          <span>Πατήστε μια μπάρα για το προφίλ του στρατιώτη.</span>
        </p>
        {chartRows.length ? (
          <div className="max-h-[560px] overflow-y-auto">
            <SoldierBarChart data={chartRows} metricLabel={label} showExpected={current === 'total' && data.fairnessAvailable} onSelect={(id) => navigate(`/soldiers/${id}`)} />
          </div>
        ) : (
          <p className="text-sm text-slate-500">Δεν υπάρχουν τιμές για αυτή τη μέτρηση.</p>
        )}
      </Card>

      <div className="mb-4 grid gap-4 lg:grid-cols-2">
        <Card title="Κατανομή κατηγοριών">
          {data.categories.length ? <CategoryTotalsChart data={data.categories} /> : <p className="text-sm text-slate-500">Καμία υπηρεσία στην περίοδο.</p>}
        </Card>
        <Card title="Ανάπαυση μεταξύ διαδοχικών υπηρεσιών">
          <p className="mb-2 text-xs text-slate-500">
            {shortRests ? `${shortRests} ${shortRests === 1 ? 'διάστημα' : 'διαστήματα'} κάτω από ${SHORT_REST_HOURS} ώρες.` : `Κανένα διάστημα κάτω από ${SHORT_REST_HOURS} ώρες.`}
          </p>
          <RestChart data={data.rest} />
        </Card>
      </div>

      <Card title={data.trendUnit === 'week' ? 'Φόρτος ανά εβδομάδα' : 'Φόρτος ανά μήνα'} className="mb-4">
        <TrendChart data={data.trend} />
      </Card>

      {stackRows.length > 0 && data.categories.length > 1 && (
        <Card title="Κατηγορίες ανά στρατιώτη" className="mb-4">
          <p className="mb-2 text-xs text-slate-500">Δείχνει αν κάποιος παίρνει συνέχεια την ίδια υπηρεσία.</p>
          <div className="max-h-[560px] overflow-y-auto">
            <CategoryStackChart data={stackRows} categories={stackCategories} />
          </div>
        </Card>
      )}
    </>
  );
}

// ── Page ────────────────────────────────────────────────────────────────────

export function StatisticsPage() {
  const [params, setParams] = useSearchParams();
  const month = startOfMonthIso(todayIso());
  const from = isIsoDate(params.get('from')) ? params.get('from')! : month;
  const to = isIsoDate(params.get('to')) ? params.get('to')! : endOfMonthIso(month);
  const scope: SoldierScope = params.get('scope') === 'active' ? 'active' : 'all';
  const department = params.get('dept') || null;
  const valid = from <= to;

  const update = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v == null || v === '') next.delete(k);
      else next.set(k, v);
    }
    setParams(next, { replace: true });
  };

  const data = useLiveQuery(() => (valid ? loadStatistics(db, { from, to, scope, department }) : null), [from, to, scope, department, valid]);
  const s = data?.summary;
  const hasAny = !!data && (data.rows.length > 0 || data.summary.assignments > 0);

  return (
    <>
      <PageHeader
        title={el.nav.statistics}
        subtitle="Πώς μοιράστηκαν οι υπηρεσίες: σύνολα, δύσκολες, νυχτερινές, ανάπαυση και απόκλιση από το δίκαιο μερίδιο κάθε στρατιώτη."
        actions={
          valid && (
            <Link to={`/export?from=${from}&to=${to}`} className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800">
              <FileDown className="h-4 w-4" aria-hidden /> Εξαγωγή
            </Link>
          )
        }
      />

      <Card title="Φίλτρα" className="mb-4">
        <div className="flex flex-wrap items-end gap-3">
          <TextField label="Από" type="date" value={from} onChange={(v) => isIsoDate(v) && update({ from: v })} />
          <TextField label="Έως" type="date" value={to} onChange={(v) => isIsoDate(v) && update({ to: v })} error={valid ? undefined : 'Η λήξη πρέπει να είναι μετά την έναρξη.'} />
          <SelectField
            label="Τμήμα"
            value={department ?? ''}
            onChange={(v) => update({ dept: v || null })}
            options={[{ value: '', label: 'Όλα τα τμήματα' }, ...(data?.departments ?? (department ? [department] : [])).map((d) => ({ value: d, label: d }))]}
            className="w-48"
          />
          <SelectField
            label="Στρατιώτες"
            value={scope}
            onChange={(v) => update({ scope: v === 'active' ? 'active' : null })}
            options={[
              { value: 'all', label: 'Όλοι όσοι είχαν υπηρεσία' },
              { value: 'active', label: 'Μόνο ενεργοί' },
            ]}
            className="w-56"
          />
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          {quickRanges().map((r) => (
            <Button key={r.label} size="sm" variant={r.from === from && r.to === to ? 'primary' : 'secondary'} onClick={() => update({ from: r.from, to: r.to })}>
              {r.label}
            </Button>
          ))}
        </div>
        {valid && <p className="mt-3 text-sm text-slate-600 dark:text-slate-300">Περίοδος {formatDateEl(from, 'dd/MM/yyyy')} – {formatDateEl(to, 'dd/MM/yyyy')}{data ? ` (${data.periodDays} ημέρες)` : ''}.</p>}
      </Card>

      {!valid ? null : !data ? (
        <p className="text-sm text-slate-500">{el.common.loading}</p>
      ) : !hasAny ? (
        <EmptyState icon={BarChart3} title="Δεν υπάρχουν δεδομένα για την περίοδο" action={<Link to="/schedule/new" className="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-3 py-2 text-sm font-medium text-white hover:bg-brand-700"><CalendarPlus className="h-4 w-4" aria-hidden /> {el.nav.newSchedule}</Link>}>
          Δεν υπάρχουν στρατιώτες ή υπηρεσίες για τα φίλτρα που επιλέξατε.
        </EmptyState>
      ) : (
        <>
          {!data.fairnessAvailable && (
            <div className="mb-4 flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200" role="status">
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />
              Το δίκαιο μερίδιο και το σκορ υπολογίζονται για περιόδους έως {MAX_PERIOD_DAYS} ημέρες. Εμφανίζονται μόνο τα σύνολα.
            </div>
          )}

          <div className="mb-4 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              label="Δείκτης δικαιοσύνης"
              value={s?.fairnessScore == null ? '—' : `${s.fairnessScore}/100`}
              icon={Scale}
              tone={s?.fairnessScore == null ? 'neutral' : s.fairnessScore >= 90 ? 'good' : s.fairnessScore >= 70 ? 'warn' : 'bad'}
              hint={s?.coverage ? `Κάλυψη ${s.coverage.filled}/${s.coverage.required} θέσεων` : undefined}
            />
            <StatCard label="Αναθέσεις" value={s?.assignments} icon={Sigma} hint={s ? `${fmt(s.hours)} ώρες · ${s.soldiers} στρατιώτες` : undefined} />
            <StatCard label="Μ.Ο. ανά στρατιώτη" value={fmt(s?.mean)} icon={Clock} hint={s ? `ελάχ. ${s.min} · μέγ. ${s.max} · τυπ. απόκλιση ${fmt(s.stdDev)}` : undefined} />
            <StatCard
              label="Ανισορροπίες"
              value={data.fairnessAvailable ? s?.imbalanced : '—'}
              icon={TriangleAlert}
              tone={!s?.imbalanced ? 'good' : s.highImbalance ? 'bad' : 'warn'}
              hint={data.fairnessAvailable && s ? (s.highImbalance ? `${s.highImbalance} με μεγάλη απόκλιση` : 'στρατιώτες εκτός δίκαιου μεριδίου') : undefined}
            />
          </div>

          <Charts data={data} />
          <SoldierTable rows={data.rows} fairness={data.fairnessAvailable} />
          {data.fairnessAvailable && (
            <p className="mt-3 text-xs text-slate-500">
              Δίκαιο μερίδιο: οι υπηρεσίες της περιόδου μοιρασμένες αναλογικά με τις ημέρες που ο καθένας ήταν διαθέσιμος και τις υπηρεσίες που μπορεί να εκτελέσει. Ιστορικό: υπηρεσίες τις {data.lookbackDays} ημέρες πριν την περίοδο. Τα βάρη ορίζονται στα <Link to="/fairness" className="underline">{el.nav.fairness}</Link>.
            </p>
          )}
        </>
      )}
    </>
  );
}
