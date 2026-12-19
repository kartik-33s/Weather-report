import { CheckCircle2 } from 'lucide-react';
import { CheckpointWeatherCard } from '@/src/components/CheckpointWeatherCard';
import { RouteEligibilityBadge } from '@/src/components/RouteEligibilityBadge';
import { RouteRiskSummary } from '@/src/components/RouteRiskSummary';
import type { RouteEligibilityStatus } from '@/src/types/recommendations';
import type { RouteRiskSummaryData } from '@/src/types/risk';
import { getRouteColor, type RouteOption } from '@/src/types/routes';
import type { RouteWeatherSummary, WeatherAvailabilityStatus } from '@/src/types/weather';

interface RouteCardProps {
  route: RouteOption;
  index: number;
  isSelected: boolean;
  checkpointCount?: number;
  isGeneratingCheckpoints?: boolean;
  weatherSummary?: RouteWeatherSummary | null;
  isLoadingWeather?: boolean;
  weatherErrorStatus?: WeatherAvailabilityStatus | null;
  weatherErrorMessage?: string | null;
  riskSummary?: RouteRiskSummaryData | null;
  isLoadingRisk?: boolean;
  riskErrorMessage?: string | null;
  isRecommended?: boolean;
  isInformationalAlternative?: boolean;
  eligibility?: RouteEligibilityStatus | null;
  onSelect: (routeId: string) => void;
}

export function RouteCard({
  route,
  index,
  isSelected,
  checkpointCount,
  isGeneratingCheckpoints = false,
  weatherSummary = null,
  isLoadingWeather = false,
  weatherErrorStatus = null,
  weatherErrorMessage = null,
  riskSummary = null,
  isLoadingRisk = false,
  riskErrorMessage = null,
  isRecommended = false,
  isInformationalAlternative = false,
  eligibility = null,
  onSelect,
}: RouteCardProps) {
  const color = getRouteColor(index);

  return (
    <button
      type="button"
      onClick={() => onSelect(route.route_id)}
      aria-pressed={isSelected}
      className={`w-full text-left p-4 rounded-lg border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 ${
        isRecommended
          ? isSelected
            ? 'bg-emerald-50/70 border-emerald-600 ring-1 ring-emerald-500'
            : 'bg-emerald-50/40 border-emerald-400 hover:bg-emerald-50/70'
          : isSelected
            ? 'bg-blue-50/40 border-blue-700'
            : 'bg-white border-slate-200 hover:bg-slate-50 hover:border-slate-300'
      }`}
    >
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2 min-w-0 flex-wrap">
          <span
            className="h-3 w-3 rounded-full shrink-0"
            style={{ backgroundColor: color }}
            aria-hidden="true"
          />
          <span className="text-sm font-semibold text-slate-900 whitespace-nowrap">
            Route {index + 1}
          </span>
          {isRecommended && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold bg-emerald-700 text-white rounded whitespace-nowrap">
              Recommended
            </span>
          )}
          {isInformationalAlternative && !isRecommended && (
            <span className="inline-flex items-center px-2 py-0.5 text-[10px] font-semibold bg-red-100 text-red-900 border border-red-300 rounded whitespace-nowrap">
              Info only · Not safe
            </span>
          )}
        </div>

        <span
          className={`inline-flex items-center gap-1 text-xs font-medium whitespace-nowrap shrink-0 ${
            isSelected ? 'text-blue-700' : 'text-slate-500'
          }`}
        >
          {isSelected && <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />}
          <span>{isSelected ? 'Selected' : 'Select'}</span>
        </span>
      </div>

      <p className="mt-1.5 text-xs text-slate-600 line-clamp-2">{route.summary}</p>

      <div className="mt-3 pt-3 border-t border-slate-100 grid grid-cols-3 gap-2 text-xs">
        <div>
          <span className="text-slate-500 block">Distance</span>
          <span className="font-mono font-semibold text-slate-900 tabular-nums">
            {route.distance_text}
          </span>
        </div>

        <div>
          <span className="text-slate-500 block">Duration</span>
          <span className="font-mono font-semibold text-slate-900 tabular-nums">
            {route.duration_text}
          </span>
        </div>

        <div className="text-right">
          <span className="text-slate-500 block">Checkpoints</span>
          <span className="font-mono font-semibold text-slate-900 tabular-nums">
            {isGeneratingCheckpoints ? '…' : checkpointCount !== undefined ? checkpointCount : '—'}
          </span>
        </div>
      </div>

      {(isLoadingWeather || weatherSummary || weatherErrorStatus) && (
        <CheckpointWeatherCard
          routeIndex={index}
          summary={weatherSummary}
          isLoading={isLoadingWeather}
          errorStatus={weatherErrorStatus}
          errorMessage={weatherErrorMessage}
        />
      )}

      {(isLoadingRisk || riskSummary || riskErrorMessage) && (
        <RouteRiskSummary
          routeIndex={index}
          summary={riskSummary}
          isLoading={isLoadingRisk}
          errorMessage={riskErrorMessage}
        />
      )}

      {eligibility && (
        <div className="mt-2 flex items-center justify-between gap-2 text-[11px]">
          <span className="text-slate-500">Recommendation eligibility</span>
          <RouteEligibilityBadge status={eligibility} />
        </div>
      )}

      <p className="mt-2.5 text-[11px] text-slate-500">
        {isSelected
          ? 'Selected route — checkpoints highlighted on map'
          : index === 0
            ? 'Fastest route from Google Routes API'
            : 'Alternative route from Google Routes API'}
      </p>
    </button>
  );
}
