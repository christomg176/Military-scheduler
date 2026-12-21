import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useSearchParams } from 'react-router-dom';
import { FileDown, FileSpreadsheet, FileText } from 'lucide-react';
import { logActivity } from '../../db/activity';
import { db } from '../../db/schema';
import { getSetting, setSetting } from '../../db/settings';
import { addDaysIso, addMonthsIso, endOfMonthIso, formatDateEl, isIsoDate, startOfMonthIso, startOfWeekIso, todayIso } from '../../lib/dates';
import { downloadBlob } from '../../lib/download';
import { EXCEL_SHEETS as SHEETS, exportFileName, loadExportData, type ExcelSheet } from '../../services/export/data';
// pdf.ts loads pdfmake itself only when a PDF is rendered.
import { buildPdfDefinition, DEFAULT_PDF_OPTIONS, renderPdf, type PdfLayout, type PdfOptions, type PdfOrientation } from '../../services/export/pdf';
import { assignmentsBetween } from '../../services/scheduling';
import { toast } from '../../state/toast';
import { Button } from '../../ui/components/Button';
import { Card } from '../../ui/components/Card';
import { SelectField, TextField, Toggle } from '../../ui/components/form';
import { PageHeader } from '../../ui/components/PageHeader';

const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

function quickRanges(): { label: string; from: string; to: string }[] {
  const today = todayIso();
  const week = startOfWeekIso(today);
  const month = startOfMonthIso(today);
  const nextMonth = addMonthsIso(month, 1);
  return [
    { label: 'Αυτή η εβδομάδα', from: week, to: addDaysIso(week, 6) },
    { label: 'Επόμενη εβδομάδα', from: addDaysIso(week, 7), to: addDaysIso(week, 13) },
    { label: 'Αυτός ο μήνας', from: month, to: endOfMonthIso(month) },
    { label: 'Επόμενος μήνας', from: nextMonth, to: endOfMonthIso(nextMonth) },
  ];
}

export function ExportPage() {
  const [params] = useSearchParams();
  const week = startOfWeekIso(todayIso());
  const [from, setFrom] = useState(isIsoDate(params.get('from')) ? params.get('from')! : week);
  const [to, setTo] = useState(isIsoDate(params.get('to')) ? params.get('to')! : addDaysIso(week, 6));
  const valid = isIsoDate(from) && isIsoDate(to) && from <= to;
  const count = useLiveQuery(() => (valid ? assignmentsBetween(db, from, to).then((a) => a.length) : 0), [from, to, valid]);
  const period = valid ? `${formatDateEl(from, 'dd/MM')}–${formatDateEl(to, 'dd/MM/yyyy')}` : '';

  return (
    <>
      <PageHeader title="Εξαγωγή" subtitle="Το πρόγραμμα σε Excel (με χρώματα, φίλτρα και σταθερές επικεφαλίδες) ή σε PDF για τον πίνακα ανακοινώσεων. Τα αρχεία δημιουργούνται σε αυτή τη συσκευή." />
      <Card title="Περίοδος" className="mb-4">
        <div className="flex flex-wrap items-end gap-3">
          <TextField label="Από" type="date" value={from} onChange={setFrom} />
          <TextField label="Έως" type="date" value={to} onChange={setTo} error={isIsoDate(from) && isIsoDate(to) && from > to ? 'Η λήξη πρέπει να είναι μετά την έναρξη.' : undefined} />
          <div className="flex flex-wrap gap-2 pb-1">
            {quickRanges().map((r) => (
              <Button
                key={r.label}
                size="sm"
                variant={r.from === from && r.to === to ? 'primary' : 'secondary'}
                onClick={() => {
                  setFrom(r.from);
                  setTo(r.to);
                }}
              >
                {r.label}
              </Button>
            ))}
          </div>
        </div>
        {valid && <p className="mt-3 text-sm text-slate-600 dark:text-slate-300">{count === undefined ? 'Μέτρηση…' : `${count} αναθέσεις στην περίοδο ${period}.`}</p>}
      </Card>
      <div className="grid gap-4 lg:grid-cols-2">
        <ExcelCard from={from} to={to} valid={valid} period={period} />
        <PdfCard from={from} to={to} valid={valid} period={period} />
      </div>
    </>
  );
}

function ExcelCard({ from, to, valid, period }: { from: string; to: string; valid: boolean; period: string }) {
  const [sheets, setSheets] = useState<ExcelSheet[]>(['schedule', 'list', 'perSoldier']);
  const [busy, setBusy] = useState(false);
  const toggle = (s: ExcelSheet, on: boolean) => setSheets((cur) => (on ? [...cur, s] : cur.filter((x) => x !== s)));

  const run = async () => {
    setBusy(true);
    try {
      const [{ buildExcel }, data] = await Promise.all([import('../../services/export/excel'), loadExportData(db, from, to)]);
      const bytes = await buildExcel(data, sheets);
      downloadBlob(new Blob([bytes as BlobPart], { type: XLSX_TYPE }), exportFileName('xlsx', from, to));
      const names = SHEETS.filter((s) => sheets.includes(s.value)).map((s) => s.label).join(', ');
      await logActivity('export', `Εξαγωγή Excel ${period}: ${names}.`);
      toast.success('Το αρχείο Excel δημιουργήθηκε.');
    } catch (e) {
      toast.error(`Αποτυχία εξαγωγής: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title={<span className="flex items-center gap-2"><FileSpreadsheet className="h-5 w-5 text-brand-600" aria-hidden /> Excel (.xlsx)</span>}>
      <div className="space-y-3">
        {SHEETS.map((s) => (
          <Toggle key={s.value} label={s.label} hint={s.help} checked={sheets.includes(s.value)} onChange={(on) => toggle(s.value, on)} />
        ))}
        <Button onClick={() => void run()} disabled={!valid || busy || sheets.length === 0}>
          <FileDown className="h-4 w-4" aria-hidden /> {busy ? 'Δημιουργία…' : 'Λήψη Excel'}
        </Button>
      </div>
    </Card>
  );
}

const PDF_KEY = 'pdfOptions';

function PdfCard({ from, to, valid, period }: { from: string; to: string; valid: boolean; period: string }) {
  const saved = useLiveQuery(() => getSetting<PdfOptions>(PDF_KEY, DEFAULT_PDF_OPTIONS), []);
  const [draft, setDraft] = useState<PdfOptions | null>(null);
  const [busy, setBusy] = useState(false);
  const o: PdfOptions = draft ?? { ...DEFAULT_PDF_OPTIONS, ...saved };
  const set = (patch: Partial<PdfOptions>) => setDraft({ ...o, ...patch });

  const run = async () => {
    setBusy(true);
    try {
      const [{ loadPdfFonts }, data] = await Promise.all([import('../../services/export/pdfFonts'), loadExportData(db, from, to)]);
      const bytes = await renderPdf(buildPdfDefinition(data, o), await loadPdfFonts());
      downloadBlob(new Blob([bytes as BlobPart], { type: 'application/pdf' }), exportFileName('pdf', from, to));
      // The texts (title, unit, signatures) are kept for the next export.
      await setSetting(PDF_KEY, o);
      await logActivity('export', `Εξαγωγή PDF ${period} (${o.layout === 'grid' ? 'πίνακας' : 'ανά ημέρα'}, ${o.orientation === 'landscape' ? 'οριζόντια' : 'κάθετη'}).`);
      toast.success('Το PDF δημιουργήθηκε.');
    } catch (e) {
      toast.error(`Αποτυχία εξαγωγής: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title={<span className="flex items-center gap-2"><FileText className="h-5 w-5 text-brand-600" aria-hidden /> PDF (A4)</span>}>
      {!saved ? (
        <p className="text-sm text-slate-500">Φόρτωση…</p>
      ) : (
        <div className="space-y-3">
          <TextField label="Τίτλος" value={o.title} onChange={(title) => set({ title })} />
          <TextField label="Υπότιτλος" value={o.subtitle} onChange={(subtitle) => set({ subtitle })} hint="Προαιρετικό, π.χ. το τμήμα όπως θέλετε να φαίνεται." />
          <div className="grid gap-3 sm:grid-cols-2">
            <SelectField<PdfLayout>
              label="Διάταξη"
              value={o.layout}
              onChange={(layout) => set({ layout })}
              options={[
                { value: 'grid', label: 'Πίνακας (ημέρες × υπηρεσίες)' },
                { value: 'daily', label: 'Ανά ημέρα (λίστα)' },
              ]}
            />
            <SelectField<PdfOrientation>
              label="Προσανατολισμός"
              value={o.orientation}
              onChange={(orientation) => set({ orientation })}
              options={[
                { value: 'landscape', label: 'Οριζόντια' },
                { value: 'portrait', label: 'Κάθετη' },
              ]}
            />
          </div>
          <TextField label="Υπογραφές" value={o.signatures.join(', ')} onChange={(v) => set({ signatures: v.split(',').map((s) => s.trimStart()) })} placeholder="Ο Συντάξας, Θεωρήθηκε" hint="Χωρισμένες με κόμμα· κενό = χωρίς υπογραφές." />
          <Toggle label="Σύνοψη ανά στρατιώτη" hint="Επιπλέον σελίδα με σύνολα και βαθμό δικαιοσύνης." checked={o.includeSummary} onChange={(includeSummary) => set({ includeSummary })} />
          <Button onClick={() => void run()} disabled={!valid || busy}>
            <FileDown className="h-4 w-4" aria-hidden /> {busy ? 'Δημιουργία…' : 'Λήψη PDF'}
          </Button>
        </div>
      )}
    </Card>
  );
}
