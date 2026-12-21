import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { FileUp, Pencil, Plus, RotateCcw, Search, Trash2, UserCheck, UserX, Users } from 'lucide-react';
import { deleteSoldier, rankOrder, restoreSoldier, setSoldierStatus } from '../../db/repositories/soldiers';
import { useAllSoldiers, useTodayAvailability } from '../../hooks/useData';
import { el } from '../../i18n/el';
import { toast } from '../../state/toast';
import { Badge } from '../../ui/components/Badge';
import { Button } from '../../ui/components/Button';
import { ConfirmDialog } from '../../ui/components/ConfirmDialog';
import { EmptyState } from '../../ui/components/EmptyState';
import { PageHeader } from '../../ui/components/PageHeader';
import { nextSort, type SortDir } from '../../lib/sort';
import { SortHeader } from '../../ui/components/SortHeader';
import type { Soldier } from '../../validation/schemas';
import { SoldierForm } from './SoldierForm';

type StatusFilter = 'all' | 'active' | 'inactive' | 'deleted';
type AvailFilter = 'all' | 'available' | 'unavailable';
type SortKey = 'fullName' | 'rank' | 'department' | 'status' | 'createdAt';

export function SoldiersPage() {
  const soldiers = useAllSoldiers();
  const todayAvail = useTodayAvailability();
  const [params, setParams] = useSearchParams();

  const [q, setQ] = useState('');
  const [status, setStatus] = useState<StatusFilter>('all');
  const [dept, setDept] = useState('');
  const [avail, setAvail] = useState<AvailFilter>('all');
  const [sort, setSort] = useState<{ key: SortKey; dir: SortDir }>({ key: 'fullName', dir: 'asc' });
  const [editing, setEditing] = useState<Soldier | null>(null);
  const [toDelete, setToDelete] = useState<Soldier | null>(null);

  const creating = params.get('new') === '1';
  const closeForm = () => {
    setEditing(null);
    if (creating) setParams({}, { replace: true });
  };

  const departments = useMemo(() => [...new Set((soldiers ?? []).filter((s) => !s.deletedAt).map((s) => s.department).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'el')), [soldiers]);

  const rows = useMemo(() => {
    if (!soldiers) return [];
    const needle = q.trim().toLocaleLowerCase('el');
    const list = soldiers.filter((s) => {
      if (status === 'deleted' ? !s.deletedAt : s.deletedAt) return false;
      if ((status === 'active' || status === 'inactive') && s.status !== status) return false;
      if (dept && s.department !== dept) return false;
      if (avail !== 'all') {
        const a = todayAvail?.get(s.id);
        const unavailable = !!a && a.type !== 'restricted';
        if (avail === 'available' ? unavailable : !unavailable) return false;
      }
      if (needle) {
        const hay = `${s.fullName} ${s.militaryId} ${s.rank} ${s.specialty} ${s.department}`.toLocaleLowerCase('el');
        if (!hay.includes(needle)) return false;
      }
      return true;
    });
    const mul = sort.dir === 'asc' ? 1 : -1;
    return list.sort((a, b) => {
      const c =
        sort.key === 'rank'
          ? rankOrder(a.rank) - rankOrder(b.rank) || a.rank.localeCompare(b.rank, 'el')
          : String(a[sort.key]).localeCompare(String(b[sort.key]), 'el');
      return c * mul || a.fullName.localeCompare(b.fullName, 'el');
    });
  }, [soldiers, todayAvail, q, status, dept, avail, sort]);

  const live = soldiers?.filter((s) => !s.deletedAt) ?? [];
  const onSort = (k: SortKey) => setSort((s) => nextSort(s, k));

  const availBadge = (s: Soldier) => {
    const a = todayAvail?.get(s.id);
    if (!a) return <Badge tone="green">{el.availability.available}</Badge>;
    return <Badge tone={a.type === 'restricted' ? 'amber' : 'red'}>{el.availability[a.type]}</Badge>;
  };

  return (
    <>
      <PageHeader
        title={el.nav.soldiers}
        subtitle={soldiers ? `${live.length} καταχωρημένοι · ${live.filter((s) => s.status === 'active').length} ενεργοί` : el.common.loading}
        actions={
          <>
            <Link to="/import?kind=soldiers" className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800">
              <FileUp className="h-4 w-4" aria-hidden /> Εισαγωγή από Excel
            </Link>
            <Button onClick={() => setParams({ new: '1' })}>
              <Plus className="h-4 w-4" aria-hidden />
              Νέος στρατιώτης
            </Button>
          </>
        }
      />

      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="relative sm:col-span-2 lg:col-span-1">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" aria-hidden />
          <input type="search" className="input pl-9" placeholder="Αναζήτηση ονόματος, βαθμού, τμήματος…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Αναζήτηση στρατιωτών" />
        </label>
        <select className="input" value={status} onChange={(e) => setStatus(e.target.value as StatusFilter)} aria-label="Φίλτρο κατάστασης">
          <option value="all">Όλοι (χωρίς διαγραμμένους)</option>
          <option value="active">Ενεργοί</option>
          <option value="inactive">Ανενεργοί</option>
          <option value="deleted">Διαγραμμένοι</option>
        </select>
        <select className="input" value={dept} onChange={(e) => setDept(e.target.value)} aria-label="Φίλτρο τμήματος">
          <option value="">Όλα τα τμήματα</option>
          {departments.map((d) => <option key={d} value={d}>{d}</option>)}
        </select>
        <select className="input" value={avail} onChange={(e) => setAvail(e.target.value as AvailFilter)} aria-label="Φίλτρο διαθεσιμότητας">
          <option value="all">Κάθε διαθεσιμότητα</option>
          <option value="available">Διαθέσιμοι σήμερα</option>
          <option value="unavailable">Μη διαθέσιμοι σήμερα</option>
        </select>
      </div>

      {soldiers && live.length === 0 && status !== 'deleted' ? (
        <EmptyState icon={Users} title="Δεν υπάρχουν στρατιώτες" action={<Button onClick={() => setParams({ new: '1' })}><Plus className="h-4 w-4" />Προσθήκη πρώτου στρατιώτη</Button>}>
          Προσθέστε το προσωπικό σας για να ξεκινήσει ο προγραμματισμός υπηρεσιών.
        </EmptyState>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="bg-slate-50 text-left text-xs text-slate-500 dark:bg-slate-800/50 dark:text-slate-400">
              <tr>
                <SortHeader label="Ονοματεπώνυμο" column="fullName" sortKey={sort.key} dir={sort.dir} onSort={onSort} className="px-4 py-2" />
                <SortHeader label="Βαθμός" column="rank" sortKey={sort.key} dir={sort.dir} onSort={onSort} className="px-4 py-2" />
                <th scope="col" className="px-4 py-2 font-semibold">Ειδικότητα</th>
                <SortHeader label="Τμήμα" column="department" sortKey={sort.key} dir={sort.dir} onSort={onSort} className="px-4 py-2" />
                <SortHeader label="Κατάσταση" column="status" sortKey={sort.key} dir={sort.dir} onSort={onSort} className="px-4 py-2" />
                <th scope="col" className="px-4 py-2 font-semibold">Σήμερα</th>
                <th scope="col" className="px-4 py-2 text-right font-semibold">Ενέργειες</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {rows.map((s) => (
                <tr key={s.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="px-4 py-2 font-medium">
                    <Link to={`/soldiers/${s.id}`} className="text-brand-700 hover:underline dark:text-brand-300">{s.fullName}</Link>
                  </td>
                  <td className="px-4 py-2">{s.rank}</td>
                  <td className="px-4 py-2">{s.specialty}</td>
                  <td className="px-4 py-2">{s.department}</td>
                  <td className="px-4 py-2">
                    {s.deletedAt ? <Badge tone="red">{el.status.deleted}</Badge> : <Badge tone={s.status === 'active' ? 'green' : 'neutral'}>{el.status[s.status]}</Badge>}
                  </td>
                  <td className="px-4 py-2">{!s.deletedAt && availBadge(s)}</td>
                  <td className="px-4 py-2">
                    <div className="flex justify-end gap-1">
                      {s.deletedAt ? (
                        <Button size="sm" variant="ghost" onClick={() => restoreSoldier(s.id).then(() => toast.success(`Επαναφέρθηκε: ${s.fullName}`))}>
                          <RotateCcw className="h-4 w-4" aria-hidden />
                          Επαναφορά
                        </Button>
                      ) : (
                        <>
                          <Button size="sm" variant="ghost" onClick={() => setEditing(s)} aria-label={`Επεξεργασία ${s.fullName}`} title="Επεξεργασία">
                            <Pencil className="h-4 w-4" />
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => setSoldierStatus(s.id, s.status === 'active' ? 'inactive' : 'active')}
                            aria-label={`${s.status === 'active' ? 'Απενεργοποίηση' : 'Ενεργοποίηση'} ${s.fullName}`}
                            title={s.status === 'active' ? 'Απενεργοποίηση' : 'Ενεργοποίηση'}
                          >
                            {s.status === 'active' ? <UserX className="h-4 w-4" /> : <UserCheck className="h-4 w-4" />}
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => setToDelete(s)} aria-label={`Διαγραφή ${s.fullName}`} title="Διαγραφή">
                            <Trash2 className="h-4 w-4 text-red-600" />
                          </Button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {soldiers && rows.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-slate-500">Κανένα αποτέλεσμα με αυτά τα φίλτρα.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {(creating || editing) && <SoldierForm soldier={editing} onClose={closeForm} />}

      <ConfirmDialog
        open={!!toDelete}
        title="Διαγραφή στρατιώτη"
        confirmLabel={el.common.delete}
        danger
        onCancel={() => setToDelete(null)}
        onConfirm={async () => {
          if (!toDelete) return;
          await deleteSoldier(toDelete.id);
          toast.success(`Διαγράφηκε: ${toDelete.fullName}`);
          setToDelete(null);
        }}
      >
        <p>
          Ο/Η <strong>{toDelete?.fullName}</strong> θα αφαιρεθεί από τις λίστες και τον προγραμματισμό.
        </p>
        <p>Το ιστορικό υπηρεσιών του διατηρείται, και μπορείτε να τον επαναφέρετε από το φίλτρο «Διαγραμμένοι».</p>
      </ConfirmDialog>
    </>
  );
}
