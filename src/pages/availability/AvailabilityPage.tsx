import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Link } from 'react-router-dom';
import { CalendarOff, ChevronLeft, ChevronRight, Pencil, Plus, Trash2 } from 'lucide-react';
import { deleteAvailability } from '../../db/repositories/availability';
import { db } from '../../db/schema';
import { useAllSoldiers } from '../../hooks/useData';
import { el } from '../../i18n/el';
import { AVAILABILITY_COLOR, AVAILABILITY_TYPES } from '../../lib/availability';
import { cn } from '../../lib/cn';
import { addMonthsIso, dateRange, daysBetween, endOfMonthIso, formatDateEl, isWeekendDate, startOfMonthIso, todayIso } from '../../lib/dates';
import { toast } from '../../state/toast';
import { Badge, type BadgeTone } from '../../ui/components/Badge';
import { Button } from '../../ui/components/Button';
import { ConfirmDialog } from '../../ui/components/ConfirmDialog';
import { EmptyState } from '../../ui/components/EmptyState';
import { SelectField, Toggle } from '../../ui/components/form';
import { PageHeader } from '../../ui/components/PageHeader';
import { Tabs } from '../../ui/components/Tabs';
import type { Availability, AvailabilityType, Soldier } from '../../validation/schemas';
import { AvailabilityForm, type AvailabilityDraft } from './AvailabilityForm';

type View = 'list' | 'calendar';
type When = 'current' | 'past' | 'all';
type Editing = { record: Availability | null; draft?: AvailabilityDraft };

const typeTone = (t: AvailabilityType): BadgeTone => (t === 'restricted' ? 'amber' : t === 'medical' ? 'red' : t === 'leave' ? 'blue' : 'neutral');

export function AvailabilityPage() {
  const soldiers = useAllSoldiers();
  const records = useLiveQuery(() => db.availability.filter((a) => !a.deletedAt).toArray(), []);
  const [view, setView] = useState<View>('list');
  const [editing, setEditing] = useState<Editing | null>(null);
  const [toDelete, setToDelete] = useState<Availability | null>(null);
  const today = todayIso();
  const current = (records ?? []).filter((r) => r.startDate <= today && r.endDate >= today).length;

  return (
    <>
      <PageHeader
        title={el.nav.availability}
        subtitle="Άδειες, αναρρωτικές, απουσίες και προσωρινοί περιορισμοί. Ο προγραμματισμός τα σέβεται πάντα."
        actions={<Button onClick={() => setEditing({ record: null })}><Plus className="h-4 w-4" aria-hidden /> Νέα άδεια / απουσία</Button>}
      />
      <Tabs label="Προβολή" value={view} onChange={setView} tabs={[{ value: 'list', label: 'Λίστα', count: records?.length }, { value: 'calendar', label: 'Ημερολόγιο' }]} />
      <p className="mt-3 text-sm text-slate-500">{current} {current === 1 ? 'εγγραφή σε ισχύ' : 'εγγραφές σε ισχύ'} σήμερα.</p>
      {!records || !soldiers ? (
        <p className="mt-4 text-sm text-slate-500">{el.common.loading}</p>
      ) : view === 'list' ? (
        <ListView records={records} soldiers={soldiers} onEdit={(r) => setEditing({ record: r })} onDelete={setToDelete} />
      ) : (
        <CalendarView records={records} soldiers={soldiers} onEdit={(r) => setEditing({ record: r })} onAdd={(draft) => setEditing({ record: null, draft })} />
      )}
      {editing && soldiers && <AvailabilityForm record={editing.record} draft={editing.draft} soldiers={soldiers} onClose={() => setEditing(null)} />}
      <ConfirmDialog
        open={!!toDelete}
        title="Διαγραφή εγγραφής"
        confirmLabel={el.common.delete}
        danger
        onCancel={() => setToDelete(null)}
        onConfirm={async () => {
          if (!toDelete) return;
          await deleteAvailability(toDelete.id);
          toast.success('Η εγγραφή διαγράφηκε.');
          setToDelete(null);
        }}
      >
        {toDelete && (
          <p>
            {el.availability[toDelete.type]} του/της <strong>{soldiers?.find((s) => s.id === toDelete.soldierId)?.fullName}</strong>, {formatDateEl(toDelete.startDate, 'dd/MM/yyyy')} – {formatDateEl(toDelete.endDate, 'dd/MM/yyyy')}. Ο στρατιώτης θα θεωρείται ξανά διαθέσιμος.
          </p>
        )}
      </ConfirmDialog>
    </>
  );
}

function ListView({ records, soldiers, onEdit, onDelete }: { records: Availability[]; soldiers: Soldier[]; onEdit: (r: Availability) => void; onDelete: (r: Availability) => void }) {
  const [when, setWhen] = useState<When>('current');
  const [type, setType] = useState<AvailabilityType | 'all'>('all');
  const [query, setQuery] = useState('');
  const today = todayIso();
  const byId = useMemo(() => new Map(soldiers.map((s) => [s.id, s])), [soldiers]);
  const q = query.trim().toLocaleLowerCase('el');
  const rows = records
    .filter((r) => (when === 'all' ? true : when === 'current' ? r.endDate >= today : r.endDate < today))
    .filter((r) => type === 'all' || r.type === type)
    .filter((r) => !q || `${byId.get(r.soldierId)?.fullName ?? ''} ${r.reason}`.toLocaleLowerCase('el').includes(q))
    .sort((a, b) => (when === 'past' ? b.startDate.localeCompare(a.startDate) : a.startDate.localeCompare(b.startDate)));

  return (
    <div className="mt-4 space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <SelectField<When> label="Περίοδος" value={when} onChange={setWhen} options={[{ value: 'current', label: 'Σε ισχύ και επερχόμενες' }, { value: 'past', label: 'Παλαιότερες' }, { value: 'all', label: 'Όλες' }]} />
        <SelectField<AvailabilityType | 'all'> label="Τύπος" value={type} onChange={setType} options={[{ value: 'all', label: 'Όλοι οι τύποι' }, ...AVAILABILITY_TYPES.map((t) => ({ value: t, label: el.availability[t] }))]} />
        <label className="min-w-48 flex-1">
          <span className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300">Αναζήτηση</span>
          <input type="search" className="input" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Όνομα ή αιτιολογία" />
        </label>
      </div>
      {rows.length === 0 ? (
        <EmptyState icon={CalendarOff} title="Δεν υπάρχουν εγγραφές">Όταν ένας στρατιώτης πάρει άδεια ή απουσιάσει, καταχωρίστε το εδώ ώστε να μην του ανατεθούν υπηρεσίες.</EmptyState>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="bg-slate-50 text-left text-xs text-slate-500 dark:bg-slate-800/50">
              <tr>
                <th className="px-4 py-2 font-semibold">Στρατιώτης</th>
                <th className="px-4 py-2 font-semibold">Τύπος</th>
                <th className="px-4 py-2 font-semibold">Από</th>
                <th className="px-4 py-2 font-semibold">Έως</th>
                <th className="px-4 py-2 font-semibold">Ημέρες</th>
                <th className="px-4 py-2 font-semibold">Αιτιολογία</th>
                <th className="px-4 py-2 font-semibold">Κατάσταση</th>
                <th className="px-4 py-2 text-right font-semibold">Ενέργειες</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {rows.map((r) => {
                const s = byId.get(r.soldierId);
                const state = r.endDate < today ? 'Ολοκληρώθηκε' : r.startDate > today ? 'Προσεχώς' : 'Σε ισχύ';
                return (
                  <tr key={r.id}>
                    <td className="px-4 py-2 font-medium">
                      <Link to={`/soldiers/${r.soldierId}`} className="hover:underline">{s?.fullName ?? '(άγνωστος)'}</Link>
                      {s?.deletedAt && <Badge className="ml-2">διαγραμμένος</Badge>}
                    </td>
                    <td className="px-4 py-2"><Badge tone={typeTone(r.type)}>{el.availability[r.type]}</Badge></td>
                    <td className="px-4 py-2 tabular-nums">{formatDateEl(r.startDate, 'EEE dd/MM/yyyy')}</td>
                    <td className="px-4 py-2 tabular-nums">{formatDateEl(r.endDate, 'EEE dd/MM/yyyy')}</td>
                    <td className="px-4 py-2 tabular-nums">{daysBetween(r.startDate, r.endDate)}</td>
                    <td className="px-4 py-2 text-slate-500">{r.reason}</td>
                    <td className="px-4 py-2">{state === 'Σε ισχύ' ? <Badge tone="green">{state}</Badge> : <span className="text-slate-500">{state}</span>}</td>
                    <td className="px-4 py-2">
                      <div className="flex justify-end gap-1">
                        <Button size="sm" variant="ghost" onClick={() => onEdit(r)} aria-label={`Επεξεργασία: ${s?.fullName ?? ''} ${formatDateEl(r.startDate, 'dd/MM')}`}><Pencil className="h-4 w-4" /></Button>
                        <Button size="sm" variant="ghost" onClick={() => onDelete(r)} aria-label={`Διαγραφή: ${s?.fullName ?? ''} ${formatDateEl(r.startDate, 'dd/MM')}`}><Trash2 className="h-4 w-4 text-red-600" /></Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function CalendarView({ records, soldiers, onEdit, onAdd }: { records: Availability[]; soldiers: Soldier[]; onEdit: (r: Availability) => void; onAdd: (d: AvailabilityDraft) => void }) {
  const [month, setMonth] = useState(() => startOfMonthIso(todayIso()));
  const [onlyAbsent, setOnlyAbsent] = useState(false);
  const end = endOfMonthIso(month);
  const days = dateRange(month, end);
  const today = todayIso();
  const inMonth = records.filter((r) => r.startDate <= end && r.endDate >= month);
  const withRecords = new Set(inMonth.map((r) => r.soldierId));
  const rows = soldiers
    .filter((s) => (!s.deletedAt && s.status === 'active') || withRecords.has(s.id))
    .filter((s) => !onlyAbsent || withRecords.has(s.id))
    .sort((a, b) => a.fullName.localeCompare(b.fullName, 'el'));
  const recordOn = (soldierId: string, d: string) => {
    // An absence wins over a restriction on the same day.
    const hits = inMonth.filter((r) => r.soldierId === soldierId && r.startDate <= d && r.endDate >= d);
    return hits.find((r) => r.type !== 'restricted') ?? hits[0];
  };

  return (
    <div className="mt-4 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => setMonth(addMonthsIso(month, -1))} className="rounded-lg border border-slate-300 p-2 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800" aria-label="Προηγούμενος μήνας"><ChevronLeft className="h-4 w-4" /></button>
        <button type="button" onClick={() => setMonth(startOfMonthIso(todayIso()))} className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800">Τρέχων μήνας</button>
        <button type="button" onClick={() => setMonth(addMonthsIso(month, 1))} className="rounded-lg border border-slate-300 p-2 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800" aria-label="Επόμενος μήνας"><ChevronRight className="h-4 w-4" /></button>
        <h2 className="ml-1 text-lg font-semibold capitalize">{formatDateEl(month, 'LLLL yyyy')}</h2>
        <div className="ml-auto"><Toggle label="Μόνο όσοι έχουν εγγραφές" checked={onlyAbsent} onChange={setOnlyAbsent} /></div>
      </div>
      <ul className="flex flex-wrap gap-3 text-xs text-slate-600 dark:text-slate-300" aria-label="Υπόμνημα">
        {AVAILABILITY_TYPES.map((t) => (
          <li key={t} className="flex items-center gap-1"><span className={cn('h-3 w-3 rounded-sm', AVAILABILITY_COLOR[t])} aria-hidden />{el.availability[t]}</li>
        ))}
      </ul>
      {rows.length === 0 ? (
        <p className="text-sm text-slate-500">Κανένας στρατιώτης για εμφάνιση.</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <table className="border-collapse text-xs">
            <thead>
              <tr>
                <th className="sticky left-0 z-10 min-w-40 bg-slate-50 px-3 py-2 text-left font-semibold text-slate-500 dark:bg-slate-800">Στρατιώτης</th>
                {days.map((d) => (
                  <th key={d} className={cn('w-7 px-0.5 py-1 text-center font-medium', isWeekendDate(d) ? 'bg-slate-100 text-slate-600 dark:bg-slate-800' : 'text-slate-500', d === today && 'text-brand-700 underline dark:text-brand-300')}>
                    <div>{formatDateEl(d, 'EEEEE')}</div>
                    <div className="tabular-nums">{d.slice(8)}</div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((s) => (
                <tr key={s.id} className="border-t border-slate-100 dark:border-slate-800">
                  <th scope="row" className="sticky left-0 z-10 bg-white px-3 py-1 text-left font-medium dark:bg-slate-900">{s.fullName}</th>
                  {days.map((d) => {
                    const r = recordOn(s.id, d);
                    const label = `${s.fullName} ${formatDateEl(d, 'dd/MM')}: ${r ? el.availability[r.type] : 'διαθέσιμος'}`;
                    return (
                      <td key={d} className={cn('p-0.5', isWeekendDate(d) && 'bg-slate-50 dark:bg-slate-800/40')}>
                        <button
                          type="button"
                          aria-label={label}
                          title={r ? `${el.availability[r.type]}${r.reason ? `: ${r.reason}` : ''}` : 'Προσθήκη'}
                          onClick={() => (r ? onEdit(r) : onAdd({ soldierId: s.id, startDate: d, endDate: d }))}
                          className={cn('block h-6 w-6 rounded', r ? AVAILABILITY_COLOR[r.type] : 'hover:bg-brand-100 dark:hover:bg-brand-900/40')}
                        />
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-xs text-slate-500">Πατήστε ένα κενό κελί για νέα εγγραφή από εκείνη την ημέρα ή ένα χρωματιστό για επεξεργασία.</p>
    </div>
  );
}
