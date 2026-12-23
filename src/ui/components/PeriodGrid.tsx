import { useState, type CSSProperties, type DragEvent, type ReactNode } from 'react';
import { AlertTriangle, Lock, Plus } from 'lucide-react';
import type { ViolationCode } from '../../engine';
import { cn } from '../../lib/cn';
import { conflictTitle } from '../../lib/conflicts';
import { formatDateEl, isWeekendDate, todayIso } from '../../lib/dates';
import type { Grid, GridCell, GridEntry, GridRow } from '../../services/scheduleView';

/** Optional editing hooks. Without them the grid is read-only (e.g. previews). */
export interface GridInteraction {
  onEntry?: (entry: GridEntry) => void;
  onAdd?: (dutyId: string, date: string) => void;
  /** Defined = selection mode: clicking an entry toggles it. */
  selected?: ReadonlySet<string>;
  conflicts?: ReadonlyMap<string, ViolationCode[]>;
  /** Finalized days: nothing can be added or changed. */
  readOnlyDates?: ReadonlySet<string>;
  /** Drag and drop (mouse): a name dropped on a cell moves it there, on another name swaps the two. */
  onDrop?: (assignmentId: string, target: DropTarget) => void;
}

export type DropTarget = { kind: 'cell'; dutyId: string; date: string } | { kind: 'entry'; id: string };

const DRAG_TYPE = 'application/x-ms-assignment';

/** Entries that can be picked up or dropped on: editable, not locked, not on a finalized day. */
function movable(entry: GridEntry, interaction?: GridInteraction): boolean {
  return !!interaction?.onDrop && !interaction.selected && !entry.locked && !interaction.readOnlyDates?.has(entry.date);
}

/** Drop-zone handlers and the "something is dragged over me" state. */
function useDropZone(enabled: boolean, onDropId: (id: string) => void) {
  const [over, setOver] = useState(false);
  if (!enabled) return { over: false, handlers: {} };
  return {
    over,
    handlers: {
      onDragOver: (e: DragEvent) => {
        if (!e.dataTransfer.types.includes(DRAG_TYPE)) return;
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = 'move';
        if (!over) setOver(true);
      },
      onDragLeave: (e: DragEvent) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
      },
      onDrop: (e: DragEvent) => {
        setOver(false);
        const id = e.dataTransfer.getData(DRAG_TYPE);
        if (!id) return;
        e.preventDefault();
        e.stopPropagation();
        onDropId(id);
      },
    },
  };
}

/** A grid cell (or a day-view card) that accepts dropped names. */
export function DropCell({ as: Tag = 'td', row, date, interaction, className, style, children }: { as?: 'td' | 'article'; row: GridRow; date: string; interaction?: GridInteraction; className?: string; style?: CSSProperties; children: ReactNode }) {
  const enabled = !!interaction?.onDrop && !interaction.selected && !interaction.readOnlyDates?.has(date) && !row.inactive;
  const { over, handlers } = useDropZone(enabled, (id) => interaction!.onDrop!(id, { kind: 'cell', dutyId: row.dutyId, date }));
  return (
    <Tag className={cn(className, over && 'bg-brand-100 outline-2 -outline-offset-2 outline-brand-500 dark:bg-brand-900/40')} style={style} data-drop-cell={enabled ? `${row.dutyId}|${date}` : undefined} {...handlers}>
      {children}
    </Tag>
  );
}

/** One person in a cell: a plain label, or a button when the grid is editable. */
export function EntryChip({ entry, color, interaction, className }: { entry: GridEntry; color: string; interaction?: GridInteraction; className?: string }) {
  const canMove = movable(entry, interaction);
  const { over, handlers } = useDropZone(canMove, (id) => id !== entry.key && interaction!.onDrop!(id, { kind: 'entry', id: entry.key }));
  const codes = interaction?.conflicts?.get(entry.key);
  const selecting = !!interaction?.selected;
  const isSelected = !!interaction?.selected?.has(entry.key);
  const title = [entry.label, `${entry.start.slice(11)}–${entry.end.slice(11)}`, entry.locked ? 'κλειδωμένη' : '', conflictTitle(codes)].filter(Boolean).join(' · ');
  const body = (
    <>
      {selecting && <input type="checkbox" readOnly checked={isSelected} tabIndex={-1} className="pointer-events-none mr-1 h-3 w-3 accent-brand-700" aria-hidden />}
      {entry.locked && <Lock className="mr-1 inline h-3 w-3 shrink-0 text-slate-500" aria-label="κλειδωμένη" />}
      {codes?.length ? <AlertTriangle className="mr-1 inline h-3 w-3 shrink-0 text-red-600" aria-label="σύγκρουση" /> : null}
      <span className="truncate">{entry.label}</span>
    </>
  );
  const cls = cn('flex w-full items-center rounded px-1.5 py-0.5 text-left text-xs', !!codes?.length && 'ring-1 ring-red-400', isSelected && 'ring-2 ring-brand-600', over && 'ring-2 ring-brand-500', canMove && 'cursor-grab active:cursor-grabbing', className);
  if (!interaction?.onEntry) {
    return (
      <span className={cls} style={{ backgroundColor: `${color}1f` }} title={title}>
        {body}
      </span>
    );
  }
  return (
    <button
      type="button"
      className={cn(cls, 'hover:brightness-95 focus-visible:outline-2 focus-visible:outline-brand-600 dark:hover:brightness-125')}
      style={{ backgroundColor: `${color}1f` }}
      title={title}
      aria-pressed={selecting ? isSelected : undefined}
      aria-label={`${entry.label}${entry.locked ? ', κλειδωμένη' : ''}${codes?.length ? `, ${conflictTitle(codes)}` : ''}`}
      onClick={() => interaction.onEntry?.(entry)}
      draggable={canMove || undefined}
      onDragStart={
        canMove
          ? (e) => {
              e.dataTransfer.setData(DRAG_TYPE, entry.key);
              e.dataTransfer.effectAllowed = 'move';
            }
          : undefined
      }
      {...handlers}
    >
      {body}
    </button>
  );
}

/** Missing / surplus markers and the add button of a cell. */
export function CellFooter({ row, cell, interaction }: { row: GridRow; cell: GridCell; interaction?: GridInteraction }) {
  const missing = Math.max(0, cell.required - cell.entries.length);
  const surplus = cell.required > 0 ? Math.max(0, cell.entries.length - cell.required) : 0;
  const canAdd = !!interaction?.onAdd && !interaction.selected && !interaction.readOnlyDates?.has(cell.date) && !row.inactive;
  const where = `${row.name} ${formatDateEl(cell.date, 'EEE dd/MM')}`;
  return (
    <>
      {missing > 0 &&
        (canAdd ? (
          <button type="button" onClick={() => interaction!.onAdd!(row.dutyId, cell.date)} className="flex w-full items-center gap-1 rounded border border-dashed border-red-400 px-1.5 py-0.5 text-left text-xs font-medium text-red-700 hover:bg-red-50 dark:text-red-300 dark:hover:bg-red-950/40" aria-label={`Κάλυψη θέσης: ${where}`}>
            <Plus className="h-3 w-3" aria-hidden /> Ακάλυπτη{missing > 1 ? ` ×${missing}` : ''}
          </button>
        ) : (
          <span className="block rounded border border-dashed border-red-400 px-1.5 py-0.5 text-xs font-medium text-red-700 dark:text-red-300">Ακάλυπτη{missing > 1 ? ` ×${missing}` : ''}</span>
        ))}
      {surplus > 0 && <span className="block px-1.5 text-[11px] text-amber-700 dark:text-amber-300">+{surplus} πέραν των απαιτούμενων</span>}
      {canAdd && missing === 0 && (
        <button type="button" onClick={() => interaction!.onAdd!(row.dutyId, cell.date)} className="flex w-full items-center justify-center rounded px-1 py-0.5 text-slate-500 dark:text-slate-400 opacity-60 hover:bg-slate-100 hover:text-slate-700 hover:opacity-100 focus-visible:opacity-100 dark:hover:bg-slate-800 dark:hover:text-slate-200" aria-label={`Προσθήκη στρατιώτη: ${where}`}>
          <Plus className="h-3 w-3" aria-hidden />
        </button>
      )}
    </>
  );
}

/** Duties × dates table. Unfilled positions are marked in red. */
export function PeriodGrid({ grid, onDateClick, caption, interaction }: { grid: Grid; onDateClick?: (date: string) => void; caption: string; interaction?: GridInteraction }) {
  const today = todayIso();
  if (grid.rows.length === 0) {
    return <p className="rounded-xl border border-dashed border-slate-300 px-4 py-8 text-center text-sm text-slate-500 dark:border-slate-700">Δεν υπάρχουν υπηρεσίες σε αυτή την περίοδο.</p>;
  }
  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
      <table className="w-full border-collapse text-sm" style={{ minWidth: 180 + grid.dates.length * 120 }}>
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="bg-slate-50 text-xs text-slate-500 dark:bg-slate-800/50">
            <th scope="col" className="sticky left-0 z-10 w-44 bg-slate-50 px-3 py-2 text-left font-semibold dark:bg-slate-800">Υπηρεσία</th>
            {grid.dates.map((d) => (
              <th key={d} scope="col" className={cn('px-2 py-2 text-left font-semibold', isWeekendDate(d) && 'text-brand-700 dark:text-brand-300', d === today && 'bg-brand-50 dark:bg-brand-950/40')}>
                {onDateClick ? (
                  <button type="button" className="hover:underline" onClick={() => onDateClick(d)}>
                    {formatDateEl(d, 'EEE dd/MM')}
                  </button>
                ) : (
                  formatDateEl(d, 'EEE dd/MM')
                )}
                {interaction?.readOnlyDates?.has(d) && <Lock className="ml-1 inline h-3 w-3" aria-label="οριστικοποιημένη" />}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
          {grid.rows.map((r) => (
            <tr key={r.dutyId} className="align-top">
              <th scope="row" className="sticky left-0 z-10 bg-white px-3 py-2 text-left font-normal dark:bg-slate-900">
                <div className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: r.color }} aria-hidden />
                  <span className={cn('font-medium', r.inactive && 'text-slate-500 dark:text-slate-400 line-through')}>{r.name}</span>
                </div>
                {r.time && <div className="pl-4.5 text-xs text-slate-500 dark:text-slate-400">{r.time}</div>}
              </th>
              {grid.dates.map((d) => {
                const c = r.cells[d];
                return (
                  <DropCell key={d} row={r} date={d} interaction={interaction} className={cn('px-2 py-1.5', d === today && 'bg-brand-50/60 dark:bg-brand-950/20', c.required === 0 && c.entries.length === 0 && 'bg-slate-50/60 dark:bg-slate-800/20')}>
                    <ul className="space-y-0.5">
                      {c.entries.map((e) => (
                        <li key={e.key}>
                          <EntryChip entry={e} color={r.color} interaction={interaction} />
                        </li>
                      ))}
                      <li>
                        <CellFooter row={r} cell={c} interaction={interaction} />
                      </li>
                    </ul>
                  </DropCell>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
