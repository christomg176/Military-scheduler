import { Route, Routes } from 'react-router-dom';
import { Dashboard } from './pages/Dashboard';
import { DutiesPage } from './pages/duties/DutiesPage';
import { NotFound } from './pages/NotFound';
import { QualificationsPage } from './pages/QualificationsPage';
import { Settings } from './pages/Settings';
import { SoldierDetailPage } from './pages/soldiers/SoldierDetailPage';
import { SoldiersPage } from './pages/soldiers/SoldiersPage';
import { AppLayout } from './ui/layout/AppLayout';

export function App() {
  return (
    <Routes>
      <Route element={<AppLayout />}>
        <Route index element={<Dashboard />} />
        <Route path="soldiers" element={<SoldiersPage />} />
        <Route path="soldiers/:id" element={<SoldierDetailPage />} />
        <Route path="duties" element={<DutiesPage />} />
        <Route path="qualifications" element={<QualificationsPage />} />
        <Route path="settings" element={<Settings />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}
