# Πρόγραμμα Υπηρεσιών — Smart Military Scheduler

A local-first, offline PWA with a Greek interface for fair military duty scheduling. All data stays in the browser (IndexedDB). There is no server, no account and no cloud.

## Run

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # unit + integration tests (Vitest, fake-indexeddb)
npm run lint
npm run typecheck
npm run build      # production build into dist/ (with the service worker)
npm run preview    # serve the production build, e.g. to install it as an app
npm run e2e        # build, then Playwright browser tests (first time: npx playwright install chromium)
npm run build:windows  # Windows installer → release/Ypiresies-Setup-<version>.exe
npm run build:android  # Android app → release/Ypiresies-<version>.apk
npm run e2e:apps       # tests of the Windows app and of the Android build
```

On Windows PowerShell, use `npm.cmd` instead of `npm` if script execution is blocked.

## Structure

| Folder | Purpose |
|---|---|
| `src/engine` | Pure TypeScript scheduling engine (no DOM, no database) |
| `src/workers` | Web Worker that runs the engine off the UI thread |
| `src/db` | Dexie schema, versioned migrations, seed data, backup/restore |
| `src/validation` | Zod schemas, the single source of truth for entity types |
| `src/services` | Queries and data services used by the UI |
| `src/state` | Zustand stores (theme, toasts, undo/redo) |
| `src/ui` | Shared components and layout |
| `src/pages` | Route pages |
| `src/i18n/el.ts` | Greek UI strings |

## Data safety

Browser data can be lost if site data is cleared. Use **Ρυθμίσεις → Εξαγωγή αντιγράφου (JSON)** regularly. A restore validates the file before it replaces anything.

## How the scheduler works

`src/engine` is deterministic: the same data and the same *παραλλαγή* (seed) always give the same schedule.

1. **Slots**: every active duty × date in the period (by recurrence), with absolute start/end times. Duties ending at or before their start time end on the next day.
2. **Hard rules** (never broken): no overlaps, leave and absences, Εξοδούχος exit days (configurable), eligibility and exclusions, required qualifications, rest hours before/after each duty (including duties just outside the period), personal restrictions (no nights, no weekends, blocked weekdays, max per week), mandatory rotation, and existing or locked assignments, which are never moved.
3. **Greedy fill**: scarce slots first, then in time order. Each position goes to the soldier with the lowest increase in fairness cost.
4. **Local search**: moves and swaps that keep every hard rule and strictly lower the cost.
5. **Fairness cost**: a weighted sum of balanced totals, difficult, easy, night and weekend duties, weekday variety, spacing, soft rotation, back-to-back demanding duties, and historical load. Counts are divided by each soldier's available days, so leave reduces the fair share proportionally.
6. **Explanations**: each unfilled slot lists why nobody could take it, and each soldier gets a 0–100 score and plain-Greek reasons.

The tests check every generated schedule with an independent validator (`src/engine/__tests__/validator.ts`), plus determinism, fairness bounds and randomized scenarios. 150 soldiers × 20 duties × 31 days runs in about 3 s.

## Editing a schedule

On **Πρόγραμμα** (day and week views), click a name to open the assignment, or a red *Ακάλυπτη* / **+** to add someone.

- **Add / change soldier**: candidates are ranked by the same fairness rules as generation. Soldiers who would break a rule are shown in red, with the reason.
- **Move / swap**: conflicts are checked live before saving.
- **Overrides**: an edit that breaks a hard rule needs an explicit confirmation. It is noted on the assignment and then stays flagged (⚠) as a live conflict. Conflicts are re-checked whenever the data changes, for example after a new leave record.
- **Locks**: lock one assignment, a selection, a day, a duty or the whole period. Locked assignments cannot be edited or deleted, and generation never touches them.
- **Αναδημιουργία**: re-creates the unlocked assignments of a selection, a day, a duty or the whole period. Fairness is judged against the whole visible week or month. A before/after diff (people, fairness score, coverage) is shown, and nothing is written until **Εφαρμογή**.
- **Undo/redo** (Ctrl+Z / Ctrl+Y) covers every edit, regeneration and wizard save in the current session. Each change is stored as before/after snapshots and refused if the data changed in the meantime.
- **Οριστικοποίηση**: locks the period's assignments and makes its days read-only. Lifting it unlocks only what the finalization itself locked.

Database schema v2 adds the `finalizedPeriods` table. Older backups still restore.

## Attendance: leave, Εξοδούχοι / Αδειούχοι, replacements

- **Άδειες & απουσίες** (list and month calendar): leave, medical leave, absences and temporary restrictions. An absence blocks every duty on those days; a temporary restriction only blocks night and difficult (4–5) duties. When you save one, the form lists the soldier's duties it now blocks.
- **Εξοδούχοι / Αδειούχοι** (day, week and history views): one mark per soldier per day. **Πρόταση…** suggests a fair selection. An Αδειούχος is on leave and never gets a duty touching that day (always-on hard rule), so soldiers with a duty are never proposed as Αδειούχοι; soldiers absent that day get no mark; the Αδειούχοι places go to whoever has been Αδειούχος least recently. Nothing is saved until **Εφαρμογή**. The rules are in Settings → Κανόνες προγραμματισμού: an Εξοδούχος gets no duty that day (hard rule, on by default); Αδειούχοι to propose per day.
- **Αντικαταστάσεις**: lists upcoming duties whose soldier can no longer do them, with candidates ranked by fairness. On approval the change is saved with its reason in the replacement history, and undo removes that record as well. In the schedule, «Αλλαγή στρατιώτη» is recorded as a replacement by default; untick the box to save it as a plain correction instead.
- **Ιστορικό**: the full activity log (filterable), every schedule generation with its fairness score, and every finalization.

## Import & export

- **Εισαγωγή από Excel** (Δεδομένα menu, or the buttons on the Στρατιώτες and Υπηρεσίες pages) reads `.xlsx`, `.xls` and `.csv` (UTF-8 or Windows-1253). It imports soldiers, duties, schedule history (one row per assignment, counted in the fairness history), leave/absences and Εξοδούχοι/Αδειούχοι. The steps are:
  1. **Αρχείο**: pick or drop the file.
  2. **Φύλλο & τύπος**: the sheet, its content type and the header row are detected; change them if needed.
  3. **Στήλες**: Greek and English headers are matched automatically (case and accents are ignored); fix any column by hand.
  4. **Έλεγχος**: every row is shown as new, update, skip or error, with the reasons and a field-by-field list of changes. Choose **Μόνο νέες**, **Ενημέρωση** (the file's values overwrite) or **Συγχώνευση** (only empty fields are filled).
  5. **Εισαγωγή**: rows with errors are left out. The import runs in one transaction and is logged. Imported duties that break a rule are counted, with a link to Αντικαταστάσεις.
- Each type has a template with two fictitious example rows (**Λήψη προτύπου**). For new data, import soldiers and duties first.
- **Εξαγωγή Excel / PDF** (also from the Πρόγραμμα page, with the current period filled in):
  - **Excel** sheets: Πρόγραμμα (days × duties in the duty colours; gaps in red; weekends shaded), Αναθέσεις (list), Ανά στρατιώτη (totals and fairness score with colour scales), Στρατιώτες and Υπηρεσίες. Every sheet has a frozen header and filters. Αναθέσεις, Στρατιώτες and Υπηρεσίες re-import as they are.
  - **PDF**: A4 portrait or landscape. Choose a grid or a per-day list, an optional subtitle, signature lines and a per-soldier summary page. Greek text uses the bundled Noto Sans; no font or other network request is made. The title, subtitle and signatures are remembered for the next export.
- The spreadsheet and PDF libraries load only when these pages are used.

## Statistics

**Στατιστικά** analyses any period (quick ranges or custom dates), filtered by department and soldier status:

- Summary: fairness index (average 0–100 score), assignments and hours, average/min/max per soldier and standard deviation, and how many soldiers are outside their fair share.
- Per-soldier chart for any measure: total (with each soldier's fair-share marker), difficult, easy, night, weekend, hours, history before the period, score, shortest rest, or any single duty category. Bars are green (within the fair share), amber (small deviation) or red (large deviation); clicking one opens the soldier.
- Category totals in the duty colours, a histogram of rest between consecutive duties (under 12 h in red), load per week or month, and categories per soldier (shows who keeps getting the same duty).
- A sortable table with every measure, imbalance highlighting, a filter for imbalanced soldiers, and the engine's plain-Greek explanation for each row.

The fair share uses the same model as the scheduler: duties are shared in proportion to available days and the duties each soldier can do, with floor/ceil of the share both counted as fair. Periods longer than 366 days show totals only.

The soldier page adds monthly duties over the last 6 months next to the unit average, this month's fairness with explanations, rest statistics and category totals. The dashboard adds this month's fairness (who is above or below their share) and the coverage of the next 7 days.

Recharts is loaded only on pages that draw charts.

## Offline app (PWA)

The production build is an installable app. On the first visit the service worker stores every part of the app, including the import, export and chart modules and the PDF fonts, so all features keep working without a connection. When Chrome or Edge offers installation, **Εγκατάσταση εφαρμογής** appears at the bottom of the menu and in **Ρυθμίσεις**; until then the Ρυθμίσεις card explains where to find it (address-bar install icon, browser menu) or why it is unavailable (dev server, Firefox/Safari, private window, already installed). On a desktop computer this installs it as its own window (Start menu / desktop shortcut); on a phone it goes on the home screen. When a new version is deployed the app asks before reloading (**Ενημέρωση**). Data in IndexedDB is not affected. A **Χωρίς σύνδεση** badge appears while offline. The app makes no background network requests; the browser checks for a new version only when the app is opened.

Every page except the dashboard is loaded on demand, and the libraries sit in separate long-lived chunks (react, data, dates), so an app update re-downloads only what changed.

## Windows and Android apps

The same app also ships as installable programs that carry all their files and never use the network. Their data is separate from the browser version's; move it with **Εξαγωγή αντιγράφου** in one and **Επαναφορά από αντίγραφο** in the other.

**Windows** (Electron, `desktop/main.cjs`, `electron-builder.yml`): `npm run build:windows` builds `release/Ypiresies-Setup-<version>.exe`.
- Run the installer. It installs for the current user, with Start-menu and desktop shortcuts. The installer is not code-signed, so Windows SmartScreen may say "Windows protected your PC": choose **More info → Run anyway**.
- To update, run the newer installer. Data (in `%APPDATA%\Πρόγραμμα Υπηρεσιών`) is kept on update and on uninstall.
- The program serves its files on a private `app://` address, blocks every other request, opens no other windows, and saves Excel/PDF/backups through the normal Save-as dialog.

**Android** (Capacitor, `capacitor.config.ts`, `android/`): `npm run build:android` builds `release/Ypiresies-<version>.apk`.
- It needs Java 21 or newer (`JAVA_HOME`, or a JDK in `~/.jdks`) and the Android SDK (Android Studio). `scripts/android.mjs` finds both. On Windows it also trusts the system certificates, for antivirus HTTPS scanning such as Avast.
- Install: copy the .apk to the phone and open it. Android asks once to allow installing from that app (Files, Chrome…).
- To update, install the newer .apk over the old one; the data is kept. **Uninstalling deletes the app's data**, so make a backup first.
- The app has no permissions at all, not even internet, and Android's cloud backup is off, so nothing leaves the phone. Excel, PDF and backups open Android's share sheet: save to Files or Drive, or send them.
- **Signing key:** release builds are signed with `~/.military-scheduler-signing/release.jks`; its passwords are in `keystore.properties` next to it. The folder is outside the project and never committed. **Back it up.** Android installs an update only if it is signed with the same key, and Google Play needs the same key later. Without the folder the build produces an unsigned APK.
- Version: from `package.json` (`0.1.0` → versionCode 100). Raise it for every release.

**Stores** (not done yet): Microsoft Store accepts the Windows installer, and its developer account is free for individuals. Google Play needs an `.aab` built with `bundleRelease`, a $25 developer account and, for new personal accounts, a 14-day closed test with 12 testers. The App Store needs a Mac with Xcode and a $99/year account.

## Tests and performance

- `npm test`: unit, integration and page tests, plus a scale test of the whole pipeline (150 soldiers × 20 duties × 31 days with leave, Εξοδούχοι/Αδειούχοι and a previous month of history): generation, save, an independent audit of every hard rule, statistics, export data and dashboard.
- `npm run e2e:apps`: the Windows app, run from source and as the packaged program (it opens offline, a route survives a reload, a soldier is added, Excel and PDF are saved, outside requests are blocked, data is kept after a restart); and the Android build on a phone screen (no service worker, no outside requests, Android texts, data kept). The Android native shell (WebView, share sheet) needs a phone or an emulator, and the emulator needs hardware virtualization.
- `npm run e2e` (Chromium, against the production build):
  - **workflow**: create soldiers and a duty → generate a week → delete, undo, lock → download Excel (checked with ExcelJS) and PDF (checked for the Greek font) → statistics charts;
  - **offline**: install, go offline, reload, open deep links and every page, create a PDF;
  - **scale**: restore 150 soldiers × 20 duties from a backup, generate a month in the browser and time the heavy pages;
  - **layout**: every page on a 1920 px monitor, a 1366 px laptop, a tablet and a phone, plus laptop and phone in dark theme: nothing scrolls sideways, all text has at least 3:1 contrast against its background, and the menu works;
  - **install**: in a real Chromium profile, Chrome reports nothing missing for installation and sends its install offer, which shows «Εγκατάσταση εφαρμογής» in the menu and in Ρυθμίσεις; the button then opens the browser dialog and handles accept/decline. (The dialog itself cannot be shown to an automated browser; install once by hand to see it.)

The tests use their own server on port 4183, so a `npm run preview` left open on 4173 does not get in the way.

Typical browser timings at full size: generating a month ≈ 2 s, month or week view ≈ 1 s, an edit with re-check ≈ 0.2 s, statistics ≈ 2.3 s, Excel or PDF export ≈ 1 s.

## Roadmap

1. ✅ Foundation: layout, Greek UI, local database, dashboard, backups
2. ✅ Personnel & duties
3. ✅ Scheduling engine, Νέο πρόγραμμα wizard, schedule views, fairness criteria & report
4. ✅ Schedule editing: manual edits, overrides, locks, partial regeneration with diff, undo/redo, finalization
5. ✅ Availability, Εξοδούχοι/Αδειούχοι, replacements, history
6. ✅ Excel/PDF import & export
7. ✅ Statistics & charts (statistics page, soldier analysis, dashboard fairness and coverage)
8. ✅ PWA/offline, desktop/tablet/phone layouts, performance at 150 × 20 × 31, browser tests, code splitting
