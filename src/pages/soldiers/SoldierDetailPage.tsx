import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Lock, Pencil, RotateCcw, Trash2, UserCheck, UserX } from 'lucide-react';
import { db } from '../../db/schema';
import { WEEKDAY_SHORT, WEEK_ORDER } from '../../db/repositories/duties';
import { deleteSoldier, restoreSoldier, setSoldierStatus } from '../../db/repositories/soldiers';
import { useAllDuties, useQualifications, useTodayAvailability } from '../../hooks/useData';
import { el } from '../../i18n/el';
import { formatDateEl } from '../../lib/dates';
import { computeSoldierStats } from '../../services/soldierStats';
import { toast } from '../../state/toast';
import { Badge } from '../../ui/components/Badge';
import { Button } from '../../ui/components/Button';
import { Card } from '../../ui/components/Card';
import { ConfirmDialog } from '../../ui/components/ConfirmDialog';
import { PageHeader } from '../../ui/components/PageHeader';
import { SoldierForm } from './SoldierForm';

const SOURCE_LABEL = { auto: 'Αυτόματη', manual: 'Χειροκίνητη', import: 'Εισαγωγή', replacement: 'Αντικατάσταση' } as const;

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-3 gap-2 py-1.5 text-sm">
      <dt className="text-slate-500 dark:text-slate-400">{label}</dt>
      <dd className="col-span-2">{children || '—'}</dd>
    </div>
  );
}

export function SoldierDetailPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  // null = not found; undefined = still loading
  const soldier = useLiveQuery(async () => (await db.soldiers.get(id)) ?? null, [id]);
  const assignments = useLiveQuery(() => db.assignments.where('soldierId').equals(id).reverse().sortBy('start'), [id]);
  const duties = useAllDuties();
  const qualifications = useQualifications();
  const todayAvail = useTodayAvailability();
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const dutyMap = useMemo(() => new Map((duties ?? []).map((d) => [d.id, d])), [duties]);
  const stats = useMemo(() => computeSoldierStats(assignments ?? [], dutyMap), [assignments, dutyMap]);

  if (soldier === undefined) return <p className="text-sm text-slate-500">{el.common.loading}</p>;
  if (soldier === null) {
    return (
      <>
        <PageHeader title="Ο στρατιώτης δεν βρέθηκε" />
        <Link to="/soldiers" className="text-brand-700 underline">Πίσω στους στρατιώτες</Link>
      </>
    );
  }

  const dutyNames = (ids: string[]) => ids.map((i) => dutyMap.get(i)?.name).filter(Boolean).join(', ');
  const qualNames = soldier.qualificationIds.map((i) => qualifications?.find((q) => q.id === i)?.name).filter(Boolean).join(', ');
  const r = soldier.restrictions;
  const restrictionText = [
    r.noNight && 'Όχι νυχτερινές',
    r.noWeekend && 'Όχι Σαββατοκύριακα',
    r.maxPerWeek && `Έως ${r.maxPerWeek} υπηρεσίες / 7 ημέρες`,
    r.blockedWeekdays.length && `Όχι: ${WEEK_ORDER.filter((d) => r.blockedWeekdays.includes(d)).map((d) => WEEKDAY_SHORT[d]).join(', ')}`,
  ].filter(Boolean);
  const avail = todayAvail?.get(soldier.id);

  return (
    <>
      <Link to="/soldiers" className="mb-2 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800 dark:hover:text-slate-200">
        <ArrowLeft className="h-4 w-4" aria-hidden /> {el.nav.soldiers}
      </Link>
      <PageHeader
        title={soldier.fullName}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            {soldier.rank && <span>{soldier.rank}</span>}
            {soldier.deletedAt ? <Badge tone="red">{el.status.deleted}</Badge> : <Badge tone={soldier.status === 'active' ? 'green' : 'neutral'}>{el.status[soldier.status]}</Badge>}
            {!soldier.deletedAt && (avail ? <Badge tone={avail.type === 'restricted' ? 'amber' : 'red'}>{el.availability[avail.type]}</Badge> : <Badge tone="green">{el.availability.available}</Badge>)}
          </span>
        }
        actions={
          soldier.deletedAt ? (
            <Button variant="secondary" onClick={() => restoreSoldier(soldier.id).then(() => toast.success('Επαναφέρθηκε.'))}>
              <RotateCcw className="h-4 w-4" /> Επαναφορά
            </Button>
          ) : (
            <>
              <Button variant="secondary" onClick={() => setEditing(true)}>
                <Pencil className="h-4 w-4" /> Επεξεργασία
              </Button>
              <Button variant="secondary" onClick={() => setSoldierStatus(soldier.id, soldier.status === 'active' ? 'inactive' : 'active')}>
                {soldier.status === 'active' ? <UserX className="h-4 w-4" /> : <UserCheck className="h-4 w-4" />}
                {soldier.status === 'active' ? 'Απενεργοποίηση' : 'Ενεργοποίηση'}
              </Button>
              <Button variant="danger" onClick={() => setConfirmDelete(true)}>
                <Trash2 className="h-4 w-4" /> Διαγραφή
              </Button>
            </>
          )
        }
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card title="Στοιχεία">
          <dl className="divide-y divide-slate-100 dark:divide-slate-800">
            <Row label="Αρ. μητρώου">{soldier.militaryId}</Row>
            <Row label="Ειδικότητα">{soldier.specialty}</Row>
            <Row label="Τμήμα">{soldier.department}</Row>
            <Row label="Καταχώριση">{formatDateEl(soldier.createdAt.slice(0, 10), 'dd/MM/yyyy')}</Row>
            <Row label="Σημειώσεις">{soldier.notes}</Row>
          </dl>
        </Card>

        <Card title="Κανόνες προγραμματισμού">
          <dl className="divide-y divide-slate-100 dark:divide-slate-800">
            <Row label="Επιτρεπτές">{soldier.eligibleDutyIds.length ? dutyNames(soldier.eligibleDutyIds) : 'Όλες οι υπηρεσίες'}</Row>
            <Row label="Αποκλεισμένες">{dutyNames(soldier.excludedDutyIds)}</Row>
            <Row label="Προσόντα">{qualNames}</Row>
            <Row label="Περιορισμοί">{restrictionText.length ? restrictionText.join(' · ') : 'Κανένας'}</Row>
          </dl>
        </Card>

        <Card title="Στατιστικά">
          <div className="grid grid-cols-3 gap-3 text-center">
            {[
              ['Σύνολο', stats.total],
              ['Δύσκολες', stats.difficult],
              ['Εύκολες', stats.easy],
              ['Νυχτερινές', stats.night],
              ['Σαββατοκύριακα', stats.weekend],
              ['Κατηγορίες', stats.byCategory.length],
            ].map(([label, value]) => (
              <div key={label} className="rounded-lg bg-slate-50 p-2 dark:bg-slate-800/50">
                <div className="text-xl font-semibold tabular-nums">{value}</div>
                <div className="text-xs text-slate-500">{label}</div>
              </div>
            ))}
          </div>
          <p className="mt-3 text-xs text-slate-500">Τελευταία υπηρεσία: {stats.lastDate ? formatDateEl(stats.lastDate, 'dd/MM/yyyy') : '—'}</p>
          {stats.byCategory.length > 0 && (
            <ul className="mt-3 space-y-1 text-sm">
              {stats.byCategory.map((c) => (
                <li key={c.category} className="flex justify-between">
                  <span>{c.category}</span>
                  <span className="tabular-nums text-slate-500">{c.count}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card title={`Ιστορικό υπηρεσιών (${assignments?.length ?? 0})`} className="mt-6">
        {assignments && assignments.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-sm">
              <thead className="text-left text-xs text-slate-500">
                <tr>
                  <th className="py-2 pr-4 font-semibold">Ημερομηνία</th>
                  <th className="py-2 pr-4 font-semibold">Υπηρεσία</th>
                  <th className="py-2 pr-4 font-semibold">Ώρες</th>
                  <th className="py-2 pr-4 font-semibold">Προέλευση</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {assignments.map((a) => {
                  const d = dutyMap.get(a.dutyId);
                  return (
                    <tr key={a.id}>
                      <td className="py-1.5 pr-4">{formatDateEl(a.date)}</td>
                      <td className="py-1.5 pr-4">
                        <span className="inline-flex items-center gap-2">
                          <span className="h-2.5 w-2.5 rounded-full" style={{ background: d?.color ?? '#94a3b8' }} aria-hidden />
                          {d?.name ?? a.dutyNameSnapshot}
                          {d?.deletedAt && <Badge>διαγραμμένη</Badge>}
                        </span>
                      </td>
                      <td className="py-1.5 pr-4 tabular-nums">{a.start.slice(11)}–{a.end.slice(11)}</td>
                      <td className="py-1.5 pr-4">
                        <span className="inline-flex items-center gap-1">
                          {SOURCE_LABEL[a.source]}
                          {a.isLocked && <Lock className="h-3.5 w-3.5 text-slate-400" aria-label="Κλειδωμένη" />}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-sm text-slate-500">Δεν υπάρχουν υπηρεσίες ακόμα.</p>
        )}
      </Card>

      {editing && <SoldierForm soldier={soldier} onClose={() => setEditing(false)} />}
      <ConfirmDialog
        open={confirmDelete}
        title="Διαγραφή στρατιώτη"
        confirmLabel={el.common.delete}
        danger
        onCancel={() => setConfirmDelete(false)}
        onConfirm={async () => {
          await deleteSoldier(soldier.id);
          toast.success(`Διαγράφηκε: ${soldier.fullName}`);
          navigate('/soldiers');
        }}
      >
        <p>Ο στρατιώτης θα αφαιρεθεί από τις λίστες και τον προγραμματισμό. Το ιστορικό του διατηρείται.</p>
      </ConfirmDialog>
    </>
  );
}
