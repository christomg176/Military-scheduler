# Microsoft Store: submission texts

Everything Partner Center asks for, ready to paste. The package is built with
`npm run build:store` → `release/SmartMilitaryScheduler-Store.msix`.

- **App:** Smart Military Scheduler
- **Identity:** `CHRISTOMG.SmartMilitaryScheduler`, publisher `CN=BB7A6AFE-B5C3-4114-926D-B328D203DC97` (CHRISTOMG). These are set in `electron-builder.yml` → `appx`.
- **Every update** needs a higher `version` in `package.json` than the last submission. Store versions end in `.0` (1.0.1 → 1.0.1.0).

## Pricing and availability

- **Markets:** all markets, or only Greece and Cyprus. The app is in Greek only.
- **Visibility:** Public.
- **Pricing:** Free. No free trial, no in-app purchases.

## Properties

- **Category:** Productivity. Subcategory: none.
- **Privacy policy URL:** `https://github.com/christomg176/Military-scheduler/blob/main/PRIVACY.md`
- **Website:** `https://github.com/christomg176/Military-scheduler`
- **Support contact:** `https://github.com/christomg176/Military-scheduler/issues`
- **Product declarations:** leave everything unticked, except:
  - "This app has been tested to meet accessibility guidelines": leave unticked.
  - "Customers can install this app to alternate drives or removable storage": ticked (the default).
- **System requirements:** none (keyboard and mouse are enough). Minimum hardware: 4 GB RAM.
- **Restricted capability `runFullTrust`.** Partner Center asks why it is needed. Answer: *Desktop (Win32/Electron) application packaged as MSIX. runFullTrust is required for every desktop application. The app makes no network connections and keeps all data locally.*

## Age ratings (IARC questionnaire)

- **Category:** Productivity / Utility, not a game.
- **Answer No to everything:**
  - violence, fear, sexual content, language, drugs, gambling;
  - **users can interact or exchange content: No**;
  - **shares the user's location: No**;
  - **allows purchases: No**;
  - **collects personal information and shares it: No**.
- **Result:** PEGI 3 / ESRB Everyone, or the equivalent rating.

## Store listing: Greek (el-GR), primary language

**Product name:** Smart Military Scheduler

**Short description** (Windows 10 Store, max 1000 characters):

> Δίκαιος και γρήγορος προγραμματισμός υπηρεσιών για μονάδες: στρατιώτες, υπηρεσίες, άδειες και εξοδούχοι, με αυτόματη κατανομή που σέβεται τους κανόνες και μοιράζει το φορτίο δίκαια. Λειτουργεί εξ ολοκλήρου χωρίς σύνδεση· τα δεδομένα μένουν στον υπολογιστή σας.

**Description** (max 10 000 characters):

> Το Smart Military Scheduler (Πρόγραμμα Υπηρεσιών) φτιάχνει το πρόγραμμα υπηρεσιών σε δευτερόλεπτα και το κρατά δίκαιο για όλους.
>
> ΤΙ ΚΑΝΕΙ
> • Καταχωρείτε τους στρατιώτες και τις υπηρεσίες σας (π.χ. Πύλη, Περίπολο, Θαλαμοφύλακας) ή φτιάχνετε δικές σας, με ώρες, δυσκολία, ανάπαυση πριν και μετά, και ποιοι μπορούν να τις κάνουν.
> • Δηλώνετε άδειες, μη διαθεσιμότητες, Εξοδούχους και Αδειούχους.
> • Πατάτε «Νέο πρόγραμμα»: η εφαρμογή κατανέμει τις υπηρεσίες τηρώντας κάθε κανόνα (επικαλύψεις, ανάπαυση, άδειες, επιλεξιμότητα) και μοιράζει δίκαια το φορτίο: σύνολο, δύσκολες, νυχτερινές, Σαββατοκύριακα, εναλλαγή υπηρεσιών, με βάση και το ιστορικό των προηγούμενων εβδομάδων.
> • Βλέπετε γιατί πήρε ο καθένας ό,τι πήρε, και το σκορ δικαιοσύνης ανά στρατιώτη.
>
> ΠΛΗΡΗΣ ΕΛΕΓΧΟΣ
> • Αλλαγές με ένα κλικ, κλείδωμα αναθέσεων, αναδημιουργία μόνο μιας ημέρας ή μιας υπηρεσίας με προεπισκόπηση των αλλαγών, αναίρεση και επανάληψη.
> • Αντικαταστάσεις με προτεινόμενους υποψήφιους κατά σειρά καταλληλότητας.
>
> ΕΙΣΑΓΩΓΗ ΚΑΙ ΕΞΑΓΩΓΗ
> • Εισαγωγή στρατιωτών και υπηρεσιών από Excel με αυτόματη αντιστοίχιση στηλών.
> • Εξαγωγή σε Excel με χρώματα και φίλτρα, και σε PDF έτοιμο για τον πίνακα ανακοινώσεων.
> • Στατιστικά με γραφήματα ανά στρατιώτη και υπηρεσία.
>
> ΙΔΙΩΤΙΚΟΤΗΤΑ
> • Λειτουργεί εξ ολοκλήρου χωρίς internet. Δεν υπάρχει λογαριασμός και τίποτα δεν στέλνεται πουθενά.
> • Αντίγραφα ασφαλείας σε αρχείο, όποτε θέλετε.
>
> Σημείωση: τα δεδομένα της έκδοσης Microsoft Store διαγράφονται με την απεγκατάσταση. Κρατάτε αντίγραφο ασφαλείας από τις Ρυθμίσεις. Για μεταφορά από άλλη έκδοση: «Εξαγωγή αντιγράφου» εκεί, «Επαναφορά από αντίγραφο» εδώ.

**What's new in this version** (max 1500 characters):

> Πρώτη έκδοση στο Microsoft Store.

**Product features** (max 20 items, 200 characters each):

1. Αυτόματο πρόγραμμα υπηρεσιών που τηρεί κάθε κανόνα και μοιράζει δίκαια το φορτίο
2. Άδειες, μη διαθεσιμότητες, Εξοδούχοι και Αδειούχοι
3. Δικές σας υπηρεσίες με ώρες, δυσκολία και ανάπαυση
4. Κλείδωμα, αλλαγές, αντικαταστάσεις και αναίρεση
5. Εισαγωγή από Excel, εξαγωγή σε Excel και PDF
6. Στατιστικά και σκορ δικαιοσύνης ανά στρατιώτη
7. Λειτουργεί χωρίς internet, τα δεδομένα μένουν στον υπολογιστή σας

**Search terms** (up to 7):

1. υπηρεσίες
2. πρόγραμμα υπηρεσιών
3. στρατός
4. βάρδιες
5. εφημερίες
6. duty roster
7. scheduler

**Screenshots:** the PNG files in `release/store-screenshots/` (1920×1080, made with `npm run store:screenshots`). Upload them in this order: home page, schedule, new schedule, statistics, soldiers.

**Store logos:** in `store/logos/` (made by `npm run icons` from the same drawing as the app icon): 1:1 box art `box-art-1x1-2160.png`, 2:3 poster art `poster-art-2x3-1440x2160.png`, 1:1 app tile icon `app-tile-icon-1x1-300.png`. Upload the same files for every language.

## Store listing: English (en-US)

The package declares Greek and English, so Partner Center asks for both
listings. The app itself is in Greek; the English text says so.

**Product name:** Smart Military Scheduler

**Short description:**

> Fair, fast duty scheduling for military units: soldiers, duties, leave and off-duty days, with automatic assignment that follows every rule and shares the workload fairly. Works completely offline; your data stays on your computer. The app's interface is in Greek.

**Description:**

> Smart Military Scheduler builds a duty roster in seconds and keeps it fair for everyone. The app's interface is in Greek.
>
> WHAT IT DOES
> • Add your soldiers and duties (e.g. gate, patrol, barracks guard) or create your own, with times, difficulty, rest before and after, and who is allowed to do them.
> • Record leave, unavailability and off-duty days.
> • Press "New schedule": the app assigns the duties following every rule (overlaps, rest, leave, eligibility) and shares the workload fairly: total, difficult, night and weekend duties, and rotation, also taking the previous weeks into account.
> • See why each soldier got what they got, and a fairness score per soldier.
>
> FULL CONTROL
> • One-click changes, locked assignments, regenerating just one day or one duty with a preview of the changes, undo and redo.
> • Replacements with suggested candidates ranked by suitability.
>
> IMPORT AND EXPORT
> • Import soldiers and duties from Excel with automatic column matching.
> • Export to Excel with colors and filters, and to PDF ready for the notice board.
> • Statistics with charts per soldier and duty.
>
> PRIVACY
> • Works completely without internet. There is no account and nothing is sent anywhere.
> • Backups to a file whenever you want.
>
> Note: the Microsoft Store version's data is deleted when the app is uninstalled. Keep a backup from the Settings page.

**What's new in this version:**

> First release on the Microsoft Store.

**Product features:**

1. Automatic duty roster that follows every rule and shares the workload fairly
2. Leave, unavailability and off-duty days
3. Your own duties with times, difficulty and rest periods
4. Locks, edits, replacements and undo
5. Import from Excel, export to Excel and PDF
6. Statistics and a fairness score per soldier
7. Works without internet; your data stays on your computer

**Search terms:** duty roster, scheduler, military, shifts, rota, roster, Greek

**Screenshots:** the same five files as the Greek listing.

## Submission options

- **Notes for certification:** *The app is fully offline and needs no account or sign-in. To try it: Στρατιώτες → «Νέος στρατιώτης» (add 3–4), Πρόγραμμα → «Νέο πρόγραμμα» → choose a start date → «Επόμενο» three times → «Δημιουργία προγράμματος» → «Αποθήκευση προγράμματος».*
- **Publishing:** as soon as it passes certification, unless you want to choose the date.
