import { useState, type ReactNode } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowLeftRight, Lock, MoveRight, Trash2, Unlock, UserRoundPen } from 'lucide-react';
import { db } from '../../../db/schema';
import { VIOLATION_REASONS, type ViolationCode } from '../../../engine';
import { el } from '../../../i18n/el';
import { formatDateEl } from '../../../lib/dates';
import { changeSoldier, moveAssignment, previewMove, previewSwap, rankCandidates, removeAssignments, setLocked, swapSoldiers } from '../../../services/editing';
import { Button } from '../../../ui/components/Button';
import { SelectField, TextField } from '../../../ui/components/form';
import { Modal } from '../../../ui/components/Modal';
import type { Assignment, Duty, Soldier } from '../../../validation/schemas';
import { CandidateList } from './CandidateList';
import { ConflictNotice } from './ConflictNotice';
import { conflictItems, useEditRunner } from './useEditRunner';
import { ReplacementReason } from '../../replacements/ReplacementReason';

type Mode = 'details' | 'change' | 'move' | 'swap';

const SOURCE: Record<Assignment['source'], string> = {
  auto: 'Αυτόματη δημιουργία',
  manual: 'Χειροκίνητη',
  import: 'Εισαγωγή',
  replacement: 'Αντικατάσταση',
};

const TITLES: Record<Mode, string> = {
  details: 'Ανάθεση',
  change: 'Αλλαγή στρατιώτη',
  move: 'Μετακίνηση',
  swap: 'Ανταλλαγή',
};

interface Props {
  assignment: Assignment;
  range: { from: string; to: string };
  /** Other saved assignments of the visible period (swap partners). */
  assignments: Assignment[];
  soldiers: Soldier[];
  duties: Duty[];
  conflicts: ViolationCode[];
  readOnlyDates: ReadonlySet<string>;
  onClose: () => void;
}

/** Details of one saved assignment and every edit that can be made to it. */
export function AssignmentDialog(props: Props) {
  const { assignment: a, onClose } = props;
  const [mode, setMode] = useState<Mode>('details');
  const soldierName = props.soldiers.find((s) => s.id === a.soldierId)?.fullName ?? a.soldierNameSnapshot;
  const dutyName = props.duties.find((d) => d.id === a.dutyId)?.name ?? a.dutyNameSnapshot;
  const where = `${dutyName} ${formatDateEl(a.date, 'dd/MM')}`;
  const back = () => setMode('details');

  return (
    <Modal open onClose={onClose} title={TITLES[mode]} size="lg" footer={mode === 'details' ? <Button variant="secondary" onClick={onClose}>{el.common.close}</Button> : undefined}>
      {mode === 'details' && <Details {...props} soldierName={soldierName} dutyName={dutyName} onMode={setMode} />}
      {mode === 'change' && <ChangePanel {...props} where={where} onBack={back} />}
      {mode === 'move' && <MovePanel {...props} soldierName={soldierName} onBack={back} />}
      {mode === 'swap' && <SwapPanel {...props} soldierName={soldierName} where={where} onBack={back} />}
    </Modal>
  );
}

function Details({ assignment: a, conflicts, readOnlyDates, soldierName, dutyName, onMode, onClose }: Props & { soldierName: string; dutyName: string; onMode: (m: Mode) => void }) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const runner = useEditRunner(() => undefined);
  const remover = useEditRunner(onClose);
  const finalized = readOnlyDates.has(a.date);
  const blocked = finalized || a.isLocked;
  const hint = finalized ? 'Η ημέρα ανήκει σε οριστικοποιημένο πρόγραμμα: δεν επιτρέπονται αλλαγές.' : a.isLocked ? 'Κλειδωμένη ανάθεση: ξεκλειδώστε την για να την αλλάξετε. Η αυτόματη αναδημιουργία δεν την αγγίζει ποτέ.' : null;

  return (
    <div className="space-y-4">
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">
        <dt className="text-slate-500">Στρατιώτης</dt>
        <dd>
          <Link to={`/soldiers/${a.soldierId}`} className="font-medium text-brand-700 hover:underline dark:text-brand-300">{soldierName}</Link>
        </dd>
        <dt className="text-slate-500">Υπηρεσία</dt>
        <dd className="font-medium">{dutyName}</dd>
        <dt className="text-slate-500">Ημέρα</dt>
        <dd>{formatDateEl(a.date, 'EEEE dd/MM/yyyy')}</dd>
        <dt className="text-slate-500">Ώρες</dt>
        <dd>
          {a.start.slice(11)}–{a.end.slice(11)}
          {a.end.slice(0, 10) !== a.date && ' (επόμενη ημέρα)'}
        </dd>
        <dt className="text-slate-500">Προέλευση</dt>
        <dd>{SOURCE[a.source]}</dd>
        <dt className="text-slate-500">Κατάσταση</dt>
        <dd>{finalized ? 'Οριστικοποιημένη' : a.isLocked ? 'Κλειδωμένη' : 'Ελεύθερη'}</dd>
        {a.notes && (
          <>
            <dt className="text-slate-500">Σημειώσεις</dt>
            <dd className="whitespace-pre-line">{a.notes}</dd>
          </>
        )}
      </dl>

      {conflicts.length > 0 && (
        <div className="rounded-lg border border-red-300 bg-red-50 p-3 dark:border-red-900 dark:bg-red-950/30" role="alert">
          <p className="mb-1 flex items-center gap-2 font-semibold text-red-800 dark:text-red-200">
            <AlertTriangle className="h-4 w-4" aria-hidden /> Παραβιάζει κανόνες
          </p>
          <ul className="list-disc pl-5 text-red-800 dark:text-red-200">
            {conflicts.map((c) => <li key={c}>{VIOLATION_REASONS[c]}</li>)}
          </ul>
        </div>
      )}

      {hint && <p className="text-xs text-slate-500 dark:text-slate-400">{hint}</p>}

      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" size="sm" disabled={blocked} onClick={() => onMode('change')}>
          <UserRoundPen className="h-4 w-4" aria-hidden /> Αλλαγή στρατιώτη
        </Button>
        <Button variant="secondary" size="sm" disabled={blocked} onClick={() => onMode('move')}>
          <MoveRight className="h-4 w-4" aria-hidden /> Μετακίνηση
        </Button>
        <Button variant="secondary" size="sm" disabled={blocked} onClick={() => onMode('swap')}>
          <ArrowLeftRight className="h-4 w-4" aria-hidden /> Ανταλλαγή
        </Button>
        <Button variant="secondary" size="sm" disabled={finalized || runner.busy} onClick={() => void runner.run(() => setLocked(db, [a.id], !a.isLocked), a.isLocked ? 'Η ανάθεση ξεκλειδώθηκε.' : 'Η ανάθεση κλειδώθηκε.')}>
          {a.isLocked ? <Unlock className="h-4 w-4" aria-hidden /> : <Lock className="h-4 w-4" aria-hidden />} {a.isLocked ? 'Ξεκλείδωμα' : 'Κλείδωμα'}
        </Button>
        {!confirmDelete ? (
          <Button variant="secondary" size="sm" disabled={blocked} onClick={() => setConfirmDelete(true)} className="text-red-700 dark:text-red-300">
            <Trash2 className="h-4 w-4" aria-hidden /> {el.common.delete}
          </Button>
        ) : (
          <span className="flex items-center gap-2 rounded-lg bg-red-50 px-2 py-1 dark:bg-red-950/40">
            <span className="text-sm">Διαγραφή της ανάθεσης;</span>
            <Button variant="danger" size="sm" disabled={remover.busy} onClick={() => void remover.run(() => removeAssignments(db, [a.id]), 'Η ανάθεση διαγράφηκε.')}>
              Ναι, διαγραφή
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(false)}>{el.common.cancel}</Button>
          </span>
        )}
      </div>
    </div>
  );
}

function PanelFooter({ onBack, children }: { onBack: () => void; children: ReactNode }) {
  return (
    <div className="mt-4 flex flex-wrap justify-end gap-2 border-t border-slate-200 pt-3 dark:border-slate-800">
      <Button variant="secondary" onClick={onBack}>Πίσω</Button>
      {children}
    </div>
  );
}

function ChangePanel({ assignment: a, range, where, onBack, onClose }: Props & { where: string; onBack: () => void }) {
  const [soldierId, setSoldierId] = useState<string | null>(null);
  const [asReplacement, setAsReplacement] = useState(true);
  const [reason, setReason] = useState('');
  const runner = useEditRunner(onClose);
  const candidates = useLiveQuery(() => rankCandidates(db, { dutyId: a.dutyId, date: a.date, assignmentId: a.id }, range), [a.id, a.dutyId, a.date, range.from, range.to]);
  const list = candidates?.filter((c) => c.soldierId !== a.soldierId);
  const chosen = list?.find((c) => c.soldierId === soldierId);
  const items = runner.conflicts.length ? conflictItems(runner.conflicts) : chosen && !chosen.feasible ? [{ key: chosen.soldierId, title: chosen.name, violations: chosen.violations }] : [];
  return (
    <div className="space-y-3">
      <p>
        Ποιος θα πάρει τη θέση: <strong>{where}</strong>
      </p>
      <CandidateList
        candidates={list}
        value={soldierId}
        onChange={(id) => {
          setSoldierId(id);
          runner.reset();
        }}
      />
      <label className="flex items-start gap-2">
        <input type="checkbox" className="mt-0.5 accent-brand-700" checked={asReplacement} onChange={(e) => setAsReplacement(e.target.checked)} />
        <span>
          Καταγραφή ως αντικατάσταση
          <span className="block text-xs text-slate-500">Μπαίνει στο ιστορικό αντικαταστάσεων με την αιτία. Αποεπιλέξτε για απλή διόρθωση λάθους.</span>
        </span>
      </label>
      {asReplacement && <ReplacementReason value={reason} onChange={setReason} />}
      <ConflictNotice items={items} acknowledged={runner.ack} onAcknowledge={runner.setAck} />
      <PanelFooter onBack={onBack}>
        <Button
          disabled={!soldierId || runner.busy || (items.length > 0 && !runner.ack)}
          onClick={() => soldierId && void runner.run((opts) => changeSoldier(db, a.id, soldierId, asReplacement ? { ...opts, replacement: { reason } } : opts), `Η θέση δόθηκε στον/στην ${chosen?.name ?? ''}.`)}
        >
          {asReplacement ? 'Έγκριση αντικατάστασης' : 'Αλλαγή'}
        </Button>
      </PanelFooter>
    </div>
  );
}

function MovePanel({ assignment: a, duties, readOnlyDates, soldierName, onBack, onClose }: Props & { soldierName: string; onBack: () => void }) {
  const [date, setDate] = useState(a.date);
  const [dutyId, setDutyId] = useState(a.dutyId);
  const runner = useEditRunner(onClose);
  const options = duties.filter((d) => !d.deletedAt && !d.isTemplate && (d.isActive || d.id === a.dutyId)).map((d) => ({ value: d.id, label: `${d.name} (${d.startTime}–${d.endTime})` }));
  const validDate = /^\d{4}-\d{2}-\d{2}$/.test(date);
  const unchanged = date === a.date && dutyId === a.dutyId;
  const preview = useLiveQuery(() => (validDate && !unchanged ? previewMove(db, a.id, { dutyId, date }) : null), [a.id, dutyId, date, validDate, unchanged]);
  const finalized = readOnlyDates.has(date);
  const error = !validDate ? 'Επιλέξτε ημερομηνία.' : unchanged ? null : finalized ? 'Η ημέρα ανήκει σε οριστικοποιημένο πρόγραμμα.' : preview && !preview.ok ? preview.error : null;
  const items = runner.conflicts.length ? conflictItems(runner.conflicts) : preview?.ok ? conflictItems(preview.conflicts) : [];
  return (
    <div className="space-y-3">
      <p>
        Μετακίνηση του/της <strong>{soldierName}</strong> σε άλλη υπηρεσία ή ημέρα.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <SelectField label="Υπηρεσία" value={dutyId} onChange={(v) => { setDutyId(v); runner.reset(); }} options={options} />
        <TextField label="Ημέρα" type="date" value={date} onChange={(v) => { setDate(v); runner.reset(); }} error={error ?? undefined} />
      </div>
      {preview?.ok && !items.length && <p className="text-sm text-brand-700 dark:text-brand-300">Χωρίς συγκρούσεις.</p>}
      <ConflictNotice items={items} acknowledged={runner.ack} onAcknowledge={runner.setAck} />
      <PanelFooter onBack={onBack}>
        <Button disabled={unchanged || !!error || !preview || runner.busy || (items.length > 0 && !runner.ack)} onClick={() => void runner.run((opts) => moveAssignment(db, a.id, { dutyId, date }, opts), 'Η ανάθεση μετακινήθηκε.')}>
          Μετακίνηση
        </Button>
      </PanelFooter>
    </div>
  );
}

function SwapPanel({ assignment: a, assignments, soldiers, readOnlyDates, soldierName, where, onBack, onClose }: Props & { soldierName: string; where: string; onBack: () => void }) {
  const [otherId, setOtherId] = useState('');
  const runner = useEditRunner(onClose);
  const name = (id: string, fallback: string) => soldiers.find((s) => s.id === id)?.fullName ?? fallback;
  const partners = assignments
    .filter((o) => o.id !== a.id && o.soldierId !== a.soldierId && !o.isLocked && !readOnlyDates.has(o.date))
    .sort((x, y) => x.start.localeCompare(y.start) || x.dutyNameSnapshot.localeCompare(y.dutyNameSnapshot, 'el'));
  const preview = useLiveQuery(() => (otherId ? previewSwap(db, a.id, otherId) : null), [a.id, otherId]);
  const items = runner.conflicts.length ? conflictItems(runner.conflicts) : preview?.ok ? conflictItems(preview.conflicts) : [];
  const options = [{ value: '', label: '— Επιλέξτε ανάθεση —' }, ...partners.map((o) => ({ value: o.id, label: `${formatDateEl(o.date, 'EEE dd/MM')} · ${o.dutyNameSnapshot} · ${name(o.soldierId, o.soldierNameSnapshot)}` }))];
  return (
    <div className="space-y-3">
      <p>
        Ο/Η <strong>{soldierName}</strong> ({where}) ανταλλάσσει θέση με άλλον στρατιώτη της περιόδου.
      </p>
      {partners.length === 0 ? (
        <p className="text-sm text-slate-500">Δεν υπάρχουν άλλες ελεύθερες αναθέσεις στην εμφανιζόμενη περίοδο.</p>
      ) : (
        <SelectField label="Ανταλλαγή με" value={otherId} onChange={(v) => { setOtherId(v); runner.reset(); }} options={options} error={preview && !preview.ok ? preview.error : undefined} />
      )}
      {preview?.ok && !items.length && <p className="text-sm text-brand-700 dark:text-brand-300">Χωρίς συγκρούσεις.</p>}
      <ConflictNotice items={items} acknowledged={runner.ack} onAcknowledge={runner.setAck} />
      <PanelFooter onBack={onBack}>
        <Button disabled={!otherId || !preview?.ok || runner.busy || (items.length > 0 && !runner.ack)} onClick={() => void runner.run((opts) => swapSoldiers(db, a.id, otherId, opts), 'Η ανταλλαγή ολοκληρώθηκε.')}>
          Ανταλλαγή
        </Button>
      </PanelFooter>
    </div>
  );
}
