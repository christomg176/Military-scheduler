import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { BookmarkPlus, Clock, Copy, FilePlus2, FileUp, LayoutTemplate, ListRestart, Moon, Pencil, Plus, RotateCcw, Search, ShieldAlert, Trash2, Users } from 'lucide-react';
import {
  createFromTemplate,
  deleteDuty,
  describeRecurrence,
  duplicateDuty,
  restoreDefaultLibrary,
  restoreDuty,
  saveAsTemplate,
  setDutyActive,
} from '../../db/repositories/duties';
import { dutyDurationMinutes } from '../../engine/slots';
import { useAllDuties } from '../../hooks/useData';
import { el } from '../../i18n/el';
import { toast } from '../../state/toast';
import { Badge } from '../../ui/components/Badge';
import { Button } from '../../ui/components/Button';
import { ConfirmDialog } from '../../ui/components/ConfirmDialog';
import { EmptyState } from '../../ui/components/EmptyState';
import { SelectField, TextField, Toggle } from '../../ui/components/form';
import { Modal } from '../../ui/components/Modal';
import { PageHeader } from '../../ui/components/PageHeader';
import { Tabs } from '../../ui/components/Tabs';
import type { Duty } from '../../validation/schemas';
import { formatDuration } from '../../lib/dutyFormat';
import { DutyForm } from './DutyForm';

type Tab = 'default' | 'custom' | 'active' | 'templates' | 'deleted';
type SortKey = 'name' | 'startTime' | 'difficulty' | 'importance' | 'requiredPersonnel';

const TAB_FILTERS: Record<Tab, (d: Duty) => boolean> = {
  default: (d) => !d.deletedAt && !d.isTemplate && d.isDefault,
  custom: (d) => !d.deletedAt && !d.isTemplate && !d.isDefault,
  active: (d) => !d.deletedAt && !d.isTemplate && d.isActive,
  templates: (d) => !d.deletedAt && d.isTemplate,
  deleted: (d) => !!d.deletedAt,
};

/** Small modal asking for a name: used for "save as template" and "create from template". */
function NameModal({ title, label, initial, templates, onSubmit, onClose }: { title: string; label: string; initial: string; templates?: Duty[]; onSubmit: (name: string, templateId?: string) => Promise<void>; onClose: () => void }) {
  const [name, setName] = useState(initial);
  const [templateId, setTemplateId] = useState(templates?.[0]?.id ?? '');
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (!name.trim()) return;
    setBusy(true);
    try {
      await onSubmit(name.trim(), templateId || undefined);
      onClose();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={title}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>{el.common.cancel}</Button>
          <Button onClick={submit} disabled={busy || !name.trim() || (!!templates && !templateId)}>{el.common.save}</Button>
        </>
      }
    >
      <div className="space-y-4">
        {templates && (
          <SelectField
            label="Πρότυπο"
            value={templateId}
            onChange={(v) => {
              setTemplateId(v);
              const t = templates.find((x) => x.id === v);
              if (t) setName(t.name.replace(/^Πρότυπο:\s*/, ''));
            }}
            options={templates.map((t) => ({ value: t.id, label: t.name }))}
          />
        )}
        <TextField label={label} value={name} onChange={setName} required autoFocus />
      </div>
    </Modal>
  );
}

function DutyCard({ duty, onEdit, onDuplicate, onTemplate, onDelete, onUseTemplate }: { duty: Duty; onEdit: () => void; onDuplicate: () => void; onTemplate: () => void; onDelete: () => void; onUseTemplate: () => void }) {
  const minutes = dutyDurationMinutes(duty.startTime, duty.endTime);
  const ruleCount = duty.eligibleSoldierIds.length + duty.excludedSoldierIds.length + duty.requiredQualificationIds.length;
  return (
    <article className="flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <div className="h-1.5" style={{ background: duty.color }} aria-hidden />
      <div className="flex flex-1 flex-col p-4">
        <header className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 className="truncate font-semibold text-slate-900 dark:text-slate-50">{duty.name}</h3>
            <p className="text-xs text-slate-500">
              {duty.category && duty.category !== duty.name ? `${duty.category} · ` : ''}
              {duty.isTemplate ? 'Πρότυπο' : duty.isDefault ? 'Προεπιλεγμένη' : 'Προσαρμοσμένη'}
            </p>
          </div>
          {!duty.isTemplate && !duty.deletedAt && (
            <Toggle label={<span className="sr-only">Ενεργή: {duty.name}</span>} checked={duty.isActive} onChange={(v) => setDutyActive(duty.id, v)} />
          )}
        </header>
        {duty.description && <p className="mt-2 line-clamp-2 text-sm text-slate-600 dark:text-slate-400">{duty.description}</p>}
        <div className="mt-3 flex flex-wrap gap-1.5">
          <Badge><Clock className="h-3 w-3" aria-hidden />{duty.startTime}–{duty.endTime} · {formatDuration(minutes)}</Badge>
          <Badge><Users className="h-3 w-3" aria-hidden />{duty.requiredPersonnel} άτομα</Badge>
          <Badge tone={duty.difficulty >= 4 ? 'red' : duty.difficulty <= 2 ? 'green' : 'neutral'}>Δυσκολία {duty.difficulty}/5</Badge>
          <Badge>Σημασία {duty.importance}/5</Badge>
          {duty.isNight && <Badge tone="violet"><Moon className="h-3 w-3" aria-hidden />Νυχτερινή</Badge>}
          {duty.isWeekend && <Badge tone="blue">Σ/Κ</Badge>}
          <Badge>{describeRecurrence(duty.recurrence)}</Badge>
          {(duty.minRestBeforeHours > 0 || duty.minRestAfterHours > 0) && <Badge>Ανάπαυση {duty.minRestBeforeHours}/{duty.minRestAfterHours} ώρ.</Badge>}
          {ruleCount > 0 && <Badge tone="amber"><ShieldAlert className="h-3 w-3" aria-hidden />{ruleCount} κανόνες</Badge>}
        </div>
        <footer className="mt-4 flex flex-wrap gap-1 border-t border-slate-100 pt-3 dark:border-slate-800">
          {duty.deletedAt ? (
            <Button size="sm" variant="ghost" onClick={() => restoreDuty(duty.id).then(() => toast.success(`Επαναφέρθηκε: ${duty.name} (ανενεργή)`))}>
              <RotateCcw className="h-4 w-4" aria-hidden /> Επαναφορά
            </Button>
          ) : (
            <>
              {duty.isTemplate && (
                <Button size="sm" onClick={onUseTemplate}>
                  <FilePlus2 className="h-4 w-4" aria-hidden /> Δημιουργία υπηρεσίας
                </Button>
              )}
              <Button size="sm" variant="ghost" onClick={onEdit}><Pencil className="h-4 w-4" aria-hidden /> Επεξεργασία</Button>
              {!duty.isTemplate && (
                <>
                  <Button size="sm" variant="ghost" onClick={onDuplicate} title="Δημιουργία παραλλαγής με δικές της ρυθμίσεις"><Copy className="h-4 w-4" aria-hidden /> Παραλλαγή</Button>
                  <Button size="sm" variant="ghost" onClick={onTemplate}><BookmarkPlus className="h-4 w-4" aria-hidden /> Πρότυπο</Button>
                </>
              )}
              <Button size="sm" variant="ghost" onClick={onDelete} aria-label={`Διαγραφή ${duty.name}`}><Trash2 className="h-4 w-4 text-red-600" aria-hidden /></Button>
            </>
          )}
        </footer>
      </div>
    </article>
  );
}

export function DutiesPage() {
  const duties = useAllDuties();
  const [params, setParams] = useSearchParams();
  const [tab, setTab] = useState<Tab>('default');
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('');
  const [nightOnly, setNightOnly] = useState(false);
  const [sortKey, setSortKey] = useState<SortKey>('name');

  const [editing, setEditing] = useState<Duty | null>(null);
  const [newTemplate, setNewTemplate] = useState(false);
  const [toDelete, setToDelete] = useState<Duty | null>(null);
  const [templateOf, setTemplateOf] = useState<Duty | null>(null);
  const [useTemplate, setUseTemplate] = useState<Duty | 'pick' | null>(null);

  const creating = params.get('new') === '1';
  const closeForm = () => {
    setEditing(null);
    setNewTemplate(false);
    if (creating) setParams({}, { replace: true });
  };

  const all = useMemo(() => duties ?? [], [duties]);
  const counts = useMemo(() => Object.fromEntries((Object.keys(TAB_FILTERS) as Tab[]).map((t) => [t, all.filter(TAB_FILTERS[t]).length])) as Record<Tab, number>, [all]);
  const templates = useMemo(() => all.filter(TAB_FILTERS.templates), [all]);
  const categories = useMemo(() => [...new Set(all.filter((d) => !d.deletedAt).map((d) => d.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'el')), [all]);

  const rows = useMemo(() => {
    const needle = q.trim().toLocaleLowerCase('el');
    return all
      .filter(TAB_FILTERS[tab])
      .filter((d) => !category || d.category === category)
      .filter((d) => !nightOnly || d.isNight)
      .filter((d) => !needle || `${d.name} ${d.category} ${d.description}`.toLocaleLowerCase('el').includes(needle))
      .sort((a, b) => {
        if (sortKey === 'name') return a.name.localeCompare(b.name, 'el');
        if (sortKey === 'startTime') return a.startTime.localeCompare(b.startTime) || a.name.localeCompare(b.name, 'el');
        return b[sortKey] - a[sortKey] || a.name.localeCompare(b.name, 'el');
      });
  }, [all, tab, q, category, nightOnly, sortKey]);

  const restoreDefaults = async () => {
    const n = await restoreDefaultLibrary();
    toast.info(n ? `Προστέθηκαν ξανά ${n} προεπιλεγμένες υπηρεσίες (ανενεργές).` : 'Όλες οι προεπιλεγμένες υπηρεσίες υπάρχουν ήδη.');
  };

  const emptyText: Record<Tab, string> = {
    default: 'Δεν υπάρχουν προεπιλεγμένες υπηρεσίες. Μπορείτε να τις επαναφέρετε.',
    custom: 'Δεν έχετε δημιουργήσει δικές σας υπηρεσίες. Πατήστε «+ ΝΕΑ ΥΠΗΡΕΣΙΑ».',
    active: 'Καμία ενεργή υπηρεσία. Ενεργοποιήστε προεπιλεγμένες από την καρτέλα «Προεπιλεγμένες» ή δημιουργήστε νέες.',
    templates: 'Δεν υπάρχουν πρότυπα. Αποθηκεύστε μια υπηρεσία ως πρότυπο για να τη χρησιμοποιείτε ξανά.',
    deleted: 'Δεν υπάρχουν διαγραμμένες υπηρεσίες.',
  };

  return (
    <>
      <PageHeader
        title={el.nav.duties}
        subtitle={duties ? `${counts.active} ενεργές από ${all.filter((d) => !d.deletedAt && !d.isTemplate).length}` : el.common.loading}
        actions={
          <>
            <Link to="/import?kind=duties" className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800">
              <FileUp className="h-4 w-4" aria-hidden /> Εισαγωγή από Excel
            </Link>
            {templates.length > 0 && (
              <Button variant="secondary" onClick={() => setUseTemplate('pick')}>
                <LayoutTemplate className="h-4 w-4" aria-hidden /> Από πρότυπο
              </Button>
            )}
            <Button onClick={() => setParams({ new: '1' })} className="font-semibold tracking-wide">
              <Plus className="h-4 w-4" aria-hidden /> ΝΕΑ ΥΠΗΡΕΣΙΑ
            </Button>
          </>
        }
      />

      <Tabs<Tab>
        label="Βιβλιοθήκη υπηρεσιών"
        value={tab}
        onChange={setTab}
        tabs={[
          { value: 'default', label: 'Προεπιλεγμένες', count: counts.default },
          { value: 'custom', label: 'Οι υπηρεσίες μου', count: counts.custom },
          { value: 'active', label: 'Ενεργές', count: counts.active },
          { value: 'templates', label: 'Πρότυπα', count: counts.templates },
          { value: 'deleted', label: 'Διαγραμμένες', count: counts.deleted },
        ]}
      />

      <div className="my-4 flex flex-wrap items-center gap-3">
        <label className="relative min-w-56 flex-1">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" aria-hidden />
          <input type="search" className="input pl-9" placeholder="Αναζήτηση υπηρεσίας…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Αναζήτηση υπηρεσιών" />
        </label>
        <select className="input w-auto" value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Φίλτρο κατηγορίας">
          <option value="">Όλες οι κατηγορίες</option>
          {categories.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <select className="input w-auto" value={sortKey} onChange={(e) => setSortKey(e.target.value as SortKey)} aria-label="Ταξινόμηση">
          <option value="name">Ταξινόμηση: Όνομα</option>
          <option value="startTime">Ταξινόμηση: Ώρα έναρξης</option>
          <option value="difficulty">Ταξινόμηση: Δυσκολία</option>
          <option value="importance">Ταξινόμηση: Σημασία</option>
          <option value="requiredPersonnel">Ταξινόμηση: Προσωπικό</option>
        </select>
        <Toggle label="Μόνο νυχτερινές" checked={nightOnly} onChange={setNightOnly} />
        {tab === 'default' && (
          <Button variant="secondary" size="sm" onClick={restoreDefaults}>
            <ListRestart className="h-4 w-4" aria-hidden /> Επαναφορά προεπιλογών
          </Button>
        )}
        {tab === 'templates' && (
          <Button variant="secondary" size="sm" onClick={() => setNewTemplate(true)}>
            <Plus className="h-4 w-4" aria-hidden /> Νέο πρότυπο
          </Button>
        )}
      </div>

      {duties && rows.length === 0 ? (
        <EmptyState icon={LayoutTemplate} title="Καμία υπηρεσία εδώ">{q || category || nightOnly ? 'Κανένα αποτέλεσμα με αυτά τα φίλτρα.' : emptyText[tab]}</EmptyState>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {rows.map((d) => (
            <DutyCard
              key={d.id}
              duty={d}
              onEdit={() => setEditing(d)}
              onDuplicate={() => duplicateDuty(d.id).then((copy) => { toast.success(`Δημιουργήθηκε παραλλαγή: ${copy.name}`); setEditing(copy); })}
              onTemplate={() => setTemplateOf(d)}
              onDelete={() => setToDelete(d)}
              onUseTemplate={() => setUseTemplate(d)}
            />
          ))}
        </div>
      )}

      {(creating || editing || newTemplate) && <DutyForm duty={editing} initial={newTemplate ? { isTemplate: true, isActive: false } : undefined} onClose={closeForm} />}

      {templateOf && (
        <NameModal
          title="Αποθήκευση ως πρότυπο"
          label="Όνομα προτύπου"
          initial={`Πρότυπο: ${templateOf.name}`}
          onClose={() => setTemplateOf(null)}
          onSubmit={async (name) => {
            await saveAsTemplate(templateOf.id, name);
            toast.success(`Αποθηκεύτηκε το πρότυπο «${name}».`);
          }}
        />
      )}

      {useTemplate && (
        <NameModal
          title="Νέα υπηρεσία από πρότυπο"
          label="Όνομα νέας υπηρεσίας"
          initial={useTemplate === 'pick' ? (templates[0]?.name.replace(/^Πρότυπο:\s*/, '') ?? '') : useTemplate.name.replace(/^Πρότυπο:\s*/, '')}
          templates={useTemplate === 'pick' ? templates : undefined}
          onClose={() => setUseTemplate(null)}
          onSubmit={async (name, templateId) => {
            const id = useTemplate === 'pick' ? templateId : useTemplate.id;
            if (!id) return;
            const created = await createFromTemplate(id, name);
            toast.success(`Δημιουργήθηκε: ${created.name}`);
            setTab('custom');
          }}
        />
      )}

      <ConfirmDialog
        open={!!toDelete}
        title={toDelete?.isTemplate ? 'Διαγραφή προτύπου' : 'Διαγραφή υπηρεσίας'}
        confirmLabel={el.common.delete}
        danger
        onCancel={() => setToDelete(null)}
        onConfirm={async () => {
          if (!toDelete) return;
          await deleteDuty(toDelete.id);
          toast.success(`Διαγράφηκε: ${toDelete.name}`);
          setToDelete(null);
        }}
      >
        <p>
          Η <strong>{toDelete?.name}</strong> θα απενεργοποιηθεί και θα μετακινηθεί στις «Διαγραμμένες».
        </p>
        <p>Οι προηγούμενες αναθέσεις και το ιστορικό της διατηρούνται κανονικά. Μπορείτε να την επαναφέρετε οποτεδήποτε.</p>
      </ConfirmDialog>
    </>
  );
}
