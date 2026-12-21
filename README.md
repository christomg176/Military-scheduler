# Πρόγραμμα Υπηρεσιών — Smart Military Scheduler

A local-first, offline PWA with a Greek interface for fair military duty scheduling. All data stays in the browser (IndexedDB). There is no server, no account and no cloud.

## Run

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # unit + integration tests (Vitest, fake-indexeddb)
npm run lint
npm run typecheck
npm run build      # production build into dist/
```

## Structure

| Folder | Purpose |
|---|---|
| `src/engine` | Pure TypeScript scheduling engine (no DOM, no database) |
| `src/db` | Dexie schema, versioned migrations, seed data, backup/restore |
| `src/validation` | Zod schemas, the single source of truth for entity types |
| `src/services` | Queries and data services used by the UI |
| `src/state` | Zustand stores (theme, toasts) |
| `src/ui` | Shared components and layout |
| `src/pages` | Route pages |
| `src/i18n/el.ts` | Greek UI strings |

## Data safety

Browser data can be lost if site data is cleared. Use **Ρυθμίσεις → Εξαγωγή αντιγράφου (JSON)** regularly. A restore validates the file before it replaces anything.

## Roadmap

1. ✅ Foundation: layout, Greek UI, local database, dashboard, backups
2. ✅ Personnel & duties
3. Scheduling engine
4. Schedule editing
5. Availability, Εξοδούχοι/Μαδιούχοι, replacements
6. Excel/PDF import & export
7. Analytics
8. PWA/offline finalization
