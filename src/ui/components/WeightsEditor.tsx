import { el } from '../../i18n/el';
import { cn } from '../../lib/cn';
import { weightShares } from '../../lib/weights';
import type { FairnessSetting } from '../../validation/schemas';
import { Toggle } from './form';

/** One slider + switch per fairness criterion, with a plain-Greek explanation. */
export function WeightsEditor({ value, onChange, compact }: { value: FairnessSetting[]; onChange: (v: FairnessSetting[]) => void; compact?: boolean }) {
  const shares = weightShares(value);
  const update = (id: FairnessSetting['id'], patch: Partial<FairnessSetting>) => onChange(value.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const allOff = value.every((r) => !r.enabled || r.weight === 0);

  return (
    <div className="space-y-3">
      {allOff && (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-950/40 dark:text-amber-200" role="status">
          Όλα τα κριτήρια είναι απενεργοποιημένα: οι υπηρεσίες θα μοιράζονται μόνο με βάση τους κανόνες, χωρίς εξισορρόπηση φορτίου.
        </p>
      )}
      <ul className={cn('grid gap-3', !compact && 'md:grid-cols-2')}>
        {value.map((r) => {
          const info = el.fairness[r.id];
          const share = shares.get(r.id) ?? 0;
          return (
            <li key={r.id} className={cn('rounded-xl border p-3', r.enabled ? 'border-slate-200 dark:border-slate-800' : 'border-dashed border-slate-300 opacity-70 dark:border-slate-700')}>
              <div className="flex items-start justify-between gap-3">
                <Toggle label={info.title} checked={r.enabled} onChange={(enabled) => update(r.id, { enabled })} />
                <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold tabular-nums text-slate-700 dark:bg-slate-800 dark:text-slate-200" title="Μερίδιο στο συνολικό βάρος">
                  {Math.round(share)}%
                </span>
              </div>
              {!compact && <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{info.help}</p>}
              <div className="mt-2 flex items-center gap-3">
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={r.weight}
                  disabled={!r.enabled}
                  onChange={(e) => update(r.id, { weight: Number(e.target.value) })}
                  className="w-full accent-brand-700"
                  aria-label={`Βάρος: ${info.title}`}
                />
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={r.weight}
                  disabled={!r.enabled}
                  onChange={(e) => update(r.id, { weight: Math.max(0, Math.min(100, Number(e.target.value) || 0)) })}
                  className="input w-18 px-2 py-1 text-right tabular-nums"
                  aria-label={`Τιμή βάρους: ${info.title}`}
                />
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
