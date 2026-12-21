import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../db/schema';
import { VIOLATION_REASONS, type ViolationCode } from '../../engine';
import { el } from '../../i18n/el';
import { addDaysIso, formatDateEl, startOfWeekIso } from '../../lib/dates';
import { changeSoldier, rankCandidates } from '../../services/editing';
import { Button } from '../../ui/components/Button';
import { Modal } from '../../ui/components/Modal';
import type { Assignment } from '../../validation/schemas';
import { CandidateList } from '../schedule/edit/CandidateList';
import { ConflictNotice } from '../schedule/edit/ConflictNotice';
import { conflictItems, useEditRunner } from '../schedule/edit/useEditRunner';
import { ReplacementReason } from './ReplacementReason';

/**
 * Picks a replacement for one assignment from soldiers ranked by the
 * fairness rules, and records it (with its reason) in the replacement history.
 */
export function ReplaceDialog({ assignment: a, currentName, violations = [], onClose }: { assignment: Assignment; currentName: string; violations?: ViolationCode[]; onClose: () => void }) {
  const [soldierId, setSoldierId] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const runner = useEditRunner(onClose);
  const from = startOfWeekIso(a.date);
  const candidates = useLiveQuery(() => rankCandidates(db, { dutyId: a.dutyId, date: a.date, assignmentId: a.id }, { from, to: addDaysIso(from, 6) }), [a.id, a.dutyId, a.date, from]);
  const list = candidates?.filter((c) => c.soldierId !== a.soldierId);
  const chosen = list?.find((c) => c.soldierId === soldierId);
  const items = runner.conflicts.length ? conflictItems(runner.conflicts) : chosen && !chosen.feasible ? [{ key: chosen.soldierId, title: chosen.name, violations: chosen.violations }] : [];

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title="Αντικατάσταση"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>{el.common.cancel}</Button>
          <Button
            disabled={!soldierId || runner.busy || (items.length > 0 && !runner.ack)}
            onClick={() => soldierId && void runner.run((opts) => changeSoldier(db, a.id, soldierId, { ...opts, replacement: { reason } }), `Αντικατάσταση: ${currentName} → ${chosen?.name ?? ''}.`)}
          >
            Έγκριση αντικατάστασης
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <p>
          <strong>{a.dutyNameSnapshot}</strong>, {formatDateEl(a.date, 'EEEE dd/MM/yyyy')} {a.start.slice(11)}–{a.end.slice(11)}.
          <br />
          Τώρα: <strong>{currentName}</strong>
          {violations.length > 0 && <span className="text-red-700 dark:text-red-300"> ({violations.map((v) => VIOLATION_REASONS[v]).join(', ')})</span>}
        </p>
        <ReplacementReason value={reason} onChange={setReason} />
        <div>
          <p className="mb-1 text-sm font-medium text-slate-700 dark:text-slate-300">Αντικαταστάτης</p>
          <p className="mb-2 text-xs text-slate-500">Πρώτοι όσοι μπορούν να την πάρουν, με σειρά δικαιοσύνης για την εβδομάδα.</p>
          <CandidateList
            candidates={list}
            value={soldierId}
            onChange={(id) => {
              setSoldierId(id);
              runner.reset();
            }}
          />
        </div>
        <ConflictNotice items={items} acknowledged={runner.ack} onAcknowledge={runner.setAck} />
      </div>
    </Modal>
  );
}
