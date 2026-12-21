import * as XLSX from 'xlsx';
import { kindDef, templateHeaders, type ImportKind } from './entities';

/** Fictitious example rows (no real people or units), in TEMPLATE_KEYS order. */
const EXAMPLES: Record<ImportKind, (string | number)[][]> = {
  soldiers: [
    ['Παράδειγμα Ένα', 'Π-0001', 'Στρ.', 'Γραφέας', 'Α Διμοιρία', 'ενεργός', 'Οδηγός', 'όχι', 'όχι', '', ''],
    ['Παράδειγμα Δύο', 'Π-0002', 'Δνέας', '', 'Β Διμοιρία', 'ενεργός', '', 'ναι', 'όχι', 3, 'Παράδειγμα σημείωσης'],
  ],
  duties: [
    ['Σκοπιά Παράδειγμα', 'Σκοπιά', '08:00', '14:00', 1, 3, 3, 'όχι', 'όχι', 0, 8, 'καθημερινά', '#2563eb', 'ναι', ''],
    ['Νυχτερινή Παράδειγμα', 'Σκοπιά', '22:00', '06:00', 2, 4, 4, 'ναι', 'όχι', 8, 8, 'Δευ-Παρ', '#4f46e5', 'ναι', ''],
  ],
  assignments: [
    ['05/01/2026', 'Σκοπιά Παράδειγμα', 'Παράδειγμα Ένα', 'Π-0001', 'όχι', ''],
    ['05/01/2026', 'Νυχτερινή Παράδειγμα', 'Παράδειγμα Δύο', 'Π-0002', 'όχι', ''],
  ],
  availability: [
    ['Παράδειγμα Ένα', 'Π-0001', 'άδεια', '10/01/2026', '14/01/2026', 'Κανονική άδεια'],
    ['Παράδειγμα Δύο', 'Π-0002', 'αναρρωτική', '12/01/2026', '', ''],
  ],
  exits: [
    ['Παράδειγμα Ένα', 'Π-0001', '05/01/2026', 'Εξοδούχος'],
    ['Παράδειγμα Δύο', 'Π-0002', '05/01/2026', 'Αδειούχος'],
  ],
};

/** A ready-to-fill .xlsx with the right headers and two example rows. */
export function templateWorkbook(kind: ImportKind): Uint8Array {
  const def = kindDef(kind);
  const ws = XLSX.utils.aoa_to_sheet([templateHeaders(kind), ...EXAMPLES[kind]]);
  ws['!cols'] = templateHeaders(kind).map((h) => ({ wch: Math.max(12, h.length + 2) }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, def.label.slice(0, 31).replace(/[\\/?*[\]:]/g, '-'));
  return new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer);
}

export function templateFileName(kind: ImportKind): string {
  return `protypo-eisagogis-${kind}.xlsx`;
}
