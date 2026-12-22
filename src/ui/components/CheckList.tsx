import { useMemo, useState } from 'react';
import type { Option } from './MultiSelect';

/** Long searchable checkbox list (no chips), for choosing many of many. */
export function CheckList({ label, options, value, onChange, emptyText }: { label: string; options: Option[]; value: string[]; onChange: (v: string[]) => void; emptyText: string }) {
  const [q, setQ] = useState('');
  const selected = new Set(value);
  const filtered = useMemo(() => {
    const needle = q.trim().toLocaleLowerCase('el');
    return needle ? options.filter((o) => `${o.label} ${o.hint ?? ''}`.toLocaleLowerCase('el').includes(needle)) : options;
  }, [options, q]);

  const setAll = (on: boolean) => {
    const ids = new Set(filtered.map((o) => o.value));
    onChange(on ? [...new Set([...value, ...ids])] : value.filter((v) => !ids.has(v)));
  };

  if (options.length === 0) return <p className="text-sm text-slate-500">{emptyText}</p>;

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <input type="search" className="input max-w-xs" placeholder="Αναζήτηση…" value={q} onChange={(e) => setQ(e.target.value)} aria-label={`${label}: αναζήτηση`} />
        <button type="button" className="text-sm font-medium text-brand-700 hover:underline dark:text-brand-300" onClick={() => setAll(true)}>
          Επιλογή όλων{q ? ' (φιλτραρισμένων)' : ''}
        </button>
        <button type="button" className="text-sm font-medium text-slate-600 hover:underline dark:text-slate-300" onClick={() => setAll(false)}>
          Αποεπιλογή{q ? ' (φιλτραρισμένων)' : ' όλων'}
        </button>
        <span className="ml-auto text-sm text-slate-500" aria-live="polite">
          {value.filter((v) => options.some((o) => o.value === v)).length} από {options.length}
        </span>
      </div>
      <ul className="max-h-80 overflow-y-auto rounded-lg border border-slate-300 py-1 dark:border-slate-700" aria-label={label}>
        {filtered.map((o) => (
          <li key={o.value}>
            <label className="flex cursor-pointer items-center gap-2 px-3 py-1.5 text-sm hover:bg-slate-50 dark:hover:bg-slate-800">
              <input type="checkbox" className="accent-brand-700" checked={selected.has(o.value)} onChange={() => onChange(selected.has(o.value) ? value.filter((x) => x !== o.value) : [...value, o.value])} />
              <span>{o.label}</span>
              {o.hint && <span className="text-xs text-slate-500 dark:text-slate-400">{o.hint}</span>}
            </label>
          </li>
        ))}
        {filtered.length === 0 && <li className="px-3 py-2 text-sm text-slate-500">Κανένα αποτέλεσμα.</li>}
      </ul>
    </div>
  );
}
