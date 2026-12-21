import { norm, type Cell } from './values';

export type ImportKind = 'soldiers' | 'duties' | 'assignments' | 'availability' | 'exits';

export interface FieldDef {
  key: string;
  label: string;
  /** Header texts that map to this field (any case/accents). */
  synonyms: string[];
  hint?: string;
  /** Counts heavily when guessing what a sheet contains. */
  key_field?: boolean;
}

export interface KindDef {
  kind: ImportKind;
  label: string;
  description: string;
  /** Sheet names that suggest this kind. */
  sheetNames: string[];
  fields: FieldDef[];
  /** Missing-mapping message, or null when the mapping is enough to import. */
  check: (mapped: Set<string>) => string | null;
}

const soldierRef: FieldDef[] = [
  { key: 'soldier', label: 'Στρατιώτης', synonyms: ['στρατιώτης', 'ονοματεπώνυμο', 'όνομα', 'soldier', 'name', 'full name', 'οπλίτης'], key_field: true },
  { key: 'militaryId', label: 'Αριθμός μητρώου', synonyms: ['αμ', 'α μ', 'αριθμός μητρώου', 'μητρώο', 'asm', 'military id', 'id'] },
];

const needSoldier = (m: Set<string>) => (m.has('soldier') || m.has('militaryId') ? null : 'Αντιστοιχίστε τη στήλη «Στρατιώτης» ή «Αριθμός μητρώου».');

export const KINDS: KindDef[] = [
  {
    kind: 'soldiers',
    label: 'Στρατιώτες',
    description: 'Προσωπικό: ονοματεπώνυμο, βαθμός, τμήμα, προσόντα, περιορισμοί.',
    sheetNames: ['στρατιώτες', 'προσωπικό', 'soldiers', 'personnel', 'δύναμη'],
    fields: [
      { key: 'fullName', label: 'Ονοματεπώνυμο', synonyms: ['ονοματεπώνυμο', 'στρατιώτης', 'full name', 'name', 'ονοματεπωνυμο στρατιωτη', 'οπλίτης'], key_field: true },
      { key: 'lastName', label: 'Επώνυμο', synonyms: ['επώνυμο', 'last name', 'surname'], hint: 'Ενώνεται με το όνομα αν δεν υπάρχει στήλη ονοματεπωνύμου.' },
      { key: 'firstName', label: 'Όνομα', synonyms: ['όνομα', 'first name'] },
      { key: 'militaryId', label: 'Αριθμός μητρώου', synonyms: ['αμ', 'α μ', 'αριθμός μητρώου', 'μητρώο', 'asm', 'military id'] },
      { key: 'rank', label: 'Βαθμός', synonyms: ['βαθμός', 'rank'] },
      { key: 'specialty', label: 'Ειδικότητα', synonyms: ['ειδικότητα', 'specialty', 'σπεσιαλιτέ'] },
      { key: 'department', label: 'Τμήμα', synonyms: ['τμήμα', 'διμοιρία', 'λόχος', 'ουλαμός', 'department', 'unit', 'platoon'] },
      { key: 'status', label: 'Κατάσταση', synonyms: ['κατάσταση', 'ενεργός', 'status', 'active'], hint: 'ενεργός / ανενεργός' },
      { key: 'qualifications', label: 'Προσόντα', synonyms: ['προσόντα', 'προσόν', 'qualifications', 'skills'], hint: 'Χωρισμένα με κόμμα. Όσα δεν υπάρχουν δημιουργούνται.' },
      { key: 'noNight', label: 'Χωρίς νυχτερινές', synonyms: ['χωρίς νυχτερινές', 'όχι νυχτερινές', 'no night', 'no nights'], hint: 'ναι / όχι' },
      { key: 'noWeekend', label: 'Χωρίς Σαββατοκύριακο', synonyms: ['χωρίς σαββατοκύριακο', 'όχι σαββατοκύριακο', 'χωρίς σκ', 'no weekend'], hint: 'ναι / όχι' },
      { key: 'maxPerWeek', label: 'Μέγιστες υπηρεσίες / εβδομάδα', synonyms: ['μέγιστες υπηρεσίες εβδομάδα', 'μέγιστο ανά εβδομάδα', 'μέγιστες ανά εβδομάδα', 'max per week'] },
      { key: 'notes', label: 'Σημειώσεις', synonyms: ['σημειώσεις', 'παρατηρήσεις', 'notes', 'comments'] },
    ],
    check: (m) => (m.has('fullName') || m.has('lastName') ? null : 'Αντιστοιχίστε τη στήλη «Ονοματεπώνυμο» (ή «Επώνυμο»).'),
  },
  {
    kind: 'duties',
    label: 'Υπηρεσίες',
    description: 'Βιβλιοθήκη υπηρεσιών: όνομα, ωράριο, άτομα, δυσκολία, ημέρες.',
    sheetNames: ['υπηρεσίες', 'duties', 'βιβλιοθήκη υπηρεσιών'],
    fields: [
      { key: 'name', label: 'Όνομα υπηρεσίας', synonyms: ['υπηρεσία', 'όνομα υπηρεσίας', 'όνομα', 'duty', 'name'], key_field: true },
      { key: 'category', label: 'Κατηγορία', synonyms: ['κατηγορία', 'category'] },
      { key: 'startTime', label: 'Ώρα έναρξης', synonyms: ['έναρξη', 'ώρα έναρξης', 'από', 'start', 'start time'], key_field: true },
      { key: 'endTime', label: 'Ώρα λήξης', synonyms: ['λήξη', 'ώρα λήξης', 'έως', 'end', 'end time'], key_field: true },
      { key: 'hours', label: 'Ωράριο (έναρξη-λήξη)', synonyms: ['ωράριο', 'ώρες', 'hours', 'shift'], hint: 'π.χ. 08:00-16:00' },
      { key: 'requiredPersonnel', label: 'Άτομα', synonyms: ['άτομα', 'απαιτούμενα άτομα', 'πλήθος', 'αριθμός ατόμων', 'personnel', 'required'] },
      { key: 'difficulty', label: 'Δυσκολία (1-5)', synonyms: ['δυσκολία', 'difficulty'] },
      { key: 'importance', label: 'Σημασία (1-5)', synonyms: ['σημασία', 'σπουδαιότητα', 'importance'] },
      { key: 'isNight', label: 'Νυχτερινή', synonyms: ['νυχτερινή', 'night'], hint: 'ναι / όχι· αν λείπει, βγαίνει από το ωράριο.' },
      { key: 'isWeekend', label: 'Μετρά ως Σαββατοκύριακο', synonyms: ['σαββατοκύριακο', 'weekend'], hint: 'ναι / όχι' },
      { key: 'restBefore', label: 'Ανάπαυση πριν (ώρες)', synonyms: ['ανάπαυση πριν', 'rest before'] },
      { key: 'restAfter', label: 'Ανάπαυση μετά (ώρες)', synonyms: ['ανάπαυση μετά', 'ανάπαυση', 'rest after', 'rest'] },
      { key: 'days', label: 'Ημέρες', synonyms: ['ημέρες', 'επανάληψη', 'days', 'recurrence'], hint: 'καθημερινά, Δευ-Παρ, Σαβ, Κυρ…' },
      { key: 'color', label: 'Χρώμα', synonyms: ['χρώμα', 'color', 'colour'], hint: 'π.χ. #2563eb' },
      { key: 'isActive', label: 'Ενεργή', synonyms: ['ενεργή', 'active'], hint: 'ναι / όχι' },
      { key: 'description', label: 'Περιγραφή', synonyms: ['περιγραφή', 'description'] },
      { key: 'notes', label: 'Σημειώσεις', synonyms: ['σημειώσεις', 'παρατηρήσεις', 'notes'] },
    ],
    check: (m) => {
      if (!m.has('name')) return 'Αντιστοιχίστε τη στήλη «Όνομα υπηρεσίας».';
      if (!m.has('hours') && !(m.has('startTime') && m.has('endTime'))) return 'Αντιστοιχίστε «Ώρα έναρξης» και «Ώρα λήξης» ή «Ωράριο».';
      return null;
    },
  },
  {
    kind: 'assignments',
    label: 'Πρόγραμμα / ιστορικό υπηρεσιών',
    description: 'Μία γραμμή ανά υπηρεσία που έγινε ή θα γίνει: ημερομηνία, υπηρεσία, στρατιώτης. Μετρά στο ιστορικό δικαιοσύνης.',
    sheetNames: ['αναθέσεις', 'ιστορικό', 'πρόγραμμα', 'assignments', 'history', 'schedule'],
    fields: [
      { key: 'date', label: 'Ημερομηνία', synonyms: ['ημερομηνία', 'date'], key_field: true },
      { key: 'duty', label: 'Υπηρεσία', synonyms: ['υπηρεσία', 'duty'], key_field: true },
      ...soldierRef,
      { key: 'locked', label: 'Κλειδωμένη', synonyms: ['κλειδωμένη', 'κλείδωμα', 'locked'], hint: 'ναι / όχι' },
      { key: 'notes', label: 'Σημειώσεις', synonyms: ['σημειώσεις', 'παρατηρήσεις', 'notes'] },
    ],
    check: (m) => {
      if (!m.has('date')) return 'Αντιστοιχίστε τη στήλη «Ημερομηνία».';
      if (!m.has('duty')) return 'Αντιστοιχίστε τη στήλη «Υπηρεσία».';
      return needSoldier(m);
    },
  },
  {
    kind: 'availability',
    label: 'Άδειες & απουσίες',
    description: 'Διαστήματα που ο στρατιώτης δεν είναι διαθέσιμος: άδεια, αναρρωτική, απουσία, περιορισμός.',
    sheetNames: ['άδειες', 'απουσίες', 'διαθεσιμότητα', 'availability', 'leave'],
    fields: [
      ...soldierRef,
      { key: 'type', label: 'Τύπος', synonyms: ['τύπος', 'είδος', 'λόγος απουσίας', 'type'], hint: 'άδεια, αναρρωτική, απουσία, μη διαθέσιμος, περιορισμός, άλλο', key_field: true },
      { key: 'startDate', label: 'Από', synonyms: ['από', 'έναρξη', 'ημερομηνία έναρξης', 'start', 'from'], key_field: true },
      { key: 'endDate', label: 'Έως', synonyms: ['έως', 'λήξη', 'ημερομηνία λήξης', 'end', 'to'], hint: 'Αν λείπει, μία ημέρα.' },
      { key: 'reason', label: 'Αιτιολογία', synonyms: ['αιτιολογία', 'αιτία', 'σημειώσεις', 'reason', 'notes'] },
    ],
    check: (m) => needSoldier(m) ?? (m.has('type') ? null : 'Αντιστοιχίστε τη στήλη «Τύπος».') ?? (m.has('startDate') ? null : 'Αντιστοιχίστε τη στήλη «Από».'),
  },
  {
    kind: 'exits',
    label: 'Εξοδούχοι / Αδειούχοι',
    description: 'Χαρακτηρισμός ανά στρατιώτη και ημέρα: Εξοδούχος (Ε) ή Αδειούχος (Α).',
    sheetNames: ['εξοδούχοι', 'αδειούχοι', 'έξοδοι', 'exits'],
    fields: [
      ...soldierRef,
      { key: 'date', label: 'Ημερομηνία', synonyms: ['ημερομηνία', 'date'], key_field: true },
      { key: 'status', label: 'Χαρακτηρισμός', synonyms: ['χαρακτηρισμός', 'κατάσταση', 'εξοδούχος αδειούχος', 'status'], hint: 'Ε / Εξοδούχος ή Α / Αδειούχος', key_field: true },
    ],
    check: (m) => needSoldier(m) ?? (m.has('date') ? null : 'Αντιστοιχίστε τη στήλη «Ημερομηνία».') ?? (m.has('status') ? null : 'Αντιστοιχίστε τη στήλη «Χαρακτηρισμός».'),
  },
];

export const kindDef = (kind: ImportKind): KindDef => KINDS.find((k) => k.kind === kind)!;

/** Column index → field key (null = ignored). */
export type Mapping = (string | null)[];

function matchScore(header: string, synonym: string): number {
  const h = norm(header);
  const s = norm(synonym);
  if (!h || !s) return 0;
  if (h === s) return 3;
  // Whole-word containment, e.g. "Ώρα έναρξης (ΩΩ:ΛΛ)" → "ώρα έναρξης".
  if (s.length >= 3 && ` ${h} `.includes(` ${s} `)) return 2;
  return 0;
}

/** Best field for each header; a field is used at most once (best score wins). */
export function autoMap(kind: ImportKind, headers: Cell[]): Mapping {
  const fields = kindDef(kind).fields;
  const candidates: { col: number; key: string; score: number }[] = [];
  headers.forEach((h, col) => {
    if (h === null) return;
    for (const f of fields) {
      const score = Math.max(0, ...f.synonyms.map((s) => matchScore(String(h), s)), matchScore(String(h), f.label));
      if (score > 0) candidates.push({ col, key: f.key, score });
    }
  });
  // Stronger matches first; on ties, the field listed first, then the leftmost column.
  const order = new Map(fields.map((f, i) => [f.key, i]));
  candidates.sort((a, b) => b.score - a.score || order.get(a.key)! - order.get(b.key)! || a.col - b.col);
  const mapping: Mapping = headers.map(() => null);
  const used = new Set<string>();
  for (const c of candidates) {
    if (mapping[c.col] !== null || used.has(c.key)) continue;
    mapping[c.col] = c.key;
    used.add(c.key);
  }
  return mapping;
}

export function mappedKeys(mapping: Mapping): Set<string> {
  return new Set(mapping.filter((k): k is string => k !== null));
}

function kindScore(def: KindDef, headers: Cell[], sheetName: string): number {
  const mapped = mappedKeys(autoMap(def.kind, headers));
  let score = 0;
  for (const f of def.fields) if (mapped.has(f.key)) score += f.key_field ? 4 : 1;
  if (def.check(mapped) === null) score += 2;
  const sn = norm(sheetName);
  if (def.sheetNames.some((n) => sn.includes(norm(n)))) score += 5;
  return score;
}

/** The likeliest header row among the first rows: the one matching most known headers. */
export function detectHeaderRow(rows: Cell[][], kind?: ImportKind): number {
  const defs = kind ? [kindDef(kind)] : KINDS;
  let best = 0;
  let bestScore = -1;
  for (let r = 0; r < Math.min(rows.length, 15); r++) {
    const filled = rows[r].filter((c) => c !== null).length;
    if (filled === 0) continue;
    const score = Math.max(...defs.map((d) => mappedKeys(autoMap(d.kind, rows[r])).size));
    if (score > bestScore) {
      best = r;
      bestScore = score;
    }
  }
  return best;
}

/** Guess of what a sheet holds, from its header row and name. */
export function detectKind(headers: Cell[], sheetName: string): ImportKind {
  let best: KindDef = KINDS[0];
  let bestScore = -1;
  for (const def of KINDS) {
    const s = kindScore(def, headers, sheetName);
    if (s > bestScore) {
      best = def;
      bestScore = s;
    }
  }
  return best.kind;
}

/** Columns of the import templates (and of the re-importable export sheets). */
export const TEMPLATE_KEYS: Record<ImportKind, string[]> = {
  soldiers: ['fullName', 'militaryId', 'rank', 'specialty', 'department', 'status', 'qualifications', 'noNight', 'noWeekend', 'maxPerWeek', 'notes'],
  duties: ['name', 'category', 'startTime', 'endTime', 'requiredPersonnel', 'difficulty', 'importance', 'isNight', 'isWeekend', 'restBefore', 'restAfter', 'days', 'color', 'isActive', 'description'],
  assignments: ['date', 'duty', 'soldier', 'militaryId', 'locked', 'notes'],
  availability: ['soldier', 'militaryId', 'type', 'startDate', 'endDate', 'reason'],
  exits: ['soldier', 'militaryId', 'date', 'status'],
};

export function templateHeaders(kind: ImportKind): string[] {
  const fields = kindDef(kind).fields;
  return TEMPLATE_KEYS[kind].map((k) => fields.find((f) => f.key === k)!.label);
}
