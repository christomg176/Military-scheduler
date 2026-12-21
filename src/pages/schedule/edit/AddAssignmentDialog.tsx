import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../../db/schema';
import { el } from '../../../i18n/el';
import { formatDateEl } from '../../../lib/dates';
import { addAssignment, rankCandidates } from '../../../services/editing';
import { Button } from '../../../ui/components/Button';
import { Modal } from '../../../ui/components/Modal';
import { CandidateList } from './CandidateList';
import { ConflictNotice } from './ConflictNotice';
import { conflictItems, useEditRunner } from './useEditRunner';

export interface AddTarget {
  dutyId: string;
  dutyName: string;
  date: string;
}

/** Puts a soldier on a duty occurrence, with fairness-ranked suggestions. */
export function AddAssignmentDialog({ target, range, onClose }: { target: AddTarget; range: { from: string; to: string }; onClose: () => void }) {
  const [soldierId, setSoldierId] = useState<string | null>(null);
  const runner = useEditRunner(onClose);
  const candidates = useLiveQuery(() => rankCandidates(db, { dutyId: target.dutyId, date: target.date }, range), [target.dutyId, target.date, range.from, range.to]);
  const chosen = candidates?.find((c) => c.soldierId === soldierId);
  const items = runner.conflicts.length ? conflictItems(runner.conflicts) : chosen && !chosen.feasible && !chosen.alreadyAssigned ? [{ key: chosen.soldierId, title: chosen.name, violations: chosen.violations }] : [];

  return (
    <Modal
      open
      onClose={onClose}
      title="Προσθήκη στρατιώτη"
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>{el.common.cancel}</Button>
          <Button
            disabled={!soldierId || runner.busy || (items.length > 0 && !runner.ack)}
            onClick={() => soldierId && void runner.run((opts) => addAssignment(db, { dutyId: target.dutyId, date: target.date, soldierId }, opts), `Προστέθηκε: ${chosen?.name ?? ''} — ${target.dutyName} ${formatDateEl(target.date, 'dd/MM')}.`)}
          >
            Προσθήκη
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <p>
          <strong>{target.dutyName}</strong> · {formatDateEl(target.date, 'EEEE dd/MM/yyyy')}
        </p>
        <p className="text-xs text-slate-500 dark:text-slate-400">Η σειρά ακολουθεί τα κριτήρια δικαιοσύνης για την εμφανιζόμενη περίοδο. Όσοι παραβιάζουν κανόνα φαίνονται με κόκκινο.</p>
        <CandidateList
          candidates={candidates}
          value={soldierId}
          onChange={(id) => {
            setSoldierId(id);
            runner.reset();
          }}
        />
        <ConflictNotice items={items} acknowledged={runner.ack} onAcknowledge={runner.setAck} />
      </div>
    </Modal>
  );
}
