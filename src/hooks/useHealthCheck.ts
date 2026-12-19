import { useCallback, useEffect, useState } from 'react';
import { fetchSystemHealth } from '@/src/services/healthService';
import type { HealthCheckResult, ServiceConnectionStatus } from '@/src/types/health';

const AUTO_REFRESH_INTERVAL_MS = 30000;

interface UseHealthCheckState {
  result: HealthCheckResult | null;
  backendStatus: ServiceConnectionStatus;
  databaseStatus: ServiceConnectionStatus;
  isLoading: boolean;
  isRefreshing: boolean;
  autoRefreshEnabled: boolean;
  refresh: () => Promise<void>;
  toggleAutoRefresh: () => void;
}

export function useHealthCheck(): UseHealthCheckState {
  const [result, setResult] = useState<HealthCheckResult | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [autoRefreshEnabled, setAutoRefreshEnabled] = useState<boolean>(false);

  const runCheck = useCallback(async (isInitial: boolean) => {
    if (isInitial) {
      setIsLoading(true);
    } else {
      setIsRefreshing(true);
    }

    const nextResult = await fetchSystemHealth();
    setResult(nextResult);
    setIsLoading(false);
    setIsRefreshing(false);
  }, []);

  useEffect(() => {
    void runCheck(true);
  }, [runCheck]);

  useEffect(() => {
    if (!autoRefreshEnabled) {
      return;
    }
    const timerId = window.setInterval(() => {
      void runCheck(false);
    }, AUTO_REFRESH_INTERVAL_MS);

    return () => {
      window.clearInterval(timerId);
    };
  }, [autoRefreshEnabled, runCheck]);

  const refresh = useCallback(async () => {
    await runCheck(false);
  }, [runCheck]);

  const toggleAutoRefresh = useCallback(() => {
    setAutoRefreshEnabled((prev) => !prev);
  }, []);

  const backendStatus: ServiceConnectionStatus =
    isLoading || !result ? 'checking' : result.backendStatus;
  const databaseStatus: ServiceConnectionStatus =
    isLoading || !result ? 'checking' : result.databaseStatus;

  return {
    result,
    backendStatus,
    databaseStatus,
    isLoading,
    isRefreshing,
    autoRefreshEnabled,
    refresh,
    toggleAutoRefresh,
  };
}
