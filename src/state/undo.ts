import { create } from 'zustand';
import { db as defaultDb, type SchedulerDB } from '../db/schema';
import { applyChange, EditError, type Change } from '../services/editing';

/** How many edits can be undone. */
export const UNDO_LIMIT = 50;

interface UndoState {
  past: Change[];
  future: Change[];
  busy: boolean;
}

/**
 * Undo/redo of schedule edits for this session. Each entry is a before/after
 * snapshot of the affected assignments, so undo is the change in reverse.
 */
export const useUndo = create<UndoState>(() => ({ past: [], future: [], busy: false }));

export function recordChange(change: Change | null | undefined): void {
  if (!change || (!change.before.length && !change.after.length)) return;
  useUndo.setState((s) => ({ past: [...s.past, change].slice(-UNDO_LIMIT), future: [] }));
}

export function clearUndo(): void {
  useUndo.setState({ past: [], future: [], busy: false });
}

export type StepResult = { ok: true; label: string } | { ok: false; message: string };

async function step(direction: 'undo' | 'redo', database: SchedulerDB): Promise<StepResult> {
  const state = useUndo.getState();
  const stack = direction === 'undo' ? state.past : state.future;
  const change = stack[stack.length - 1];
  if (!change || state.busy) return { ok: false, message: direction === 'undo' ? 'Δεν υπάρχει κάτι για αναίρεση.' : 'Δεν υπάρχει κάτι για επανάληψη.' };
  useUndo.setState({ busy: true });
  try {
    await applyChange(database, change, direction);
    useUndo.setState((s) =>
      direction === 'undo'
        ? { past: s.past.slice(0, -1), future: [...s.future, change], busy: false }
        : { future: s.future.slice(0, -1), past: [...s.past, change], busy: false },
    );
    return { ok: true, label: change.label };
  } catch (e) {
    // Data changed outside the undo history: older entries can no longer be trusted.
    const stale = e instanceof EditError && /άλλαξαν στο μεταξύ/.test(e.message);
    if (stale) clearUndo();
    else useUndo.setState({ busy: false });
    return { ok: false, message: stale ? `${e.message} Το ιστορικό αναίρεσης καθαρίστηκε.` : (e as Error).message };
  }
}

export const undo = (database: SchedulerDB = defaultDb) => step('undo', database);
export const redo = (database: SchedulerDB = defaultDb) => step('redo', database);
