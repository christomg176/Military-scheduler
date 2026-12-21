import { useState } from 'react';
import { Check } from 'lucide-react';
import { VIOLATION_REASONS, type ReplacementCandidate } from '../../../engine';
import { el } from '../../../i18n/el';
import { cn } from '../../../lib/cn';

/**
 * Soldiers ranked for one position: suitable ones first, fairest first.
 * Unsuitable soldiers stay selectable (with an override), except those
 * already holding a place in the same duty that day.
 */
export function CandidateList({ candidates, value, onChange }: { candidates: ReplacementCandidate[] | undefined; value: string | null; onChange: (soldierId: string) => void }) {
  const [query, setQuery] = useState('');
  if (!candidates) return <p className="text-sm text-slate-500">{el.common.loading}</p>;
  if (!candidates.length) return <p className="text-sm text-slate-500">Δεν υπάρχουν ενεργοί στρατιώτες.</p>;
  const q = query.trim().toLocaleLowerCase('el');
  const shown = q ? candidates.filter((c) => c.name.toLocaleLowerCase('el').includes(q)) : candidates;
  const firstFeasible = candidates.find((c) => c.feasible)?.soldierId;

  return (
    <div>
      <input type="search" className="input mb-2" placeholder="Αναζήτηση στρατιώτη…" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Αναζήτηση στρατιώτη" />
      <ul role="radiogroup" aria-label="Στρατιώτες" className="max-h-72 space-y-1 overflow-y-auto pr-1">
        {shown.map((c) => {
          const selected = value === c.soldierId;
          return (
            <li key={c.soldierId}>
              <button
                type="button"
                role="radio"
                aria-checked={selected}
                disabled={c.alreadyAssigned}
                onClick={() => onChange(c.soldierId)}
                className={cn(
                  'flex w-full items-start gap-2 rounded-lg border px-3 py-2 text-left disabled:cursor-not-allowed disabled:opacity-50',
                  selected ? 'border-brand-600 bg-brand-50 dark:bg-brand-950/40' : 'border-slate-200 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800',
                )}
              >
                <span className={cn('mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border', selected ? 'border-brand-700 bg-brand-700 text-white' : 'border-slate-400')} aria-hidden>
                  {selected && <Check className="h-3 w-3" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-x-2">
                    <span className="font-medium">{c.name}</span>
                    {c.soldierId === firstFeasible && <span className="rounded-full bg-brand-100 px-2 text-xs font-medium text-brand-800 dark:bg-brand-900/50 dark:text-brand-200">Προτείνεται</span>}
                    <span className="text-xs text-slate-500">{c.periodTotal} {c.periodTotal === 1 ? 'υπηρεσία' : 'υπηρεσίες'} στην περίοδο</span>
                  </span>
                  {c.feasible ? (
                    <span className="block text-xs text-brand-700 dark:text-brand-300">Κατάλληλος</span>
                  ) : (
                    <span className="block text-xs text-red-700 dark:text-red-300">{c.alreadyAssigned ? c.reason : c.violations.map((v) => VIOLATION_REASONS[v]).join(' · ')}</span>
                  )}
                </span>
              </button>
            </li>
          );
        })}
        {shown.length === 0 && <li className="px-3 py-2 text-sm text-slate-500">Κανένα αποτέλεσμα.</li>}
      </ul>
    </div>
  );
}
