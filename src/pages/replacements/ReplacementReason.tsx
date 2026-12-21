import { useId } from 'react';
import { cn } from '../../lib/cn';

const QUICK = ['Άδεια', 'Ασθένεια', 'Εξοδούχος', 'Υπηρεσιακός λόγος', 'Αίτημα στρατιώτη'];

/** Free-text reason with one-tap suggestions. */
export function ReplacementReason({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300">Αιτία αντικατάστασης</label>
      <div className="mb-2 flex flex-wrap gap-1">
        {QUICK.map((q) => (
          <button
            key={q}
            type="button"
            onClick={() => onChange(q)}
            aria-pressed={value === q}
            className={cn('rounded-full border px-2.5 py-0.5 text-xs', value === q ? 'border-brand-600 bg-brand-700 text-white' : 'border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800')}
          >
            {q}
          </button>
        ))}
      </div>
      <input id={id} className="input" value={value} onChange={(e) => onChange(e.target.value)} placeholder="Γράψτε ή επιλέξτε αιτία (προαιρετικά)" />
    </div>
  );
}
