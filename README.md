# Πρόγραμμα Υπηρεσιών — Smart Military Scheduler

A local-first, offline app with a Greek interface for fair military duty scheduling. One codebase ships as a website/PWA, a **Windows program** (installer and portable .exe) and an **Android app** (APK and Google Play AAB). All data stays on the device (IndexedDB). There is no server, no account and no cloud, and each device keeps its own database; move data between devices with a backup file.

**Download for Windows 10 / 11:** [latest release](https://github.com/christomg176/Military-scheduler/releases/latest) → `SmartMilitaryScheduler-Setup.exe` (installer) or `SmartMilitaryScheduler-Portable.exe` (no installation). Windows may warn that the file is unsigned: **More info → Run anyway**.

**Download for Android 8+:** the same release → `SmartMilitaryScheduler.apk`. Open it on the phone and allow installing from that app (browser or Files) when Android asks.

License: [MIT](LICENSE).

## Run

```bash
npm install
npm run dev            # http://localhost:5173
npm test               # unit + integration tests (Vitest, fake-indexeddb)
npm run lint
npm run typecheck
npm run build:web      # website into dist/ (with the service worker); same as `npm run build`
npm run preview        # serve the website build, e.g. to install it as an app
npm run e2e            # build, then Playwright browser tests (first time: npx playwright install chromium)
npm run build:windows  # release/SmartMilitaryScheduler-Setup.exe + SmartMilitaryScheduler-Portable.exe
npm run build:android  # release/SmartMilitaryScheduler.apk + SmartMilitaryScheduler.aab
npm run e2e:apps       # the Windows program (installed, packaged, portable, upgrade) and the Android build
npm run test:all       # everything above that tests, in order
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
| `src/platform` | Platform adapters, kept apart from the shared code: `index.ts` (which build is running), `android/` (share sheet, back button, automatic copies), `windows/` (bridge to the program: version, data folder, update notices), `startup.ts` |
| `desktop/` | Windows program (Electron): `main.cjs`, `preload.cjs` (the only bridge), `updates.cjs` |
| `android/`, `capacitor.config.ts` | Android app (Capacitor) |
| `e2e/`, `e2e-apps/` | Browser tests; tests of the packaged apps |
| `scripts/` | Icons, Android build, update feed |
| `.github/workflows/build.yml` | CI: tests, Windows and Android builds, releases |

Everything that decides schedules, fairness, validation, import/export and storage is shared: the Windows and Android apps run exactly the same code as the website, built with `vite build --mode windows|android` (the build fixes `PLATFORM`, so each build contains only its own adapters).

## Data safety

Browser data can be lost if site data is cleared. Use **Ρυθμίσεις → Εξαγωγή αντιγράφου (JSON)** regularly. A restore validates the file before it replaces anything. The installed apps ask the system never to clear their storage to free space; the Android app also keeps automatic daily copies on the phone (see below).

Updates never delete data: the database lives outside the program (Windows `%APPDATA%\SmartMilitaryScheduler`, Android the app's private storage), and every schema change is a versioned Dexie migration that keeps existing rows (tested from v1). A backup made by a newer version is refused by an older one instead of being half-read.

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

On **Πρόγραμμα** (day and week views), click a name to open the assignment, or a red *Ακάλυπτη* / **+** to add someone. With a mouse, **drag a name** to another cell to move it, or onto another name to swap the two: a drop that breaks no rule is saved at once (and can be undone); one that breaks a rule asks for the same explicit override as the dialogs. Locked names and finalized days cannot be dragged.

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

The same app also ships as installable programs that carry all their files and work without a connection. Their data is separate from the browser version's and from each other's; move it with **Εξαγωγή αντιγράφου** on one device and **Επαναφορά από αντίγραφο** on the other. There is no automatic synchronization between devices.

### Windows 10 / 11

`npm run build:windows` (Electron, `desktop/`, `electron-builder.yml`) builds:

| File | What it is |
|---|---|
| `release/SmartMilitaryScheduler-Setup.exe` | Installer, for the current user (no administrator rights). Start-menu and desktop shortcuts, an entry in Windows **Apps** for uninstalling. |
| `release/SmartMilitaryScheduler-Portable.exe` | Runs without installing, e.g. from a USB stick. Keeps its data in `SmartMilitaryScheduler-data` **next to the .exe**; move the two together. Starts a few seconds slower (it unpacks itself first). |

- The files are not code-signed, so Windows SmartScreen may say "Windows protected your PC": choose **More info → Run anyway**. A code-signing certificate removes this (`win.certificateFile` in electron-builder).
- **Updating**: run the newer installer; it replaces the program and keeps the data. Data lives in `%APPDATA%\SmartMilitaryScheduler` (shown in **Ρυθμίσεις**) and is also kept on uninstall. For the portable copy, replace only the .exe.
- **Security**: the page runs sandboxed with context isolation and no Node.js. `desktop/preload.cjs` gives it four functions (version/data folder, update check on/off, check, open the download), and the program answers only its own page. Files are opened through the normal file picker and saved through the normal Save-as dialog: the page never gets file-system access. The program serves its files on a private `app://` address with a strict content-security policy, blocks every other request, opens no other windows, and has its Electron fuses set (no "run as Node", no `NODE_OPTIONS`, loads only its own integrity-checked `app.asar`).
- **Update notices (optional)**: set `appUpdates.feed` (https address of `latest.json`) and `appUpdates.download` (https link to the new installer) in `package.json` before building. `npm run build:windows` then writes `release/latest.json`; publish it at the `feed` address with each release. Users see a **Έλεγχος για νέα έκδοση** switch in Ρυθμίσεις, **off by default**; when on, the program fetches that one file once per start and shows «Νέα έκδοση … διαθέσιμη» with a **Λήψη** button that opens the download in the browser. It never downloads or installs anything by itself. With the two fields empty (as in the repository, and in local builds) the app never checks and shows no switch. **Release builds made on GitHub fill both in automatically** for their own repository (see [Publishing on GitHub](#publishing-on-github)): feed `https://github.com/<user>/<repo>/releases/latest/download/latest.json`, download `https://github.com/<user>/<repo>/releases/latest` (the latest release page, with both .exe files).

### Android (phones and tablets, Android 8+)

`npm run build:android` (Capacitor, `capacitor.config.ts`, `android/`) builds:

| File | What it is |
|---|---|
| `release/SmartMilitaryScheduler.apk` | Install directly: copy it to the phone and open it; Android asks once to allow installing from that app (Files, Chrome…). |
| `release/SmartMilitaryScheduler.aab` | For Google Play (Play Console → create the app → upload this file). |

- It needs Java 21 or newer (`JAVA_HOME`, or a JDK in `~/.jdks`) and the Android SDK (Android Studio). `scripts/android.mjs` finds both. On Windows it also trusts the system certificates, for antivirus HTTPS scanning such as Avast.
- **Updating**: install the newer .apk over the old one (or update from Play); the data is kept. Android accepts it only with a higher version and the same signing key. **Uninstalling deletes the app's data**, so make a backup first.
- **No permissions at all**, not even internet, and Android's cloud backup is off, so nothing leaves the phone. Files are picked with Android's own file picker (import, restore); Excel, PDF and backups open Android's share sheet (save to Files or Drive, or send).
- **Back button / gesture**: closes an open dialog or the menu first, then goes to the previous page; on the home page it sends the app to the background.
- **Automatic copies**: the app also writes a copy of all data to its private storage shortly after every change and when it is left: one per day, the last 7 days. **Ρυθμίσεις → Αυτόματα αντίγραφα στη συσκευή** lists them and restores one. They protect against Android clearing the WebView's database, not against uninstalling or losing the phone.
- Storage is the WebView's IndexedDB, the same database code as on Windows and the web (one set of migrations, one set of tests), backed by the automatic copies above.

### Versions and signing

- The version comes from `package.json`: Windows shows it in Apps, Android uses it as versionName and `major*10000 + minor*100 + patch` as versionCode (1.0.1 → 10001). Raise it for every release.
- **Android signing key**: release builds are signed with `~/.military-scheduler-signing/release.jks`; its passwords are in `keystore.properties` next to it (fields `storeFile`, `storePassword`, `keyAlias`, `keyPassword`; another location can be given with `MS_ANDROID_SIGNING`). The folder is outside the project and never committed. **Back it up.** Every update must be signed with the same key, and on Google Play it is your upload key. Without the folder the build produces `-unsigned` files, which Android refuses to install.
- To create a key on a new machine: `keytool -genkeypair -keystore release.jks -storetype PKCS12 -alias ypiresies -keyalg RSA -keysize 4096 -validity 10000`, then write `keystore.properties` as above.

### Continuous integration

`.github/workflows/build.yml` runs on GitHub: tests and browser tests on Linux; the Windows build with all program tests (packaged, portable, install → upgrade → uninstall) on a Windows machine; the Android build on Linux. Each run keeps the files as downloadable artifacts (Actions → the run → Artifacts). Pushing a tag such as `v1.0.1` publishes a GitHub release with the **Windows** files and `latest.json`. The signing key is not on GitHub, so the CI's Android files are unsigned test builds; the release APK is built and signed locally and added to the release by hand (step 5 of [Publishing on GitHub](#publishing-on-github)). To have CI sign them instead, add the repository secrets `ANDROID_KEYSTORE_BASE64` (`base64 -w0 release.jks`), `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`.

### Publishing on GitHub

1. On github.com: **New repository** (e.g. `ypiresies`), public or private, **without** a README, .gitignore or license (the project has them).
2. In the project folder:
   ```
   git remote add origin https://github.com/<user>/<repo>.git
   git push -u origin main
   ```
   The **Actions** tab then shows the first build (about 15–20 minutes). It must be green before releasing.
3. The first release, version `1.0.0` from `package.json`:
   ```
   git tag v1.0.0
   git push origin v1.0.0
   ```
   When the run finishes, **Releases** has `v1.0.0` with `SmartMilitaryScheduler-Setup.exe`, `SmartMilitaryScheduler-Portable.exe` and `latest.json`. Share the link `https://github.com/<user>/<repo>/releases/latest`.
4. Every later release: change the code, raise `"version"` in `package.json` (e.g. `1.0.1`), commit, push, then tag `v1.0.1` and push the tag. The build stops if the tag and the version differ. Users who switched on **Έλεγχος για νέα έκδοση** see the new version at their next start.
5. Android: on the tagged commit run `npm run build:android` (signed with the local key), then on GitHub open the release → **Edit** → attach `release/SmartMilitaryScheduler.apk` → **Update release**. Always sign with the same key, or phones refuse the update.

Use the files GitHub builds for the public release, not the ones from a local `npm run build:windows`: only the GitHub builds know the update address. A private repository works the same, but its releases (and update checks) are visible only to people with access.

### Stores

**Microsoft Store** (free developer account): the app is submitted as an MSIX package, which Microsoft signs. A Store `.exe` installer would need a paid code-signing certificate.

- `npm run build:store` → `release/SmartMilitaryScheduler-Store.msix`. The identity (`CHRISTOMG.SmartMilitaryScheduler`, publisher `CN=BB7A6AFE-…`) is in `electron-builder.yml` → `appx` and must match Partner Center → Product identity. Tiles and logos come from `build-resources/appx` (`npm run icons`).
- `npm run store:screenshots` → `release/store-screenshots/`: five 1920×1080 pictures of the real app with a fictitious unit.
- [store/microsoft-store.md](store/microsoft-store.md) holds every text Partner Center asks for: description, features, search terms, category, age rating, the `runFullTrust` answer and notes for certification. [PRIVACY.md](PRIVACY.md) is the privacy policy.
- In the Store version the Store installs updates, so the app's own update notices are off. Windows keeps its data inside the package (`%LOCALAPPDATA%\Packages\CHRISTOMG.SmartMilitaryScheduler_…`), shown in Ρυθμίσεις, and **removes it on uninstall**. Data moves between versions by backup and restore.
- Every Store update needs a higher `version` than the last submission.

Google Play takes the `.aab`, with a $25 developer account and, for new personal accounts, a 14-day closed test with 12 testers. The App Store needs a Mac with Xcode and a $99/year account.

## Tests and performance

- `npm test`: unit, integration and page tests, plus a scale test of the whole pipeline (150 soldiers × 20 duties × 31 days with leave, Εξοδούχοι/Αδειούχοι and a previous month of history): generation, save, an independent audit of every hard rule, statistics, export data and dashboard.
- `npm run e2e:apps`:
  - **Windows program**, from source and as the packaged program: opens offline, a route survives a reload, the page has no Node.js and only the four bridge functions, storage is persistent, a soldier is added, Excel and PDF are saved, outside requests are blocked, data is kept after a restart; update notices against a local test server (off by default and no request until switched on, then one check per start, notice, download link opened by the program only);
  - **portable .exe** copied to its own folder: starts, reports itself portable, keeps its data next to itself, closes cleanly; data survives closing and opening again;
  - **installer**: silently installs an older version (0.9.0), adds data, installs 1.0.0 over it, checks the data, the Apps entry and the shortcuts, uninstalls, and checks that the program and shortcuts are gone but the data is kept. It runs only on a computer where the app is not installed and has no data, and removes everything it created;
  - **Android build** on a phone screen: no service worker, no outside requests, Android texts, data kept, the automatic copy is listed and restores, the menu closes on Escape (what the back button sends).
  
- `npm run e2e:android`: the **real Android app** on an emulator or phone connected with adb (on GitHub: an Android 15 emulator, job `android-device`). The **release APK** installs, shows its version, starts and shows the app, asks for no internet permission, and is not a debug build (its private files cannot be read; on normal phone builds of Android its WebView cannot be inspected). The **debug APK** is driven inside its WebView: soldiers, a duty and a generated week; the export opens Android's share sheet with the Excel file; the back button closes the menu, then goes to the previous page, and on the home page sends the app to the background; reopening resumes it; leaving it writes the automatic copy (checked in the app's private storage and in Ρυθμίσεις); the import button opens Android's file picker; a backup file restores; after the app is killed all data is still there; no outside requests, no errors, no crash. Screenshots of each step are kept with the results. It skips without a device, and refuses to run on a phone that already has the app (it uninstalls it, which deletes its data). Build first with `npm run build:android:debug` and `npm run build:android`.
- `npm run e2e` (Chromium, against the production build):
  - **workflow**: create soldiers and a duty → generate a week → delete, undo, lock, drag-and-drop swap and undo → download Excel (checked with ExcelJS) and PDF (checked for the Greek font) → statistics charts;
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
9. ✅ Windows program (installer, portable, update notices, hardening) and Android app (APK, AAB, back button, automatic copies); drag-and-drop editing; CI
