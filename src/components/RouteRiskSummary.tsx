import { Loader2, ShieldAlert } from 'lucide-react';
import { RiskLevelBadge } from '@/src/components/RiskLevelBadge';
import type { RouteRiskSummaryData } from '@/src/types/risk';

interface RouteRiskSummaryProps {
  routeIndex: number;
  summary: RouteRiskSummaryData | null;
  isLoading: boolean;
  errorMessage?: string | null;
}

export function RouteRiskSummary({
  routeIndex,
  summary,
  isLoading,
  errorMessage = null,
}: RouteRiskSummaryProps) {
  if (isLoading) {
    return (
      <div className="mt-2.5 pt-2.5 border-t border-slate-100 flex items-center gap-2 text-[11px] text-slate-500">
        <Loader2 className="h-3 w-3 animate-spin shrink-0" aria-hidden="true" />
        <span>Assessing route weather risk…</span>
      </div>
    );
  }

  if (errorMessage) {
    return (
      <div className="mt-2.5 pt-2.5 border-t border-slate-100 space-y-1">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10px] font-medium uppercase tracking-wide text-slate-500 flex items-center gap-1">
            <ShieldAlert className="h-3 w-3" aria-hidden="true" />
            <span>Risk summary</span>
          </span>
          <RiskLevelBadge level="unavailable" />
        </div>
        <p className="text-[11px] text-amber-800 leading-snug">{errorMessage}</p>
      </div>
    );
  }

  if (!summary) {
    return null;
  }

  const highest = summary.highest_risk ?? 'unavailable';
  const exposure = summary.distance_exposure_miles;
  const rows: ReadonlyArray<{ label: string; count: number; miles: number; dot: string }> = [
    { label: 'Low', count: summary.low, miles: exposure.low, dot: 'bg-green-600' },
    { label: 'Moderate', count: summary.moderate, miles: exposure.moderate, dot: 'bg-yellow-500' },
    { label: 'High', count: summary.high, miles: exposure.high, dot: 'bg-orange-500' },
    { label: 'Severe', count: summary.severe, miles: exposure.severe, dot: 'bg-red-600' },
    { label: 'No Travel', count: summary.no_travel, miles: exposure.no_travel, dot: 'bg-red-900' },
    { label: 'Unavailable', count: summary.unavailable_checkpoints, miles: exposure.unavailable, dot: 'bg-slate-400' },
  ];

  return (
    <div
      aria-label={`Route ${routeIndex + 1} risk summary`}
      className="mt-2.5 pt-2.5 border-t border-slate-100 space-y-2 text-[11px]"
    >
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-600 flex items-center gap-1">
          <ShieldAlert className="h-3 w-3" aria-hidden="true" />
          <span>Risk summary</span>
        </span>
        <RiskLevelBadge level={highest} prefix="Highest" />
      </div>

      <div className="grid grid-cols-2 gap-x-3 gap-y-1">
        {rows.map((row) => (
          <div key={row.label} className="flex items-center justify-between gap-1 text-slate-700">
            <span className="inline-flex items-center gap-1.5 min-w-0">
              <span className={`h-2 w-2 rounded-full shrink-0 ${row.dot}`} aria-hidden="true" />
              <span className="truncate">{row.label}</span>
            </span>
            <span className="font-mono tabular-nums text-slate-900 whitespace-nowrap">
              {row.count}
              <span className="text-slate-400 font-normal"> · {row.miles.toFixed(1)} mi</span>
            </span>
          </div>
        ))}
      </div>

      <p className="text-[10px] text-slate-500 leading-snug">
        {summary.assessed_checkpoints}/{summary.total_checkpoints} assessed
        {summary.partial_checkpoints > 0 ? ` (${summary.partial_checkpoints} partial)` : ''} ·
        Estimated risk-exposure distance ({summary.total_distance_miles.toFixed(1)} mi).
      </p>
    </div>
  );
}
