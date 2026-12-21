import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import type { SortDir } from '../../lib/sort';

export function SortHeader<K extends string>({ label, column, sortKey, dir, onSort, className }: { label: string; column: K; sortKey: K; dir: SortDir; onSort: (k: K) => void; className?: string }) {
  const active = column === sortKey;
  const Icon = !active ? ArrowUpDown : dir === 'asc' ? ArrowUp : ArrowDown;
  return (
    <th scope="col" className={className} aria-sort={active ? (dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
      <button type="button" onClick={() => onSort(column)} className="inline-flex items-center gap-1 font-semibold hover:text-slate-900 dark:hover:text-slate-100">
        {label}
        <Icon className="h-3.5 w-3.5 opacity-60" aria-hidden />
      </button>
    </th>
  );
}
