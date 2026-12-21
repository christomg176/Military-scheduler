import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { RotateCcw, Save } from 'lucide-react';
import { db } from '../../db/schema';
import { buildDefaultFairness, DEFAULT_APP_SETTINGS } from '../../db/seed';
import { setSetting } from '../../db/settings';
import { el } from '../../i18n/el';
import { loadFairnessSettings, loadSchedulingRules, saveFairnessSettings } from '../../services/scheduling';
import { toast } from '../../state/toast';
import { Button } from '../../ui/components/Button';
import { Card } from '../../ui/components/Card';
import { NumberField } from '../../ui/components/form';
import { PageHeader } from '../../ui/components/PageHeader';
import { WeightsEditor } from '../../ui/components/WeightsEditor';
import type { FairnessSetting } from '../../validation/schemas';

function FairnessForm({ initial, initialLookback }: { initial: FairnessSetting[]; initialLookback: number }) {
  const [rows, setRows] = useState(initial);
  const [lookback, setLookback] = useState<number | null>(initialLookback);
  const dirty = JSON.stringify(rows) !== JSON.stringify(initial) || lookback !== initialLookback;
  const lookbackError = lookback == null || lookback < 0 || lookback > 365 || !Number.isInteger(lookback) ? 'Ακέραιος από 0 έως 365.' : undefined;

  const save = async () => {
    if (lookbackError) return;
    await saveFairnessSettings(db, rows);
    await setSetting('lookbackDays', lookback);
    toast.success('Τα κριτήρια αποθηκεύτηκαν.');
  };

  return (
    <>
      <div className="mb-4 flex flex-wrap gap-2">
        <Button onClick={save} disabled={!dirty || !!lookbackError}>
          <Save className="h-4 w-4" aria-hidden /> {el.common.save}
        </Button>
        <Button
          variant="secondary"
          onClick={() => {
            setRows(buildDefaultFairness());
            setLookback(DEFAULT_APP_SETTINGS.lookbackDays);
          }}
        >
          <RotateCcw className="h-4 w-4" aria-hidden /> Προεπιλεγμένες τιμές
        </Button>
      </div>

      <div className="grid gap-6 xl:grid-cols-3">
        <Card title="Βάρη κριτηρίων" className="xl:col-span-2">
          <p className="mb-4 text-sm text-slate-500 dark:text-slate-400">
            Μεγαλύτερο βάρος σημαίνει ότι το κριτήριο μετράει περισσότερο όταν ο αλγόριθμος διαλέγει ποιος θα πάρει κάθε υπηρεσία. Τα ποσοστά δείχνουν το μερίδιο κάθε κριτηρίου στο σύνολο.
          </p>
          <WeightsEditor value={rows} onChange={setRows} />
        </Card>

        <div className="space-y-6">
          <Card title="Ιστορικό">
            <NumberField
              label="Ημέρες ιστορικού"
              value={lookback}
              onChange={setLookback}
              min={0}
              max={365}
              nullable
              error={lookbackError}
              hint="Πόσες ημέρες πριν από κάθε νέο πρόγραμμα μετράνε στο «Ιστορικό φορτίο». 0 = χωρίς ιστορικό."
            />
          </Card>
          <Card title="Τι τηρείται πάντα">
            <p className="mb-2 text-sm text-slate-500 dark:text-slate-400">Οι παρακάτω κανόνες δεν είναι βάρη: δεν παραβιάζονται ποτέ από την αυτόματη δημιουργία.</p>
            <ul className="list-disc space-y-1 pl-5 text-sm">
              <li>Κανείς σε δύο υπηρεσίες που επικαλύπτονται.</li>
              <li>Άδειες, απουσίες και αναρρωτικές.</li>
              <li>Ελάχιστες ώρες ανάπαυσης πριν/μετά από κάθε υπηρεσία.</li>
              <li>Επιλεξιμότητα, αποκλεισμοί και απαιτούμενα προσόντα.</li>
              <li>Προσωπικοί περιορισμοί (νυχτερινές, Σαββατοκύριακα, ημέρες, όριο εβδομάδας).</li>
              <li>Υποχρεωτική εναλλαγή, όπου έχει οριστεί.</li>
              <li>Οι κλειδωμένες αναθέσεις και τα οριστικοποιημένα προγράμματα δεν αλλάζουν ποτέ.</li>
            </ul>
          </Card>
        </div>
      </div>
    </>
  );
}

export function FairnessPage() {
  const data = useLiveQuery(async () => ({ rows: await loadFairnessSettings(db), rules: await loadSchedulingRules(db) }), []);
  return (
    <>
      <PageHeader title={el.nav.fairness} subtitle="Πώς μοιράζονται οι υπηρεσίες δίκαια. Οι αλλαγές ισχύουν για τα επόμενα προγράμματα." />
      {data ? <FairnessForm key={JSON.stringify(data)} initial={data.rows} initialLookback={data.rules.lookbackDays} /> : <p className="text-sm text-slate-500">{el.common.loading}</p>}
    </>
  );
}
