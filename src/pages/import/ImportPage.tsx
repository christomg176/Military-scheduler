import { useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Link, useSearchParams } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, ArrowRight, CheckCircle2, Download, FileSpreadsheet, HardDrive, Upload } from 'lucide-react';
import { logActivity } from '../../db/activity';
import { backupFileName, exportBackup } from '../../db/backup';
import { db } from '../../db/schema';
import { setSetting } from '../../db/settings';
import { cn } from '../../lib/cn';
import { downloadBlob, downloadJson } from '../../lib/download';
import { auditPeriod } from '../../services/editing';
import { autoMap, detectHeaderRow, detectKind, kindDef, KINDS, mappedKeys, type ImportKind, type Mapping } from '../../services/import/entities';
import { IMPORT_MODES, planImport, runImport, sheetRequest, type ImportMode, type ImportResult, type PlannedRow, type RowAction } from '../../services/import/plan';
import { templateFileName, templateWorkbook } from '../../services/import/templates';
import { text, type Cell } from '../../services/import/values';
import { ACCEPTED_FILES, readWorkbook, type WorkbookData } from '../../services/import/workbook';
import { toast } from '../../state/toast';
import { Badge, type BadgeTone } from '../../ui/components/Badge';
import { Button } from '../../ui/components/Button';
import { Card } from '../../ui/components/Card';
import { NumberField, SelectField } from '../../ui/components/form';
import { PageHeader } from '../../ui/components/PageHeader';
import { Tabs } from '../../ui/components/Tabs';

type Step = 'file' | 'sheet' | 'map' | 'review' | 'done';
const STEPS: { value: Step; label: string }[] = [
  { value: 'file', label: 'Αρχείο' },
  { value: 'sheet', label: 'Φύλλο & τύπος' },
  { value: 'map', label: 'Στήλες' },
  { value: 'review', label: 'Έλεγχος' },
  { value: 'done', label: 'Ολοκλήρωση' },
];

const KIND_LINK: Record<ImportKind, string> = { soldiers: '/soldiers', duties: '/duties', assignments: '/schedule', availability: '/availability', exits: '/exits' };
const ACTION: Record<RowAction, { label: string; tone: BadgeTone }> = {
  create: { label: 'Νέα', tone: 'green' },
  update: { label: 'Ενημέρωση', tone: 'blue' },
  skip: { label: 'Παράλειψη', tone: 'neutral' },
  error: { label: 'Σφάλμα', tone: 'red' },
};
const isKind = (v: string | null): v is ImportKind => KINDS.some((k) => k.kind === v);

interface Setup {
  sheet: number;
  kind: ImportKind;
  headerRow: number;
  mapping: Mapping;
}

function setupFor(book: WorkbookData, sheet: number, kind?: ImportKind): Setup {
  const rows = book.sheets[sheet].rows;
  const headerRow = detectHeaderRow(rows, kind);
  const k = kind ?? detectKind(rows[headerRow] ?? [], book.sheets[sheet].name);
  return { sheet, kind: k, headerRow, mapping: autoMap(k, rows[headerRow] ?? []) };
}

export function ImportPage() {
  const [params] = useSearchParams();
  const wanted = isKind(params.get('kind')) ? (params.get('kind') as ImportKind) : null;
  const [step, setStep] = useState<Step>('file');
  const [book, setBook] = useState<WorkbookData | null>(null);
  const [setup, setSetup] = useState<Setup | null>(null);
  const [mode, setMode] = useState<ImportMode>('add');
  const [result, setResult] = useState<ImportResult | null>(null);

  const onBook = (b: WorkbookData) => {
    // Prefer the sheet that looks like what the user came to import.
    const guesses = b.sheets.map((_, i) => setupFor(b, i));
    const index = Math.max(0, wanted ? guesses.findIndex((g) => g.kind === wanted) : 0);
    setBook(b);
    setSetup(wanted && guesses[index]?.kind !== wanted ? setupFor(b, index, wanted) : guesses[index]);
    setResult(null);
    setStep('sheet');
  };

  const restart = () => {
    setBook(null);
    setSetup(null);
    setResult(null);
    setMode('add');
    setStep('file');
  };

  return (
    <>
      <PageHeader title="Εισαγωγή από Excel" subtitle="Στρατιώτες, υπηρεσίες, ιστορικό υπηρεσιών, άδειες και εξοδούχοι / αδειούχοι από αρχεία .xlsx, .xls ή .csv. Το αρχείο διαβάζεται μόνο σε αυτή τη συσκευή." />
      <Stepper step={step} />
      {step === 'file' && <FileStep defaultKind={wanted ?? 'soldiers'} onBook={onBook} />}
      {step === 'sheet' && book && setup && <SheetStep book={book} setup={setup} onChange={setSetup} onBack={restart} onNext={() => setStep('map')} />}
      {step === 'map' && book && setup && <MapStep book={book} setup={setup} onChange={setSetup} onBack={() => setStep('sheet')} onNext={() => setStep('review')} />}
      {step === 'review' && book && setup && (
        <ReviewStep
          book={book}
          setup={setup}
          mode={mode}
          onMode={setMode}
          onBack={() => setStep('map')}
          onDone={(r) => {
            setResult(r);
            setStep('done');
          }}
        />
      )}
      {step === 'done' && book && setup && result && (
        <DoneStep
          result={result}
          kind={setup.kind}
          onAnotherSheet={() => {
            setSetup(setupFor(book, setup.sheet));
            setMode('add');
            setResult(null);
            setStep('sheet');
          }}
          onRestart={restart}
          multiSheet={book.sheets.length > 1}
        />
      )}
    </>
  );
}

function Stepper({ step }: { step: Step }) {
  const current = STEPS.findIndex((s) => s.value === step);
  return (
    <ol className="mb-4 flex flex-wrap gap-2 text-sm" aria-label="Βήματα εισαγωγής">
      {STEPS.map((s, i) => (
        <li
          key={s.value}
          aria-current={i === current ? 'step' : undefined}
          className={cn(
            'flex items-center gap-2 rounded-full border px-3 py-1',
            i === current ? 'border-brand-600 bg-brand-50 font-medium text-brand-800 dark:bg-brand-900/40 dark:text-brand-200' : i < current ? 'border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300' : 'border-slate-200 text-slate-500 dark:text-slate-400 dark:border-slate-800',
          )}
        >
          <span className="tabular-nums">{i + 1}.</span> {s.label}
        </li>
      ))}
    </ol>
  );
}

function FileStep({ defaultKind, onBook }: { defaultKind: ImportKind; onBook: (b: WorkbookData) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [templateKind, setTemplateKind] = useState<ImportKind>(defaultKind);
  const [dragging, setDragging] = useState(false);

  const read = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      const b = readWorkbook(await file.arrayBuffer(), file.name);
      if (!b.sheets.length) toast.error('Το αρχείο δεν έχει δεδομένα.');
      else onBook(b);
    } catch {
      toast.error('Δεν ήταν δυνατή η ανάγνωση του αρχείου. Χρησιμοποιήστε .xlsx, .xls ή .csv.');
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  };

  const downloadTemplate = () => {
    downloadBlob(new Blob([templateWorkbook(templateKind) as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), templateFileName(templateKind));
  };

  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <Card title="Επιλογή αρχείου" className="lg:col-span-2">
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            void read(e.dataTransfer.files[0]);
          }}
          className={cn('flex flex-col items-center gap-3 rounded-xl border-2 border-dashed px-6 py-10 text-center', dragging ? 'border-brand-500 bg-brand-50 dark:bg-brand-900/30' : 'border-slate-300 dark:border-slate-700')}
        >
          <FileSpreadsheet className="h-10 w-10 text-slate-400" aria-hidden />
          <p className="text-sm text-slate-600 dark:text-slate-300">Σύρετε εδώ ένα αρχείο Excel ή CSV, ή</p>
          <Button onClick={() => input.current?.click()} disabled={busy}>
            <Upload className="h-4 w-4" aria-hidden /> {busy ? 'Ανάγνωση…' : 'Επιλογή αρχείου'}
          </Button>
          <input ref={input} type="file" accept={ACCEPTED_FILES} className="hidden" data-testid="import-file" onChange={(e) => void read(e.target.files?.[0])} />
          <p className="text-xs text-slate-500 dark:text-slate-400">Οι στήλες αναγνωρίζονται αυτόματα από τις επικεφαλίδες (ελληνικά ή αγγλικά) και μπορείτε να τις διορθώσετε. Τίποτα δεν αποθηκεύεται πριν από την τελική επιβεβαίωση.</p>
        </div>
      </Card>
      <Card title="Πρότυπα">
        <div className="space-y-3 text-sm">
          <p className="text-slate-600 dark:text-slate-300">Κατεβάστε ένα έτοιμο αρχείο με τις σωστές στήλες και δύο παραδείγματα.</p>
          <SelectField label="Τύπος" value={templateKind} onChange={setTemplateKind} options={KINDS.map((k) => ({ value: k.kind, label: k.label }))} />
          <p className="text-xs text-slate-500 dark:text-slate-400">{kindDef(templateKind).description}</p>
          <Button variant="secondary" onClick={downloadTemplate}>
            <Download className="h-4 w-4" aria-hidden /> Λήψη προτύπου
          </Button>
          <p className="text-xs text-slate-500 dark:text-slate-400">Σειρά για νέα δεδομένα: στρατιώτες και υπηρεσίες πρώτα, μετά ιστορικό, άδειες και εξοδούχοι.</p>
        </div>
      </Card>
    </div>
  );
}

function Nav({ onBack, onNext, nextLabel = 'Επόμενο', nextDisabled }: { onBack: () => void; onNext?: () => void; nextLabel?: string; nextDisabled?: boolean }) {
  return (
    <div className="mt-4 flex justify-between gap-2">
      <Button variant="secondary" onClick={onBack}>
        <ArrowLeft className="h-4 w-4" aria-hidden /> Πίσω
      </Button>
      {onNext && (
        <Button onClick={onNext} disabled={nextDisabled}>
          {nextLabel} <ArrowRight className="h-4 w-4" aria-hidden />
        </Button>
      )}
    </div>
  );
}

function PreviewTable({ rows, headerRow, from, count }: { rows: Cell[][]; headerRow: number; from: number; count: number }) {
  const shown = rows.slice(from, from + count);
  const width = Math.max(0, ...shown.map((r) => r.length));
  return (
    <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
      <table className="min-w-full text-xs">
        <tbody>
          {shown.map((r, i) => (
            <tr key={from + i} className={cn(from + i === headerRow && 'bg-brand-50 font-semibold dark:bg-brand-900/30', 'border-b border-slate-100 dark:border-slate-800')}>
              <th scope="row" className="px-2 py-1 text-right font-normal text-slate-500 dark:text-slate-400 tabular-nums">{from + i + 1}</th>
              {Array.from({ length: width }, (_, c) => (
                <td key={c} className="max-w-48 truncate px-2 py-1">{text(r[c] ?? null)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SheetStep({ book, setup, onChange, onBack, onNext }: { book: WorkbookData; setup: Setup; onChange: (s: Setup) => void; onBack: () => void; onNext: () => void }) {
  const rows = book.sheets[setup.sheet].rows;
  const detected = detectKind(rows[setup.headerRow] ?? [], book.sheets[setup.sheet].name);
  const setHeader = (headerRow: number) => onChange({ ...setup, headerRow, mapping: autoMap(setup.kind, rows[headerRow] ?? []) });
  return (
    <Card title={`Αρχείο: ${book.fileName}`}>
      <div className="grid gap-4 sm:grid-cols-3">
        <SelectField
          label="Φύλλο"
          value={String(setup.sheet)}
          onChange={(v) => onChange(setupFor(book, Number(v)))}
          options={book.sheets.map((s, i) => ({ value: String(i), label: `${s.name} (${s.rows.length} γραμμές)` }))}
        />
        <SelectField
          label="Τι περιέχει"
          value={setup.kind}
          onChange={(kind) => onChange({ ...setup, kind, mapping: autoMap(kind, rows[setup.headerRow] ?? []) })}
          options={KINDS.map((k) => ({ value: k.kind, label: k.kind === detected ? `${k.label} (αναγνωρίστηκε)` : k.label }))}
        />
        <NumberField label="Γραμμή επικεφαλίδων" min={1} max={rows.length} value={setup.headerRow + 1} onChange={(v) => setHeader(Math.min(rows.length - 1, Math.max(0, (v ?? 1) - 1)))} hint="Η γραμμή με τους τίτλους των στηλών." />
      </div>
      <p className="mt-3 text-sm text-slate-600 dark:text-slate-300">{kindDef(setup.kind).description}</p>
      <h3 className="mb-2 mt-4 text-sm font-medium">Προεπισκόπηση</h3>
      <PreviewTable rows={rows} headerRow={setup.headerRow} from={Math.max(0, setup.headerRow - 1)} count={8} />
      <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">{Math.max(0, rows.length - setup.headerRow - 1)} γραμμές δεδομένων κάτω από τις επικεφαλίδες.</p>
      <Nav onBack={onBack} onNext={onNext} />
    </Card>
  );
}

function MapStep({ book, setup, onChange, onBack, onNext }: { book: WorkbookData; setup: Setup; onChange: (s: Setup) => void; onBack: () => void; onNext: () => void }) {
  const rows = book.sheets[setup.sheet].rows;
  const header = rows[setup.headerRow] ?? [];
  const width = Math.max(header.length, ...rows.slice(setup.headerRow + 1, setup.headerRow + 30).map((r) => r.length));
  const def = kindDef(setup.kind);
  const auto = autoMap(setup.kind, header);
  const missing = def.check(mappedKeys(setup.mapping));
  const samples = (col: number) =>
    rows
      .slice(setup.headerRow + 1)
      .map((r) => text(r[col] ?? null))
      .filter(Boolean)
      .slice(0, 3);
  const assign = (col: number, key: string | null) => {
    const mapping = Array.from({ length: width }, (_, i) => setup.mapping[i] ?? null).map((k, i) => (i === col ? key : k === key ? null : k));
    onChange({ ...setup, mapping });
  };
  const options = [{ value: '', label: '— Αγνόηση —' }, ...def.fields.map((f) => ({ value: f.key, label: f.label }))];
  return (
    <Card title={`Αντιστοίχιση στηλών: ${def.label}`}>
      <p className="mb-3 text-sm text-slate-600 dark:text-slate-300">Ελέγξτε σε ποιο πεδίο πηγαίνει κάθε στήλη. Οι στήλες που δεν χρειάζονται μένουν στο «Αγνόηση».</p>
      <div className="overflow-x-auto">
        <table className="min-w-full text-sm">
          <thead className="text-left text-xs uppercase text-slate-500">
            <tr>
              <th className="px-3 py-2">Στήλη αρχείου</th>
              <th className="px-3 py-2">Παραδείγματα</th>
              <th className="px-3 py-2">Πεδίο</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {Array.from({ length: width }, (_, col) => {
              const key = setup.mapping[col] ?? null;
              const field = def.fields.find((f) => f.key === key);
              const title = text(header[col] ?? null) || `Στήλη ${col + 1}`;
              return (
                <tr key={col}>
                  <td className="px-3 py-2 font-medium">{title}</td>
                  <td className="max-w-64 truncate px-3 py-2 text-slate-500">{samples(col).join(' · ') || '—'}</td>
                  <td className="px-3 py-2">
                    <select aria-label={`Πεδίο για τη στήλη ${title}`} className="input" value={key ?? ''} onChange={(e) => assign(col, e.target.value || null)}>
                      {options.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                    <span className="mt-1 block text-xs text-slate-500 dark:text-slate-400">
                      {key && auto[col] === key ? 'Αυτόματη αντιστοίχιση. ' : ''}
                      {field?.hint ?? ''}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {missing && (
        <p role="alert" className="mt-3 flex items-center gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-900/30 dark:text-amber-200">
          <AlertTriangle className="h-4 w-4" aria-hidden /> {missing}
        </p>
      )}
      <Nav onBack={onBack} onNext={onNext} nextDisabled={!!missing} />
    </Card>
  );
}

type RowFilter = 'all' | 'error' | 'warning' | 'change';
const PAGE = 200;

function RowDetails({ r }: { r: PlannedRow }) {
  return (
    <ul className="space-y-0.5 text-xs">
      {r.errors.map((m) => (
        <li key={m} className="text-red-700 dark:text-red-300">{m}</li>
      ))}
      {r.warnings.map((m) => (
        <li key={m} className="text-amber-700 dark:text-amber-300">{m}</li>
      ))}
      {r.changes.map((m) => (
        <li key={m} className="text-slate-600 dark:text-slate-300">{m}</li>
      ))}
      {r.note && <li className="text-slate-500">{r.note}</li>}
    </ul>
  );
}

function ReviewStep({ book, setup, mode, onMode, onBack, onDone }: { book: WorkbookData; setup: Setup; mode: ImportMode; onMode: (m: ImportMode) => void; onBack: () => void; onDone: (r: ImportResult) => void }) {
  const request = useMemo(
    () => sheetRequest(book.sheets[setup.sheet], { kind: setup.kind, headerRow: setup.headerRow, mapping: setup.mapping, mode, fileName: book.fileName }),
    [book, setup, mode],
  );
  const plan = useLiveQuery(() => planImport(db, request), [request]);
  const [filter, setFilter] = useState<RowFilter>('all');
  const [limit, setLimit] = useState(PAGE);
  const [busy, setBusy] = useState(false);

  const rows = (plan?.rows ?? []).filter((r) => filter === 'all' || (filter === 'error' ? r.errors.length > 0 : filter === 'warning' ? r.warnings.length > 0 : r.action === 'create' || r.action === 'update'));
  const writes = plan ? plan.counts.create + plan.counts.update : 0;

  const backup = async () => {
    const b = await exportBackup(db);
    downloadJson(b, backupFileName());
    await setSetting('lastBackupAt', b.exportedAt);
    await logActivity('backup', 'Εξαγωγή αντιγράφου ασφαλείας (πριν από εισαγωγή)');
    toast.success('Το αντίγραφο ασφαλείας αποθηκεύτηκε.');
  };

  const run = async () => {
    setBusy(true);
    try {
      const r = await runImport(db, request);
      toast.success(`Εισαγωγή: ${r.created} νέες, ${r.updated} ενημερώσεις.`);
      onDone(r);
    } catch (e) {
      toast.error(`Η εισαγωγή απέτυχε: ${(e as Error).message}. Δεν αποθηκεύτηκε τίποτα.`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <Card title="Τι να γίνει με τις εγγραφές που υπάρχουν ήδη">
        <div role="radiogroup" aria-label="Τρόπος εισαγωγής" className="grid gap-2 sm:grid-cols-3">
          {IMPORT_MODES.map((m) => (
            <button
              key={m.value}
              type="button"
              role="radio"
              aria-checked={mode === m.value}
              onClick={() => onMode(m.value)}
              className={cn('rounded-lg border p-3 text-left text-sm', mode === m.value ? 'border-brand-600 bg-brand-50 dark:bg-brand-900/30' : 'border-slate-200 hover:border-slate-300 dark:border-slate-700')}
            >
              <span className="block font-medium">{m.label}</span>
              <span className="block text-xs text-slate-500 dark:text-slate-400">{m.help}</span>
            </button>
          ))}
        </div>
      </Card>

      <Card title={`Έλεγχος: ${kindDef(setup.kind).label}`}>
        {!plan ? (
          <p className="text-sm text-slate-500">Έλεγχος γραμμών…</p>
        ) : (
          <>
            <div className="mb-3 flex flex-wrap gap-2 text-sm" aria-label="Σύνοψη">
              <Badge tone="green">Νέες: {plan.counts.create}</Badge>
              <Badge tone="blue">Ενημερώσεις: {plan.counts.update}</Badge>
              <Badge tone="neutral">Παράλειψη: {plan.counts.skip}</Badge>
              <Badge tone={plan.counts.error ? 'red' : 'neutral'}>Σφάλματα: {plan.counts.error}</Badge>
              {plan.newQualifications.length > 0 && <Badge tone="amber">Νέα προσόντα: {plan.newQualifications.join(', ')}</Badge>}
            </div>
            {plan.counts.error > 0 && <p className="mb-3 text-sm text-red-700 dark:text-red-300">Οι γραμμές με σφάλματα δεν θα εισαχθούν. Διορθώστε το αρχείο και ξαναδοκιμάστε, ή συνεχίστε με τις υπόλοιπες.</p>}
            <Tabs
              label="Φίλτρο γραμμών"
              value={filter}
              onChange={(f) => {
                setFilter(f);
                setLimit(PAGE);
              }}
              tabs={[
                { value: 'all', label: 'Όλες', count: plan.rows.length },
                { value: 'change', label: 'Αλλαγές', count: plan.counts.create + plan.counts.update },
                { value: 'error', label: 'Σφάλματα', count: plan.rows.filter((r) => r.errors.length).length },
                { value: 'warning', label: 'Προειδοποιήσεις', count: plan.rows.filter((r) => r.warnings.length).length },
              ]}
            />
            {rows.length === 0 ? (
              <p className="py-6 text-center text-sm text-slate-500">Καμία γραμμή.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full text-sm">
                  <thead className="text-left text-xs uppercase text-slate-500">
                    <tr>
                      <th className="px-3 py-2">Γραμμή</th>
                      <th className="px-3 py-2">Εγγραφή</th>
                      <th className="px-3 py-2">Ενέργεια</th>
                      <th className="px-3 py-2">Λεπτομέρειες</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {rows.slice(0, limit).map((r) => (
                      <tr key={r.row} className="align-top">
                        <td className="px-3 py-2 tabular-nums text-slate-500">{r.row}</td>
                        <td className="px-3 py-2 font-medium">{r.label}</td>
                        <td className="px-3 py-2">
                          <Badge tone={ACTION[r.action].tone}>{ACTION[r.action].label}</Badge>
                        </td>
                        <td className="px-3 py-2">
                          <RowDetails r={r} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {rows.length > limit && (
                  <Button variant="ghost" className="mt-2" onClick={() => setLimit(limit + PAGE)}>
                    Εμφάνιση περισσότερων ({rows.length - limit})
                  </Button>
                )}
              </div>
            )}
          </>
        )}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
          <Button variant="secondary" onClick={onBack}>
            <ArrowLeft className="h-4 w-4" aria-hidden /> Πίσω
          </Button>
          <div className="flex flex-wrap gap-2">
            <Button variant="ghost" onClick={() => void backup()} title="Η εισαγωγή δεν αναιρείται. Κρατήστε πρώτα αντίγραφο.">
              <HardDrive className="h-4 w-4" aria-hidden /> Αντίγραφο ασφαλείας πρώτα
            </Button>
            <Button onClick={() => void run()} disabled={!plan || writes === 0 || busy}>
              {busy ? 'Εισαγωγή…' : `Εισαγωγή (${writes})`}
            </Button>
          </div>
        </div>
      </Card>
    </div>
  );
}

function DoneStep({ result, kind, onAnotherSheet, onRestart, multiSheet }: { result: ImportResult; kind: ImportKind; onAnotherSheet: () => void; onRestart: () => void; multiSheet: boolean }) {
  const { plan } = result;
  const conflicts = useLiveQuery(async () => {
    if (!plan.dateRange || kind === 'soldiers' || kind === 'duties') return 0;
    const audit = await auditPeriod(db, plan.dateRange.from, plan.dateRange.to);
    if (kind !== 'assignments') return audit.size;
    const imported = new Set(plan.ops.assignments.map((a) => a.id));
    return [...audit.keys()].filter((id) => imported.has(id)).length;
  }, [plan, kind]);
  return (
    <Card>
      <div className="flex items-start gap-3">
        <CheckCircle2 className="mt-0.5 h-6 w-6 text-brand-600" aria-hidden />
        <div className="space-y-2 text-sm">
          <p className="text-base font-medium">Η εισαγωγή ολοκληρώθηκε</p>
          <p>
            Νέες: <strong>{result.created}</strong> · Ενημερώσεις: <strong>{result.updated}</strong> · Παράλειψη: {plan.counts.skip} · Με σφάλματα (δεν εισήχθησαν): {plan.counts.error}
          </p>
          {plan.newQualifications.length > 0 && <p>Νέα προσόντα: {plan.newQualifications.join(', ')}</p>}
          {!!conflicts && (
            <p className="flex items-center gap-2 rounded-lg bg-amber-50 px-3 py-2 text-amber-800 dark:bg-amber-900/30 dark:text-amber-200">
              <AlertTriangle className="h-4 w-4" aria-hidden />
              {conflicts} {conflicts === 1 ? 'υπηρεσία παραβιάζει' : 'υπηρεσίες παραβιάζουν'} κανόνες (άδεια, εξοδούχος, ανάπαυση…).{' '}
              <Link to="/replacements" className="font-medium underline">
                Αντικαταστάσεις
              </Link>
            </p>
          )}
          <div className="flex flex-wrap gap-2 pt-2">
            <Link to={KIND_LINK[kind]} className="inline-flex items-center gap-2 rounded-lg bg-brand-700 px-4 py-2 text-sm font-medium text-white hover:bg-brand-800 dark:bg-brand-600">
              Μετάβαση: {kindDef(kind).label}
            </Link>
            {multiSheet && (
              <Button variant="secondary" onClick={onAnotherSheet}>
                Άλλο φύλλο του ίδιου αρχείου
              </Button>
            )}
            <Button variant="secondary" onClick={onRestart}>
              Νέα εισαγωγή
            </Button>
          </div>
        </div>
      </div>
    </Card>
  );
}
