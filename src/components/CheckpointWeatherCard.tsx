import { CloudRain, Loader2, Snowflake, Wind } from 'lucide-react';
import { WeatherStatusBadge } from '@/src/components/WeatherStatusBadge';
import type { RouteWeatherSummary, WeatherAvailabilityStatus } from '@/src/types/weather';

interface CheckpointWeatherCardProps {
  routeIndex: number;
  summary: RouteWeatherSummary | null;
  isLoading: boolean;
  errorStatus?: WeatherAvailabilityStatus | null;
  errorMessage?: string | null;
}

export function CheckpointWeatherCard({
  routeIndex,
  summary,
  isLoading,
  errorStatus = null,
  errorMessage = null,
}: CheckpointWeatherCardProps) {
  if (isLoading) {
    return (
      <div className="mt-2.5 pt-2.5 border-t border-slate-100 flex items-center gap-2 text-[11px] text-slate-500">
        <Loader2 className="h-3 w-3 animate-spin shrink-0" aria-hidden="true" />
        <span>Fetching arrival-time weather summary…</span>
      </div>
    );
  }

  if (errorStatus || !summary) {
    return (
      <div className="mt-2.5 pt-2.5 border-t border-slate-100 space-y-1">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10px] font-medium uppercase tracking-wide text-slate-500">
            Weather summary
          </span>
          <WeatherStatusBadge status={errorStatus ?? 'forecast_unavailable'} />
        </div>
        {errorMessage && (
          <p className="text-[11px] text-slate-500 leading-snug">{errorMessage}</p>
        )}
      </div>
    );
  }

  return (
    <div
      aria-label={`Route ${routeIndex + 1} weather summary`}
      className="mt-2.5 pt-2.5 border-t border-slate-100 space-y-2 text-[11px]"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] font-medium uppercase tracking-wide text-slate-500">
          Weather summary · Not a risk score
        </span>
        <span className="font-mono text-slate-600 tabular-nums">
          {summary.available}/{summary.total_checkpoints} available
        </span>
      </div>

      <div className="grid grid-cols-3 gap-2">
        <div className="flex items-center gap-1 text-slate-700 min-w-0">
          <Wind className="h-3 w-3 text-slate-400 shrink-0" aria-hidden="true" />
          <span className="font-mono tabular-nums truncate">
            {summary.max_wind_mph !== null ? `${summary.max_wind_mph.toFixed(1)} mph` : 'N/A'}
          </span>
        </div>

        <div className="flex items-center gap-1 text-slate-700 min-w-0">
          <CloudRain className="h-3 w-3 text-slate-400 shrink-0" aria-hidden="true" />
          <span className="font-mono tabular-nums truncate">
            {summary.max_precip_mm !== null ? `${summary.max_precip_mm.toFixed(1)} mm` : 'N/A'}
          </span>
        </div>

        <div className="flex items-center justify-end gap-1 text-slate-700 min-w-0">
          <Snowflake className="h-3 w-3 text-slate-400 shrink-0" aria-hidden="true" />
          <span className="font-mono tabular-nums truncate">
            {summary.max_snow_cm !== null ? `${summary.max_snow_cm.toFixed(1)} cm` : 'N/A'}
          </span>
        </div>
      </div>

      <p className="text-slate-500 leading-snug">{summary.overview}</p>
    </div>
  );
}
