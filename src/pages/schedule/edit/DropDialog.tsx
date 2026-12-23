import { el } from '../../../i18n/el';
import type { ChangeConflict } from '../../../services/editing';
import { Button } from '../../../ui/components/Button';
import { Modal } from '../../../ui/components/Modal';
import { ConflictNotice } from './ConflictNotice';
import { conflictItems, useEditRunner } from './useEditRunner';
import { applyDrop, DROP_SUCCESS, type DropPlan } from './drop';

/** A drop that breaks rules: list them and save only after an explicit override. */
export function DropDialog({ plan, conflicts, onClose }: { plan: DropPlan; conflicts: ChangeConflict[]; onClose: () => void }) {
  const runner = useEditRunner(onClose);
  const items = conflictItems(runner.conflicts.length ? runner.conflicts : conflicts);
  return (
    <Modal
      open
      onClose={onClose}
      title={plan.kind === 'move' ? 'Μετακίνηση' : 'Ανταλλαγή'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {el.common.cancel}
          </Button>
          <Button disabled={!runner.ack || runner.busy} onClick={() => void runner.run((opts) => applyDrop(plan, opts), DROP_SUCCESS[plan.kind], runner.ack)}>
            {plan.kind === 'move' ? 'Μετακίνηση' : 'Ανταλλαγή'}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <p>{plan.label}</p>
        <ConflictNotice items={items} acknowledged={runner.ack} onAcknowledge={runner.setAck} />
      </div>
    </Modal>
  );
}
