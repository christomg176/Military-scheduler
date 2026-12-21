import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Link } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, Lock, UserRoundPen } from 'lucide-react';
import { db } from '../../db/schema';
import { VIOLATION_REASONS, type ViolationCode } from '../../engine';
import { useAllSoldiers } from '../../hooks/useData';
import { el } from '../../i18n/el';
import { addDaysIso, formatDateEl, formatDateTimeEl, isIsoDate, todayIso } from '../../lib/dates';
import { finalizedDays } from '../../services/editing';
import { assignmentsNeedingReplacement, replacementHistory } from '../../services/replacements';
import { assignmentsBetween } from '../../services/scheduling';
import { Button } from '../../ui/components/Button';
import { Card } from '../../ui/components/Card';
import { SelectField, TextField } from '../../ui/components/form';
import { PageHeader } from '../../ui/components/PageHeader';
import type { Assignment } from '../../validation/schemas';
import { ReplaceDialog } from './ReplaceDialog';

type Target = { assignment: Assignment; violations: ViolationCode[] };
type Horizon = '7' | '30' | '90';

export function ReplacementsPage() {
  const soldiers = useAllSoldiers();
  const [target, setTarget] = useState<Target | null>(null);
  const nameOf = (a: Assignment) => soldiers?.find((s) => s.id === a.soldierId)?.fullName ?? a.soldierNameSnapshot;

  return (
    <>
      <PageHeader title={el.nav.replacements} subtitle="Αντικατάσταση στρατιώτη σε υπηρεσία, με προτάσεις κατά δικαιοσύνη και πλήρες ιστορικό." />
      <div className="space-y-6">
        <NeedsCard nameOf={nameOf} onReplace={setTarget} />
        <ByDayCard nameOf={nameOf} onReplace={setTarget} />
        <HistoryCard />
      </div>
      {target && <ReplaceDialog assignment={target.assignment} violations={target.violations} currentName={nameOf(target.assignment)} onClose={() => setTarget(null)} />}
    </>
  );
}

function ReplaceButton({ a, locked, finalized, onClick }: { a: Assignment; locked: boolean; finalized: boolean; onClick: () => void }) {
  if (finalized) return <span className="text-xs text-slate-500">Οριστικοποιημένη ημέρα</span>;
  if (locked) {
    return (
      <span className="inline-flex items-center gap-1 text-xs text-slate-500">
        <Lock className="h-3.5 w-3.5" aria-hidden /> Κλειδωμένη · <Link to={`/schedule?view=day&date=${a.date}`} className="underline">ξεκλείδωμα στο πρόγραμμα</Link>
      </span>
    );
  }
  return (
    <Button size="sm" variant="secondary" onClick={onClick} aria-label={`Αντικατάσταση: ${a.dutyNameSnapshot} ${formatDateEl(a.date, 'dd/MM')}, ${a.soldierNameSnapshot}`}>
      <UserRoundPen className="h-4 w-4" aria-hidden /> Αντικατάσταση
    </Button>
  );
}

function NeedsCard({ nameOf, onReplace }: { nameOf: (a: Assignment) => string; onReplace: (t: Target) => void }) {
  const [horizon, setHorizon] = useState<Horizon>('30');
  const today = todayIso();
  const to = addDaysIso(today, Number(horizon) - 1);
  const rows = useLiveQuery(() => assignmentsNeedingReplacement(db, today, to), [today, to]);
  return (
    <Card
      title={`Χρειάζονται αντικατάσταση${rows ? ` (${rows.length})` : ''}`}
      actions={<SelectField<Horizon> label="Διάστημα" value={horizon} onChange={setHorizon} options={[{ value: '7', label: 'Επόμενες 7 ημέρες' }, { value: '30', label: 'Επόμενες 30 ημέρες' }, { value: '90', label: 'Επόμενες 90 ημέρες' }]} />}
    >
      <p className="mb-3 text-sm text-slate-500">Υπηρεσίες από σήμερα, που ο στρατιώτης τους δεν μπορεί πλέον να εκτελέσει (άδεια, εξοδούχος, κανόνες…).</p>
      {!rows ? (
        <p className="text-sm text-slate-500">{el.common.loading}</p>
      ) : rows.length === 0 ? (
        <p className="flex items-center gap-2 text-sm text-brand-700 dark:text-brand-300"><CheckCircle2 className="h-4 w-4" aria-hidden /> Καμία υπηρεσία δεν χρειάζεται αντικατάσταση.</p>
      ) : (
        <ul className="divide-y divide-slate-100 dark:divide-slate-800">
          {rows.map(({ assignment: a, violations, finalized }) => (
            <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 py-2 text-sm">
              <span>
                <span className="font-medium capitalize">{formatDateEl(a.date, 'EEE dd/MM')}</span> · {a.dutyNameSnapshot} · <strong>{nameOf(a)}</strong>
                <span className="flex items-center gap-1 text-xs text-red-700 dark:text-red-300"><AlertTriangle className="h-3 w-3" aria-hidden /> {violations.map((v) => VIOLATION_REASONS[v]).join(', ')}</span>
              </span>
              <ReplaceButton a={a} locked={a.isLocked} finalized={finalized} onClick={() => onReplace({ assignment: a, violations })} />
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function ByDayCard({ nameOf, onReplace }: { nameOf: (a: Assignment) => string; onReplace: (t: Target) => void }) {
  const [date, setDate] = useState(todayIso());
  const valid = isIsoDate(date);
  const data = useLiveQuery(async () => {
    if (!valid) return null;
    const [rows, closed] = await Promise.all([assignmentsBetween(db, date, date), finalizedDays(db, date, date)]);
    return { rows: rows.sort((a, b) => a.start.localeCompare(b.start) || a.dutyNameSnapshot.localeCompare(b.dutyNameSnapshot, 'el')), finalized: closed.has(date) };
  }, [date, valid]);
  return (
    <Card title="Αντικατάσταση σε άλλη υπηρεσία">
      <div className="mb-3 flex flex-wrap items-end gap-3">
        <TextField label="Ημέρα" type="date" value={date} onChange={setDate} />
        <p className="pb-2 text-sm text-slate-500">Π.χ. όταν ένας στρατιώτης ζητά να τον καλύψει κάποιος άλλος.</p>
      </div>
      {!data ? null : data.rows.length === 0 ? (
        <p className="text-sm text-slate-500">Δεν υπάρχουν αναθέσεις αυτή την ημέρα.</p>
      ) : (
        <ul className="divide-y divide-slate-100 dark:divide-slate-800">
          {data.rows.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 py-2 text-sm">
              <span>
                {a.dutyNameSnapshot} <span className="text-slate-500">{a.start.slice(11)}–{a.end.slice(11)}</span> · <strong>{nameOf(a)}</strong>
              </span>
              <ReplaceButton a={a} locked={a.isLocked} finalized={data.finalized} onClick={() => onReplace({ assignment: a, violations: [] })} />
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function HistoryCard() {
  const rows = useLiveQuery(() => replacementHistory(db), []);
  const [query, setQuery] = useState('');
  const q = query.trim().toLocaleLowerCase('el');
  const shown = (rows ?? []).filter((r) => !q || `${r.originalName} ${r.replacementName} ${r.dutyName} ${r.record.reason}`.toLocaleLowerCase('el').includes(q));
  return (
    <Card title={`Ιστορικό αντικαταστάσεων${rows ? ` (${rows.length})` : ''}`}>
      <input type="search" className="input mb-3 max-w-sm" placeholder="Αναζήτηση (όνομα, υπηρεσία, αιτία)" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Αναζήτηση στο ιστορικό αντικαταστάσεων" />
      {!rows ? (
        <p className="text-sm text-slate-500">{el.common.loading}</p>
      ) : shown.length === 0 ? (
        <p className="text-sm text-slate-500">{rows.length ? 'Κανένα αποτέλεσμα.' : 'Δεν έχουν γίνει αντικαταστάσεις ακόμα.'}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] text-sm">
            <thead className="text-left text-xs text-slate-500">
              <tr>
                <th className="py-2 pr-4 font-semibold">Ημέρα υπηρεσίας</th>
                <th className="py-2 pr-4 font-semibold">Υπηρεσία</th>
                <th className="py-2 pr-4 font-semibold">Αρχικός</th>
                <th className="py-2 pr-4 font-semibold">Αντικαταστάτης</th>
                <th className="py-2 pr-4 font-semibold">Αιτία</th>
                <th className="py-2 pr-4 font-semibold">Καταχώριση</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {shown.map((r) => (
                <tr key={r.record.id}>
                  <td className="py-1.5 pr-4 capitalize">{formatDateEl(r.record.date, 'EEE dd/MM/yyyy')}</td>
                  <td className="py-1.5 pr-4">{r.dutyName}</td>
                  <td className="py-1.5 pr-4"><Link to={`/soldiers/${r.record.originalSoldierId}`} className="hover:underline">{r.originalName}</Link></td>
                  <td className="py-1.5 pr-4 font-medium"><Link to={`/soldiers/${r.record.replacementSoldierId}`} className="hover:underline">{r.replacementName}</Link></td>
                  <td className="py-1.5 pr-4 text-slate-500">{r.record.reason || '—'}</td>
                  <td className="py-1.5 pr-4 text-xs text-slate-500">{formatDateTimeEl(r.record.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
