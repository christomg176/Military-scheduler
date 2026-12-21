import type { SchedulerDB } from '../../db/schema';
import type { SoldierReport } from '../../engine/types';
import { nowIso } from '../../lib/ids';
import type { AssignmentSource, Duty, Soldier } from '../../validation/schemas';
import { assignmentsBetween, buildFairnessReport } from '../scheduling';
import { assignmentEntries, buildGrid, dayTotals, type Grid } from '../scheduleView';

export interface ExportRow {
  date: string;
  dutyId: string;
  dutyName: string;
  color: string;
  start: string;
  end: string;
  soldierName: string;
  militaryId: string;
  rank: string;
  source: AssignmentSource;
  locked: boolean;
  notes: string;
}

export interface ReportRow extends SoldierReport {
  rank: string;
  department: string;
}

export interface ExportData {
  from: string;
  to: string;
  generatedAt: string;
  grid: Grid;
  rows: ExportRow[];
  soldiers: Soldier[];
  duties: Duty[];
  qualificationNames: Map<string, string>;
  report: ReportRow[];
  fairnessScore: number | null;
  required: number;
  unfilled: number;
}

export type ExcelSheet = 'schedule' | 'list' | 'perSoldier' | 'soldiers' | 'duties';

export const EXCEL_SHEETS: { value: ExcelSheet; label: string; help: string }[] = [
  { value: 'schedule', label: 'Πρόγραμμα (πίνακας)', help: 'Ημέρες σε γραμμές, υπηρεσίες σε στήλες, με τα χρώματα των υπηρεσιών.' },
  { value: 'list', label: 'Αναθέσεις (λίστα)', help: 'Μία γραμμή ανά ανάθεση, με φίλτρα. Μπορεί να εισαχθεί ξανά ως ιστορικό.' },
  { value: 'perSoldier', label: 'Ανά στρατιώτη', help: 'Σύνολα και βαθμός δικαιοσύνης, με χρωματική κλίμακα.' },
  { value: 'soldiers', label: 'Στρατιώτες', help: 'Η λίστα προσωπικού, στη μορφή του προτύπου εισαγωγής.' },
  { value: 'duties', label: 'Υπηρεσίες', help: 'Η βιβλιοθήκη υπηρεσιών, στη μορφή του προτύπου εισαγωγής.' },
];

export const SOURCE_LABEL: Record<AssignmentSource, string> = {
  auto: 'Αυτόματη',
  manual: 'Χειροκίνητη',
  import: 'Εισαγωγή',
  replacement: 'Αντικατάσταση',
};

/** Everything the Excel and PDF exports show for a period, read once. */
export async function loadExportData(database: SchedulerDB, from: string, to: string): Promise<ExportData> {
  const [soldiers, duties, quals, assignments, fairness] = await Promise.all([
    database.soldiers.toArray(),
    database.duties.toArray(),
    database.qualifications.toArray(),
    assignmentsBetween(database, from, to),
    buildFairnessReport(database, from, to),
  ]);
  const soldierById = new Map(soldiers.map((s) => [s.id, s]));
  const dutyById = new Map(duties.map((d) => [d.id, d]));
  const grid = buildGrid(duties, assignmentEntries(assignments, soldierById), from, to);
  const totals = [...dayTotals(grid).values()];

  const rows: ExportRow[] = assignments
    .map((a) => {
      const s = soldierById.get(a.soldierId);
      const d = dutyById.get(a.dutyId);
      return {
        date: a.date,
        dutyId: a.dutyId,
        dutyName: d?.name ?? a.dutyNameSnapshot,
        color: d?.color ?? '#94a3b8',
        start: a.start.slice(11, 16),
        end: a.end.slice(11, 16),
        soldierName: s?.fullName ?? a.soldierNameSnapshot,
        militaryId: s?.militaryId ?? '',
        rank: s?.rank ?? '',
        source: a.source,
        locked: a.isLocked,
        notes: a.notes,
      };
    })
    .sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start) || a.dutyName.localeCompare(b.dutyName, 'el') || a.soldierName.localeCompare(b.soldierName, 'el'));

  const report = fairness.soldierReports
    .map((r) => ({ ...r, rank: soldierById.get(r.soldierId)?.rank ?? '', department: soldierById.get(r.soldierId)?.department ?? '' }))
    .sort((a, b) => a.name.localeCompare(b.name, 'el'));

  return {
    from,
    to,
    generatedAt: nowIso(),
    grid,
    rows,
    soldiers: soldiers.filter((s) => !s.deletedAt).sort((a, b) => a.fullName.localeCompare(b.fullName, 'el')),
    duties: duties.filter((d) => !d.deletedAt && !d.isTemplate).sort((a, b) => a.startTime.localeCompare(b.startTime) || a.name.localeCompare(b.name, 'el')),
    qualificationNames: new Map(quals.map((q) => [q.id, q.name])),
    report,
    fairnessScore: fairness.fairnessScore,
    required: totals.reduce((n, t) => n + t.required, 0),
    unfilled: totals.reduce((n, t) => n + t.unfilled, 0),
  };
}

/** Readable text colour (white or near-black) on a hex background. */
export function contrastText(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return '#0f172a';
  const n = parseInt(m[1], 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.4 ? '#0f172a' : '#ffffff';
}

/** The colour mixed with white: amount 0 = colour, 1 = white. */
export function tint(hex: string, amount: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return '#f1f5f9';
  const n = parseInt(m[1], 16);
  const mix = (v: number) => Math.round(v + (255 - v) * amount).toString(16).padStart(2, '0');
  return `#${mix((n >> 16) & 255)}${mix((n >> 8) & 255)}${mix(n & 255)}`;
}

export function exportFileName(kind: 'xlsx' | 'pdf', from: string, to: string): string {
  return `programma-ypiresion_${from}_${to}.${kind}`;
}
