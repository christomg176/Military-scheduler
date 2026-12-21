import { useState } from 'react';
import { ConflictError, type Change, type ChangeConflict, type EditOptions } from '../../../services/editing';
import { toast } from '../../../state/toast';
import { recordChange } from '../../../state/undo';
import type { ConflictItem } from './ConflictNotice';

export function conflictItems(conflicts: ChangeConflict[]): ConflictItem[] {
  return conflicts.map((c) => ({ key: c.assignmentId, title: `${c.soldierName} — ${c.dutyName} ${c.date.slice(8, 10)}/${c.date.slice(5, 7)}`, violations: c.violations }));
}

/**
 * Runs one edit: saves it, records it for undo and reports the outcome. When
 * the edit breaks rules and the user has not acknowledged it, the conflicts
 * are kept so the dialog can ask for an explicit override.
 */
export function useEditRunner(onDone: () => void) {
  const [busy, setBusy] = useState(false);
  const [conflicts, setConflicts] = useState<ChangeConflict[]>([]);
  const [ack, setAck] = useState(false);

  const run = async (edit: (opts: EditOptions) => Promise<Change | null>, success: string, allowConflicts = ack) => {
    setBusy(true);
    try {
      recordChange(await edit({ allowConflicts }));
      toast.success(success);
      onDone();
    } catch (e) {
      if (e instanceof ConflictError) {
        setConflicts(e.conflicts);
        setAck(false);
      } else toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const reset = () => {
    setConflicts([]);
    setAck(false);
  };
  return { busy, conflicts, ack, setAck, run, reset };
}
