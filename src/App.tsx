import { useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Layout } from '@/src/components/Layout';
import { useHealthCheck } from '@/src/hooks/useHealthCheck';
import { ArchitecturePage } from '@/src/pages/ArchitecturePage';
import { EnvironmentPage } from '@/src/pages/EnvironmentPage';
import { HealthDashboardPage } from '@/src/pages/HealthDashboardPage';
import { RoutePlannerPage } from '@/src/pages/RoutePlannerPage';

function AppRoutes() {
  const [quotaExceeded, setQuotaExceeded] = useState(false);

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

  useEffect(() => {
    const handleQuota = () => setQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', handleQuota);
    return () => {
      window.removeEventListener('gmp-quota-exceeded', handleQuota);
    };
  }, []);

  return (
    <div className="min-h-screen flex flex-col">
      {quotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

      <Layout isRefreshing={isRefreshing} onRefresh={() => void refresh()}>
        <Routes>
          <Route path="/routes" element={<RoutePlannerPage />} />
          <Route path="/" element={<Navigate to="/routes" replace />} />
          <Route
            path="/health"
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
          <Route path="*" element={<Navigate to="/routes" replace />} />
        </Routes>
      </Layout>
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  );
}
