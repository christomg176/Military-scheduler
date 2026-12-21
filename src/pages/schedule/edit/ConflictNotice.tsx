import { AlertTriangle } from 'lucide-react';
import { VIOLATION_REASONS, type ViolationCode } from '../../../engine';

export interface ConflictItem {
  key: string;
  title: string;
  violations: ViolationCode[];
}

/**
 * Lists the hard rules an edit would break and asks for an explicit
 * acknowledgement before the edit can be saved anyway.
 */
export function ConflictNotice({ items, acknowledged, onAcknowledge }: { items: ConflictItem[]; acknowledged: boolean; onAcknowledge: (v: boolean) => void }) {
  if (!items.length) return null;
  return (
    <div className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm dark:border-red-900 dark:bg-red-950/30" role="alert">
      <p className="mb-1 flex items-center gap-2 font-semibold text-red-800 dark:text-red-200">
        <AlertTriangle className="h-4 w-4" aria-hidden /> Η αλλαγή παραβιάζει κανόνες
      </p>
      <ul className="mb-2 list-disc space-y-0.5 pl-5 text-red-800 dark:text-red-200">
        {items.map((c) => (
          <li key={c.key}>
            {c.title}: {c.violations.map((v) => VIOLATION_REASONS[v]).join(', ')}
          </li>
        ))}
      </ul>
      <label className="flex items-start gap-2 text-slate-800 dark:text-slate-200">
        <input type="checkbox" className="mt-0.5 accent-red-600" checked={acknowledged} onChange={(e) => onAcknowledge(e.target.checked)} />
        <span>Το γνωρίζω και θέλω να αποθηκευτεί παρά τους κανόνες (παράκαμψη).</span>
      </label>
    </div>
  );
}
