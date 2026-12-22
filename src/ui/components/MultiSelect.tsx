import { useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { Field } from './form';

export interface Option {
  value: string;
  label: string;
  hint?: string;
}

/** Searchable checkbox list with removable chips. Works well on touch screens too. */
export function MultiSelect({ label, options, value, onChange, error, hint, emptyText = 'Δεν υπάρχουν επιλογές.', placeholder = 'Αναζήτηση…' }: { label: string; options: Option[]; value: string[]; onChange: (v: string[]) => void; error?: string; hint?: string; emptyText?: string; placeholder?: string }) {
  const [q, setQ] = useState('');
  const selected = new Set(value);
  const byValue = useMemo(() => new Map(options.map((o) => [o.value, o])), [options]);
  const filtered = useMemo(() => {
    const needle = q.trim().toLocaleLowerCase('el');
    return needle ? options.filter((o) => `${o.label} ${o.hint ?? ''}`.toLocaleLowerCase('el').includes(needle)) : options;
  }, [options, q]);

  const toggle = (v: string) => onChange(selected.has(v) ? value.filter((x) => x !== v) : [...value, v]);

  return (
    <Field label={label} error={error} hint={hint}>
      {value.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-1">
          {value.map((v) => (
            <span key={v} className="inline-flex items-center gap-1 rounded-full bg-brand-100 px-2 py-0.5 text-xs text-brand-800 dark:bg-brand-900/50 dark:text-brand-200">
              {byValue.get(v)?.label ?? '(διαγραμμένο)'}
              <button type="button" onClick={() => toggle(v)} aria-label={`Αφαίρεση ${byValue.get(v)?.label ?? ''}`}>
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      )}
      {options.length === 0 ? (
        <p className="text-xs text-slate-500">{emptyText}</p>
      ) : (
        <div className="rounded-lg border border-slate-300 dark:border-slate-700">
          {options.length > 6 && (
            <input type="search" className="w-full rounded-t-lg border-b border-slate-200 bg-transparent px-3 py-1.5 text-sm outline-none dark:border-slate-800" placeholder={placeholder} value={q} onChange={(e) => setQ(e.target.value)} aria-label={`${label}: ${placeholder}`} />
          )}
          <ul className="max-h-40 overflow-y-auto py-1">
            {filtered.map((o) => (
              <li key={o.value}>
                <label className="flex cursor-pointer items-center gap-2 px-3 py-1 text-sm hover:bg-slate-50 dark:hover:bg-slate-800">
                  <input type="checkbox" className="accent-brand-700" checked={selected.has(o.value)} onChange={() => toggle(o.value)} />
                  <span>{o.label}</span>
                  {o.hint && <span className="text-xs text-slate-500 dark:text-slate-400">{o.hint}</span>}
                </label>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Field>
  );
}
