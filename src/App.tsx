import { lazy, type ComponentType } from 'react';
import { Route, Routes } from 'react-router-dom';
import { Dashboard } from './pages/Dashboard';
import { NotFound } from './pages/NotFound';
import { AppLayout } from './ui/layout/AppLayout';

/**
 * Every page except the dashboard is its own chunk, loaded on first visit
 * (the service worker precaches them all, so this also works offline).
 * AppLayout wraps the pages in Suspense.
 */
function page<K extends string>(load: () => Promise<Record<K, ComponentType>>, name: K) {
  return lazy(() => load().then((m) => ({ default: m[name] })));
}

const SoldiersPage = page(() => import('./pages/soldiers/SoldiersPage'), 'SoldiersPage');
const SoldierDetailPage = page(() => import('./pages/soldiers/SoldierDetailPage'), 'SoldierDetailPage');
const DutiesPage = page(() => import('./pages/duties/DutiesPage'), 'DutiesPage');
const QualificationsPage = page(() => import('./pages/QualificationsPage'), 'QualificationsPage');
const SchedulePage = page(() => import('./pages/schedule/SchedulePage'), 'SchedulePage');
const NewSchedulePage = page(() => import('./pages/schedule/NewSchedulePage'), 'NewSchedulePage');
const FairnessPage = page(() => import('./pages/fairness/FairnessPage'), 'FairnessPage');
const StatisticsPage = page(() => import('./pages/statistics/StatisticsPage'), 'StatisticsPage');
const AvailabilityPage = page(() => import('./pages/availability/AvailabilityPage'), 'AvailabilityPage');
const ExitsPage = page(() => import('./pages/exits/ExitsPage'), 'ExitsPage');
const ReplacementsPage = page(() => import('./pages/replacements/ReplacementsPage'), 'ReplacementsPage');
const HistoryPage = page(() => import('./pages/HistoryPage'), 'HistoryPage');
const ImportPage = page(() => import('./pages/import/ImportPage'), 'ImportPage');
const ExportPage = page(() => import('./pages/export/ExportPage'), 'ExportPage');
const Settings = page(() => import('./pages/Settings'), 'Settings');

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
        <Route path="statistics" element={<StatisticsPage />} />
        <Route path="availability" element={<AvailabilityPage />} />
        <Route path="exits" element={<ExitsPage />} />
        <Route path="replacements" element={<ReplacementsPage />} />
        <Route path="history" element={<HistoryPage />} />
        <Route path="import" element={<ImportPage />} />
        <Route path="export" element={<ExportPage />} />
        <Route path="settings" element={<Settings />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}
