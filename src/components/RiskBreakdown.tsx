import { AlertTriangle, CloudRain, Loader2, ShieldAlert, Snowflake, Truck, Wind } from 'lucide-react';
import { CheckpointRiskCard } from '@/src/components/CheckpointRiskCard';
import { RiskLevelBadge } from '@/src/components/RiskLevelBadge';
import type { CheckpointRiskResult } from '@/src/types/risk';

interface RiskBreakdownProps {
  result: CheckpointRiskResult | null;
  loadWeightLbs: number | null;
  isLoading: boolean;
  errorMessage?: string | null;
}

export function RiskBreakdown({
  result,
  loadWeightLbs,
  isLoading,
  errorMessage = null,
}: RiskBreakdownProps) {
  if (isLoading) {
    return (
      <div className="pt-3 border-t border-zinc-800/80 flex items-center gap-2 text-xs text-zinc-400">
        <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" aria-hidden="true" />
        <span>Calculating checkpoint weather risk…</span>
      </div>
    );
  }

  if (errorMessage) {
    return (
      <div className="pt-3 border-t border-zinc-800/80 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-zinc-200 flex items-center gap-1.5">
            <ShieldAlert className="h-3.5 w-3.5 text-zinc-400" aria-hidden="true" />
            <span>Weather risk assessment</span>
          </span>
          <RiskLevelBadge level="unavailable" />
        </div>
        <p className="text-xs text-amber-300">{errorMessage}</p>
      </div>
    );
  }

  if (!result) {
    return (
      <div className="pt-3 border-t border-zinc-800/80 space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-zinc-200 flex items-center gap-1.5">
            <ShieldAlert className="h-3.5 w-3.5 text-zinc-400" aria-hidden="true" />
            <span>Weather risk assessment</span>
          </span>
          <RiskLevelBadge level="unavailable" />
        </div>
        <p className="text-[11px] text-zinc-400">
          Enter a positive truck load weight to evaluate risk for this checkpoint.
        </p>
      </div>
    );
  }

  const m = result.measurements;

  return (
    <div className="pt-3 border-t border-zinc-800/80 space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <span className="text-xs font-semibold text-zinc-50 flex items-center gap-1.5">
          <ShieldAlert className="h-3.5 w-3.5 text-zinc-400" aria-hidden="true" />
          <span>Weather risk breakdown</span>
        </span>
        <span className="text-[11px] text-zinc-400 font-mono tabular-nums">
          Est. exposure: {result.estimated_risk_exposure_miles.toFixed(2)} mi
        </span>
      </div>

      <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
        <div className="p-2.5 rounded-md bg-zinc-900 border border-zinc-800 space-y-1.5">
          <dt className="text-zinc-400 flex items-center gap-1">
            <Wind className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Wind</span>
          </dt>
          <dd className="space-y-1">
            <div className="font-mono font-semibold text-zinc-50 tabular-nums">
              {m.wind_mph !== null ? `${m.wind_mph.toFixed(1)} mph` : 'Unavailable'}
            </div>
            <RiskLevelBadge level={result.wind_risk ?? 'unavailable'} />
          </dd>
        </div>

        <div className="p-2.5 rounded-md bg-zinc-900 border border-zinc-800 space-y-1.5">
          <dt className="text-zinc-400 flex items-center gap-1">
            <CloudRain className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Rain</span>
          </dt>
          <dd className="space-y-1">
            <div className="font-mono font-semibold text-zinc-50 tabular-nums">
              {m.precip_in !== null ? `${m.precip_in.toFixed(2)} in/hr` : 'Unavailable'}
            </div>
            <RiskLevelBadge level={result.rain_risk ?? 'unavailable'} />
          </dd>
        </div>

        <div className="p-2.5 rounded-md bg-zinc-900 border border-zinc-800 space-y-1.5">
          <dt className="text-zinc-400 flex items-center gap-1">
            <Snowflake className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Snow</span>
          </dt>
          <dd className="space-y-1">
            <div className="font-mono font-semibold text-zinc-50 tabular-nums">
              {m.snowfall_in_per_hour !== null
                ? `${m.snowfall_in_per_hour.toFixed(2)} in/hr`
                : 'Unavailable'}
            </div>
            <RiskLevelBadge level={result.snow_risk ?? 'unavailable'} />
          </dd>
        </div>

        <div className="p-2.5 rounded-md bg-zinc-900 border border-zinc-800 space-y-1.5">
          <dt className="text-zinc-400 flex items-center gap-1">
            <Truck className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Load impact</span>
          </dt>
          <dd className="space-y-1">
            <div className="font-mono font-semibold text-zinc-50 tabular-nums">
              {loadWeightLbs !== null ? `${loadWeightLbs.toLocaleString('en-US')} lb` : 'N/A'}
            </div>
            {result.load_adjustment ? (
              <RiskLevelBadge level={result.load_adjustment} />
            ) : (
              <span className="text-[11px] text-zinc-400 block">No escalation</span>
            )}
          </dd>
        </div>
      </dl>

      {result.missing_measurements.length > 0 && result.risk_status === 'partial' && (
        <div className="bg-amber-950/50 border border-amber-800/70 rounded-md px-3 py-2 flex items-start gap-2 text-[11px] text-amber-200">
          <AlertTriangle className="h-3.5 w-3.5 text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
          <p className="leading-snug">
            Partial assessment: missing{' '}
            <span className="font-mono">{result.missing_measurements.join(', ')}</span>. Unavailable
            measurements are not treated as Low risk.
          </p>
        </div>
      )}

      <CheckpointRiskCard result={result} />
    </div>
  );
}
