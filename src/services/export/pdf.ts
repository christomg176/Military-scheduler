import type { Content, TableCell, TDocumentDefinitions } from 'pdfmake/interfaces';
import { formatDateEl, isWeekendDate } from '../../lib/dates';
import { contrastText, tint, type ExportData } from './data';

export type PdfLayout = 'grid' | 'daily';
export type PdfOrientation = 'portrait' | 'landscape';

export interface PdfOptions {
  orientation: PdfOrientation;
  layout: PdfLayout;
  title: string;
  /** Free text under the title, e.g. the unit's name as the user wants it shown. */
  subtitle: string;
  includeSummary: boolean;
  /** Signature captions, e.g. ["Ο Συντάξας", "Θεωρήθηκε"]. */
  signatures: string[];
}

export const DEFAULT_PDF_OPTIONS: PdfOptions = {
  orientation: 'landscape',
  layout: 'grid',
  title: 'Πρόγραμμα υπηρεσιών',
  subtitle: '',
  includeSummary: false,
  signatures: [],
};

export interface PdfFonts {
  regular: Uint8Array;
  bold: Uint8Array;
}

const FONT = 'NotoSans';
const MUTED = '#64748b';
const GAP = '#b91c1c';

/** Duty columns per table before the grid is split (the date column repeats). */
const COLUMNS_PER_TABLE: Record<PdfOrientation, number> = { portrait: 5, landscape: 8 };

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out.length ? out : [[]];
}

function cellText(entries: string[], required: number): Content {
  const gap = Math.max(0, required - entries.length);
  const parts: Content[] = entries.map((e) => ({ text: e }));
  if (gap) parts.push({ text: gap === 1 ? 'κενό' : `κενό (${gap})`, color: GAP, italics: true });
  if (!parts.length) return { text: '' };
  return { stack: parts };
}

function gridTables(data: ExportData, o: PdfOptions): Content[] {
  const groups = chunk(data.grid.rows, COLUMNS_PER_TABLE[o.orientation]);
  return groups.map((rows, gi) => {
    const header: TableCell[] = [
      { text: 'Ημέρα', style: 'th', fillColor: '#334155', color: '#ffffff' },
      ...rows.map((r) => ({ stack: [{ text: r.name, bold: true }, { text: r.time, fontSize: 7 }], style: 'th', fillColor: r.color, color: contrastText(r.color) })),
    ];
    const body: TableCell[][] = data.grid.dates.map((date) => {
      const weekend = isWeekendDate(date);
      const fillColor = weekend ? '#fef9c3' : undefined;
      return [
        { text: formatDateEl(date, 'EEE dd/MM'), bold: true, fillColor, noWrap: true },
        ...rows.map((r) => {
          const c = r.cells[date];
          const off = c.required === 0 && c.entries.length === 0;
          return { ...(cellText(c.entries.map((e) => e.label), c.required) as object), fillColor: off ? '#f1f5f9' : fillColor } as TableCell;
        }),
      ];
    });
    return {
      table: { headerRows: 1, dontBreakRows: true, widths: ['auto', ...rows.map(() => '*')], body: [header, ...body] },
      layout: 'scheduleGrid',
      fontSize: 8,
      margin: [0, gi ? 14 : 6, 0, 0],
      pageBreak: gi ? 'before' : undefined,
    } as Content;
  });
}

function dailyBlocks(data: ExportData): Content[] {
  return data.grid.dates.map((date) => {
    const rows = data.grid.rows.filter((r) => r.cells[date].required > 0 || r.cells[date].entries.length > 0);
    const body: TableCell[][] = rows.map((r) => {
      const c = r.cells[date];
      return [
        { text: r.name, bold: true, fillColor: tint(r.color, 0.75) },
        { text: r.time, noWrap: true },
        cellText(c.entries.map((e) => e.label), c.required) as TableCell,
      ];
    });
    return {
      unbreakable: true,
      margin: [0, 8, 0, 0],
      stack: [
        { text: formatDateEl(date, 'EEEE dd/MM/yyyy'), style: 'dayTitle', fillColor: isWeekendDate(date) ? '#fef9c3' : undefined },
        rows.length
          ? { table: { widths: ['30%', 'auto', '*'], body: [[{ text: 'Υπηρεσία', style: 'th' }, { text: 'Ώρες', style: 'th' }, { text: 'Στρατιώτες', style: 'th' }], ...body], headerRows: 1 }, layout: 'scheduleGrid', fontSize: 9 }
          : { text: 'Καμία υπηρεσία.', color: MUTED, fontSize: 9 },
      ],
    } as Content;
  });
}

function summaryTable(data: ExportData): Content {
  const header = ['Στρατιώτης', 'Βαθμός', 'Σύνολο', 'Δύσκολες', 'Νυχτερινές', 'ΣΚ', 'Ώρες', 'Δικαιοσύνη'].map((text) => ({ text, style: 'th' }));
  const body = data.report.map((r) => [
    r.name,
    r.rank,
    String(r.total),
    String(r.difficult),
    String(r.night),
    String(r.weekend),
    String(Math.round(r.hours)),
    { text: String(r.score), color: r.score < 70 ? GAP : undefined, bold: r.score < 70 },
  ]);
  return {
    pageBreak: 'before',
    stack: [
      { text: 'Σύνοψη ανά στρατιώτη', style: 'h2' },
      data.fairnessScore !== null ? { text: `Συνολικός βαθμός δικαιοσύνης: ${data.fairnessScore}/100`, color: MUTED, margin: [0, 0, 0, 6] } : '',
      data.report.length
        ? { table: { headerRows: 1, widths: ['*', 'auto', 'auto', 'auto', 'auto', 'auto', 'auto', 'auto'], body: [header, ...body] }, layout: 'scheduleGrid', fontSize: 9 }
        : { text: 'Δεν υπάρχουν στρατιώτες.', color: MUTED },
    ],
  } as Content;
}

function signatureBlock(captions: string[]): Content {
  return {
    unbreakable: true,
    margin: [0, 28, 0, 0],
    columns: captions.map((c) => ({ width: '*', alignment: 'center', stack: [{ text: c, bold: true }, { text: '\n\n\n______________________', color: MUTED }] })),
  } as Content;
}

/** The pdfmake document: A4, Greek text in Noto Sans, page numbers in the footer. */
export function buildPdfDefinition(data: ExportData, o: PdfOptions): TDocumentDefinitions {
  const period = `${formatDateEl(data.from, 'dd/MM/yyyy')} – ${formatDateEl(data.to, 'dd/MM/yyyy')}`;
  const generated = formatDateEl(data.generatedAt.slice(0, 10), 'dd/MM/yyyy');
  const signatures = o.signatures.map((s) => s.trim()).filter(Boolean);
  const content: Content[] = [
    { text: o.title.trim() || DEFAULT_PDF_OPTIONS.title, style: 'h1' },
    ...(o.subtitle.trim() ? [{ text: o.subtitle.trim(), style: 'subtitle' } as Content] : []),
    { text: `Περίοδος: ${period}${data.unfilled ? ` · Κενές θέσεις: ${data.unfilled}` : ''}`, color: MUTED, fontSize: 9, margin: [0, 0, 0, 4] },
    ...(data.grid.rows.length === 0 ? [{ text: 'Δεν υπάρχουν υπηρεσίες σε αυτή την περίοδο.', color: MUTED } as Content] : o.layout === 'grid' ? gridTables(data, o) : dailyBlocks(data)),
    ...(signatures.length ? [signatureBlock(signatures)] : []),
    ...(o.includeSummary ? [summaryTable(data)] : []),
  ];
  return {
    pageSize: 'A4',
    pageOrientation: o.orientation,
    pageMargins: [28, 32, 28, 40],
    info: { title: `${o.title || DEFAULT_PDF_OPTIONS.title} ${period}`, creator: 'Πρόγραμμα Υπηρεσιών' },
    defaultStyle: { font: FONT, fontSize: 10 },
    styles: {
      h1: { fontSize: 16, bold: true, margin: [0, 0, 0, 2] },
      h2: { fontSize: 13, bold: true, margin: [0, 0, 0, 4] },
      subtitle: { fontSize: 11, margin: [0, 0, 0, 2] },
      th: { bold: true, fillColor: '#e2e8f0' },
      dayTitle: { fontSize: 11, bold: true, margin: [0, 0, 0, 3] },
    },
    footer: (page, pages) => ({
      columns: [
        { text: `Εκτυπώθηκε ${generated}`, color: MUTED },
        { text: `Σελίδα ${page} από ${pages}`, alignment: 'right', color: MUTED },
      ],
      fontSize: 8,
      margin: [28, 12, 28, 0],
    }),
    content,
  };
}

function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

type PdfMake = typeof import('pdfmake/build/pdfmake');

let ready: Promise<PdfMake> | null = null;

/** pdfmake with the Greek font registered and every URL/file access refused. */
function pdfMake(fonts: PdfFonts): Promise<PdfMake> {
  ready ??= import('pdfmake/build/pdfmake').then((mod) => {
    const pm = ((mod as unknown as { default?: PdfMake }).default ?? mod) as PdfMake;
    pm.addVirtualFileSystem({ 'NotoSans-Regular.ttf': toBase64(fonts.regular), 'NotoSans-Bold.ttf': toBase64(fonts.bold) });
    pm.setFonts({ [FONT]: { normal: 'NotoSans-Regular.ttf', bold: 'NotoSans-Bold.ttf', italics: 'NotoSans-Regular.ttf', bolditalics: 'NotoSans-Bold.ttf' } });
    pm.setUrlAccessPolicy(() => false);
    pm.setLocalAccessPolicy?.(() => false);
    pm.addTableLayouts({
      scheduleGrid: {
        hLineWidth: () => 0.5,
        vLineWidth: () => 0.5,
        hLineColor: () => '#94a3b8',
        vLineColor: () => '#94a3b8',
        paddingLeft: () => 3,
        paddingRight: () => 3,
        paddingTop: () => 2,
        paddingBottom: () => 2,
      },
    });
    return pm;
  });
  return ready;
}

export async function renderPdf(definition: TDocumentDefinitions, fonts: PdfFonts): Promise<Uint8Array> {
  const pm = await pdfMake(fonts);
  const buffer = await pm.createPdf(definition).getBuffer();
  return new Uint8Array(buffer);
}
