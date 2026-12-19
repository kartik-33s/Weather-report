import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Layout } from '@/src/components/Layout';
import { useHealthCheck } from '@/src/hooks/useHealthCheck';
import { ArchitecturePage } from '@/src/pages/ArchitecturePage';
import { EnvironmentPage } from '@/src/pages/EnvironmentPage';
import { HealthDashboardPage } from '@/src/pages/HealthDashboardPage';

function AppRoutes() {
  const {
    result,
    backendStatus,
    databaseStatus,
    isLoading,
    isRefreshing,
    autoRefreshEnabled,
    refresh,
    toggleAutoRefresh,
  } = useHealthCheck();

  return (
    <Layout isRefreshing={isRefreshing} onRefresh={() => void refresh()}>
      <Routes>
        <Route
          path="/"
          element={
            <HealthDashboardPage
              result={result}
              backendStatus={backendStatus}
              databaseStatus={databaseStatus}
              isLoading={isLoading}
              isRefreshing={isRefreshing}
              autoRefreshEnabled={autoRefreshEnabled}
              onRefresh={() => void refresh()}
              onToggleAutoRefresh={toggleAutoRefresh}
            />
          }
        />
        <Route path="/architecture" element={<ArchitecturePage />} />
        <Route path="/environment" element={<EnvironmentPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Layout>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  );
}
