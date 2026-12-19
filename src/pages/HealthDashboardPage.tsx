import { AlertTriangle, RotateCw } from 'lucide-react';
import { ResponseViewer } from '@/src/components/ResponseViewer';
import { StatusIndicator } from '@/src/components/StatusIndicator';
import type { HealthCheckResult, ServiceConnectionStatus } from '@/src/types/health';
import { formatLocalTimestamp } from '@/src/utils/formatters';

interface HealthDashboardPageProps {
  result: HealthCheckResult | null;
  backendStatus: ServiceConnectionStatus;
  databaseStatus: ServiceConnectionStatus;
  isLoading: boolean;
  isRefreshing: boolean;
  autoRefreshEnabled: boolean;
  onRefresh: () => void;
  onToggleAutoRefresh: () => void;
}

export function HealthDashboardPage({
  result,
  backendStatus,
  databaseStatus,
  isLoading,
  isRefreshing,
  autoRefreshEnabled,
  onRefresh,
  onToggleAutoRefresh,
}: HealthDashboardPageProps) {
  const apiTimestamp = result?.payload?.timestamp ?? null;
  const hasError = !isLoading && Boolean(result?.errorMessage);
  const overallLabel = isLoading
    ? 'Checking services'
    : backendStatus === 'connected' && databaseStatus === 'connected'
      ? 'All core services operational'
      : backendStatus === 'connected'
        ? 'Database connection unavailable'
        : 'Backend API unreachable';

  const verificationRows = [
    {
      check: 'React frontend initialized',
      target: 'Vite + TypeScript + Tailwind CSS',
      status: 'Active',
      detail: 'Running and rendering health dashboard routes.',
    },
    {
      check: 'Health endpoint request',
      target: `GET ${result?.requestUrl ?? '/api/health/'}`,
      status: isLoading ? 'Checking' : result?.httpStatus !== null ? `HTTP ${result?.httpStatus}` : 'Failed',
      detail: isLoading
        ? 'Waiting for API response.'
        : result?.httpStatus !== null
          ? 'Axios received a structured JSON response.'
          : 'Network error or server did not respond.',
    },
    {
      check: 'PostgreSQL connectivity check',
      target: 'truck_routing (port 5432)',
      status:
        databaseStatus === 'checking'
          ? 'Checking'
          : databaseStatus === 'connected'
            ? 'Connected'
            : databaseStatus === 'disconnected'
              ? 'Disconnected'
              : 'Unreachable',
      detail:
        databaseStatus === 'connected'
          ? 'Database responded to live connectivity check.'
          : 'No reachable PostgreSQL 17 instance at the configured host and port.',
    },
    {
      check: 'Django migrations & local PostgreSQL',
      target: 'backend/ · 127.0.0.1:5432',
      status: 'Local setup',
      detail: 'Start your local PostgreSQL 17 service and run python manage.py migrate.',
    },
  ];

  return (
    <div className="space-y-8">
      {/* Heading */}
      <div className="space-y-1.5">
        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900">
          Weather-Aware Truck Routing
        </h1>
        <p className="text-sm text-slate-600">
          Phase 1 foundation console · {overallLabel}
        </p>
      </div>

      {/* Error Banner (honest failure state) */}
      {hasError && result && (
        <div
          role="alert"
          className="bg-red-50 border border-red-200 rounded-lg px-5 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4"
        >
          <div className="flex items-start gap-3 min-w-0">
            <AlertTriangle className="h-5 w-5 text-red-700 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-1 min-w-0">
              <p className="text-sm font-semibold text-red-900">
                {backendStatus === 'unreachable'
                  ? 'Backend API connection failed'
                  : 'Database health check returned HTTP 503'}
              </p>
              <p className="text-xs text-red-800 leading-relaxed">
                {result.errorMessage}{' '}
                {backendStatus === 'connected' && databaseStatus === 'disconnected'
                  ? 'Start your local PostgreSQL 17 server at 127.0.0.1:5432 and verify DB_* values in backend/.env for an HTTP 200 healthy response.'
                  : 'Ensure the backend server is running and VITE_API_BASE_URL points to the right host.'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onRefresh}
            disabled={isRefreshing}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-red-900 bg-white border border-red-300 rounded-md hover:bg-red-100/60 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 self-start sm:self-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700"
          >
            <RotateCw
              className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>Retry Connection</span>
          </button>
        </div>
      )}

      {/* Primary 3-column summary band (single elevation, hairline dividers, zero nested cards) */}
      <section
        aria-label="Core service connectivity status"
        className="bg-white border border-slate-200 rounded-lg grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-slate-200"
      >
        <div className="p-6 space-y-2">
          <p className="text-xs font-medium text-slate-500">Backend API</p>
          {isLoading ? (
            <div className="h-7 w-32 bg-slate-100 rounded" aria-label="Loading backend status" />
          ) : (
            <StatusIndicator status={backendStatus} />
          )}
          <p className="text-xs text-slate-500 font-mono tabular-nums">
            {result?.payload?.service ?? 'weather-truck-routing-api'}
          </p>
        </div>

        <div className="p-6 space-y-2">
          <p className="text-xs font-medium text-slate-500">Database (PostgreSQL 17)</p>
          {isLoading ? (
            <div className="h-7 w-32 bg-slate-100 rounded" aria-label="Loading database status" />
          ) : (
            <StatusIndicator status={databaseStatus} />
          )}
          <p className="text-xs text-slate-500 font-mono tabular-nums">
            truck_routing · port 5432
          </p>
        </div>

        <div className="p-6 space-y-2">
          <p className="text-xs font-medium text-slate-500">API Response Timestamp</p>
          {isLoading ? (
            <div className="h-7 w-44 bg-slate-100 rounded" aria-label="Loading timestamp" />
          ) : (
            <p className="text-lg font-semibold text-slate-900 font-mono tabular-nums">
              {formatLocalTimestamp(apiTimestamp ?? result?.checkedAt)}
            </p>
          )}
          <p className="text-xs text-slate-500 font-mono tabular-nums truncate" title={apiTimestamp ?? undefined}>
            {apiTimestamp ?? 'No API timestamp returned'}
          </p>
        </div>
      </section>

      {/* Live Response Payload */}
      <ResponseViewer
        result={result}
        isLoading={isLoading}
        autoRefreshEnabled={autoRefreshEnabled}
        onToggleAutoRefresh={onToggleAutoRefresh}
      />

      {/* Phase 1 Verification Summary Table */}
      <section aria-labelledby="verification-table-heading" className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200">
          <h2 id="verification-table-heading" className="text-base font-semibold text-slate-900">
            Foundation checks
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Live checks reflect the current runtime response without mock overrides.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                <th className="py-3 px-6">Check</th>
                <th className="py-3 px-4">Target</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-6">Detail</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {verificationRows.map((row) => (
                <tr key={row.check} className="hover:bg-slate-50/60 transition-colors">
                  <td className="py-3.5 px-6 font-medium text-slate-900 whitespace-nowrap">
                    {row.check}
                  </td>
                  <td className="py-3.5 px-4 font-mono text-xs text-slate-600 whitespace-nowrap">
                    {row.target}
                  </td>
                  <td className="py-3.5 px-4 text-xs font-medium whitespace-nowrap tabular-nums">
                    <span
                      className={
                        row.status === 'Connected' || row.status === 'Active' || row.status === 'HTTP 200'
                          ? 'text-emerald-700'
                          : row.status === 'Checking' || row.status === 'Local setup'
                            ? 'text-slate-600'
                            : 'text-red-700'
                      }
                    >
                      {row.status}
                    </span>
                  </td>
                  <td className="py-3.5 px-6 text-xs text-slate-600 min-w-[240px]">
                    {row.detail}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
