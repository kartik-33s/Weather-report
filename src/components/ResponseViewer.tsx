import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import type { HealthCheckResult } from '@/src/types/health';
import { formatResponseTime } from '@/src/utils/formatters';

interface ResponseViewerProps {
  result: HealthCheckResult | null;
  isLoading: boolean;
  autoRefreshEnabled: boolean;
  onToggleAutoRefresh: () => void;
}

export function ResponseViewer({
  result,
  isLoading,
  autoRefreshEnabled,
  onToggleAutoRefresh,
}: ResponseViewerProps) {
  const [copied, setCopied] = useState(false);

  const formattedBody = result?.payload
    ? JSON.stringify(result.payload, null, 2)
    : result?.errorMessage
      ? JSON.stringify({ error: result.errorMessage }, null, 2)
      : '';

  const handleCopy = async () => {
    if (!formattedBody) {
      return;
    }
    try {
      await navigator.clipboard.writeText(formattedBody);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <section
      aria-labelledby="endpoint-response-heading"
      className="bg-white border border-slate-200 rounded-lg overflow-hidden"
    >
      <div className="flex flex-wrap items-center justify-between gap-4 px-6 py-4 border-b border-slate-200">
        <div className="min-w-0">
          <h2 id="endpoint-response-heading" className="text-base font-semibold text-slate-900">
            Health endpoint response
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 font-mono tabular-nums flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span>GET {result?.requestUrl ?? '/api/health/'}</span>
            <span aria-hidden="true">·</span>
            <span>HTTP {result?.httpStatus ?? '—'}</span>
            <span aria-hidden="true">·</span>
            <span>{formatResponseTime(result?.responseTimeMs ?? null)}</span>
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onToggleAutoRefresh}
            aria-pressed={autoRefreshEnabled}
            className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 ${
              autoRefreshEnabled
                ? 'bg-slate-900 text-white border-slate-900 hover:bg-slate-800'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            {autoRefreshEnabled ? 'Auto-refresh: On (30s)' : 'Auto-refresh: Off'}
          </button>

          <button
            type="button"
            onClick={handleCopy}
            disabled={!formattedBody || isLoading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Copy JSON</span>
              </>
            )}
          </button>
        </div>
      </div>

      <div className="bg-slate-950 text-slate-100 px-6 py-5 overflow-x-auto">
        {isLoading ? (
          <div className="space-y-2 py-1" aria-label="Loading response payload">
            <div className="h-4 w-48 bg-slate-800 rounded" />
            <div className="h-4 w-64 bg-slate-800 rounded" />
            <div className="h-4 w-56 bg-slate-800 rounded" />
            <div className="h-4 w-72 bg-slate-800 rounded" />
          </div>
        ) : (
          <pre className="text-xs leading-relaxed font-mono tabular-nums whitespace-pre">
            {formattedBody || '// No response recorded yet.'}
          </pre>
        )}
      </div>
    </section>
  );
}
