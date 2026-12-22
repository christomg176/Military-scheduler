import { lazy, Suspense } from 'react';
import { Route, Routes } from 'react-router-dom';
import { AvailabilityPage } from './pages/availability/AvailabilityPage';
import { Dashboard } from './pages/Dashboard';
import { ExitsPage } from './pages/exits/ExitsPage';
import { HistoryPage } from './pages/HistoryPage';
import { FairnessPage } from './pages/fairness/FairnessPage';
import { DutiesPage } from './pages/duties/DutiesPage';
import { NotFound } from './pages/NotFound';
import { QualificationsPage } from './pages/QualificationsPage';
import { ReplacementsPage } from './pages/replacements/ReplacementsPage';
import { NewSchedulePage } from './pages/schedule/NewSchedulePage';
import { SchedulePage } from './pages/schedule/SchedulePage';
import { Settings } from './pages/Settings';
import { SoldierDetailPage } from './pages/soldiers/SoldierDetailPage';
import { SoldiersPage } from './pages/soldiers/SoldiersPage';
import { AppLayout } from './ui/layout/AppLayout';
import { el } from './i18n/el';

// Import/export pages carry the spreadsheet and PDF libraries: loaded on first visit.
const ImportPage = lazy(() => import('./pages/import/ImportPage').then((m) => ({ default: m.ImportPage })));
const ExportPage = lazy(() => import('./pages/export/ExportPage').then((m) => ({ default: m.ExportPage })));
// Statistics carries Recharts.
const StatisticsPage = lazy(() => import('./pages/statistics/StatisticsPage').then((m) => ({ default: m.StatisticsPage })));
const loading = <p className="text-sm text-slate-500">{el.common.loading}</p>;

export function App() {
  return (
    <Routes>
      <Route element={<AppLayout />}>
        <Route index element={<Dashboard />} />
        <Route path="soldiers" element={<SoldiersPage />} />
        <Route path="soldiers/:id" element={<SoldierDetailPage />} />
        <Route path="duties" element={<DutiesPage />} />
        <Route path="qualifications" element={<QualificationsPage />} />
        <Route path="schedule" element={<SchedulePage />} />
        <Route path="schedule/new" element={<NewSchedulePage />} />
        <Route path="fairness" element={<FairnessPage />} />
        <Route path="availability" element={<AvailabilityPage />} />
        <Route path="exits" element={<ExitsPage />} />
        <Route path="replacements" element={<ReplacementsPage />} />
        <Route path="statistics" element={<Suspense fallback={loading}><StatisticsPage /></Suspense>} />
        <Route path="history" element={<HistoryPage />} />
        <Route path="import" element={<Suspense fallback={loading}><ImportPage /></Suspense>} />
        <Route path="export" element={<Suspense fallback={loading}><ExportPage /></Suspense>} />
        <Route path="settings" element={<Settings />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}
