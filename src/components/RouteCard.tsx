import { useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { CheckpointWeatherCard } from '@/src/components/CheckpointWeatherCard';
import { RouteEligibilityBadge } from '@/src/components/RouteEligibilityBadge';
import { RouteRiskSummary } from '@/src/components/RouteRiskSummary';
import ReadingMorphCard, { type ReadingStat } from '@/src/components/ui/reading-morph-card';
import type { RouteEligibilityStatus } from '@/src/types/recommendations';
import type { RiskLevelSlug, RouteRiskSummaryData } from '@/src/types/risk';
import { getRouteColor, type RouteOption } from '@/src/types/routes';
import type { RouteWeatherSummary, WeatherAvailabilityStatus } from '@/src/types/weather';
import { getRouteScenes } from '@/src/utils/routeScenes';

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

const RISK_SHORT_LABELS: Record<RiskLevelSlug, string> = {
  low: 'Low',
  moderate: 'Moderate',
  high: 'High',
  severe: 'Severe',
  no_travel: 'No travel',
};

function buildSynopsis(
  route: RouteOption,
  weatherSummary: RouteWeatherSummary | null,
  riskSummary: RouteRiskSummaryData | null,
  isSelected: boolean,
  isRecommended: boolean,
  isInformationalAlternative: boolean,
  index: number,
): string {
  const parts: string[] = [];
  if (route.summary) {
    parts.push(route.summary);
  }
  if (isRecommended) {
    parts.push('Recommended safest practical corridor.');
  } else if (isInformationalAlternative) {
    parts.push('Shown for reference only — exceeds safety thresholds.');
  } else if (isSelected) {
    parts.push('Highlighted on the map with checkpoint markers.');
  } else if (index === 0) {
    parts.push('Fastest baseline option from Google Routes API.');
  }

  if (weatherSummary) {
    const weatherBits: string[] = [];
    if (weatherSummary.max_wind_mph !== null) {
      weatherBits.push(`wind up to ${weatherSummary.max_wind_mph} mph`);
    }
    if (weatherSummary.max_precip_mm !== null && weatherSummary.max_precip_mm > 0) {
      weatherBits.push(`precip ${weatherSummary.max_precip_mm} mm`);
    }
    if (weatherSummary.max_snow_cm !== null && weatherSummary.max_snow_cm > 0) {
      weatherBits.push(`snow ${weatherSummary.max_snow_cm} cm`);
    }
    if (weatherBits.length > 0) {
      parts.push(`Peak conditions: ${weatherBits.join(', ')}.`);
    } else if (weatherSummary.overview) {
      parts.push(weatherSummary.overview);
    }
  }

  if (riskSummary && riskSummary.highest_risk) {
    parts.push(
      `Highest risk: ${RISK_SHORT_LABELS[riskSummary.highest_risk]} (${riskSummary.assessed_checkpoints}/${riskSummary.total_checkpoints} stops assessed).`,
    );
  }

  return parts.join(' ');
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
  const [showDetails, setShowDetails] = useState(false);
  const color = getRouteColor(index);
  const scenes = getRouteScenes(index, weatherSummary, riskSummary, isRecommended);

  const riskValue = isLoadingRisk
    ? '…'
    : riskSummary?.highest_risk
      ? RISK_SHORT_LABELS[riskSummary.highest_risk]
      : weatherSummary && weatherSummary.max_wind_mph !== null
        ? `${Math.round(weatherSummary.max_wind_mph)} mph`
        : '—';

  const riskLabel =
    riskSummary?.highest_risk || isLoadingRisk || !weatherSummary ? 'Risk' : 'Peak Wind';

  const stats: ReadingStat[] = [
    { value: route.distance_text, label: 'Distance' },
    { value: route.duration_text, label: 'Duration' },
    { value: riskValue, label: riskLabel },
    {
      value: isGeneratingCheckpoints
        ? '…'
        : checkpointCount !== undefined
          ? String(checkpointCount)
          : '—',
      label: 'Stops',
      restOnly: true,
    },
  ];

  const badge = isRecommended
    ? 'Recommended'
    : isInformationalAlternative
      ? 'Info only · Not safe'
      : isSelected
        ? 'Selected on map'
        : index === 0
          ? 'Fastest'
          : `Alternative ${index}`;

  const badgeTone = isRecommended
    ? 'emerald'
    : isInformationalAlternative
      ? 'red'
      : isSelected
        ? 'blue'
        : 'slate';

  const subtitle = isRecommended
    ? `Recommended · ${route.summary}`
    : isInformationalAlternative
      ? `Not safe · ${route.summary}`
      : route.summary;

  const synopsis = buildSynopsis(
    route,
    weatherSummary,
    riskSummary,
    isSelected,
    isRecommended,
    isInformationalAlternative,
    index,
  );

  const hasWeatherSection = Boolean(isLoadingWeather || weatherSummary || weatherErrorStatus);
  const hasRiskSection = Boolean(isLoadingRisk || riskSummary || riskErrorMessage);
  const hasErrorState = Boolean(weatherErrorStatus || riskErrorMessage);
  const hasMetaRow = Boolean(eligibility || hasWeatherSection || hasRiskSection);

  return (
    <div className="space-y-2">
      <ReadingMorphCard
        title={`Route ${index + 1}`}
        author={subtitle}
        synopsis={synopsis}
        stats={stats}
        scenes={scenes}
        resumeLabel={isSelected ? 'Selected' : 'Select'}
        onResume={() => onSelect(route.route_id)}
        selected={isSelected}
        accentColor={isRecommended ? '#047857' : color}
        badge={badge}
        badgeTone={badgeTone}
        roleDescription={`route ${index + 1} suggestion card`}
        width="100%"
        height="390px"
        fontHref={null}
      />

      {hasMetaRow && (
        <div
          className={`rounded-xl border px-3 py-2 text-xs transition-colors ${
            isRecommended
              ? 'bg-emerald-50/50 border-emerald-200'
              : isSelected
                ? 'bg-blue-50/40 border-blue-200'
                : 'bg-white border-slate-200'
          }`}
        >
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2 min-w-0">
              <span
                className="h-2.5 w-2.5 rounded-full shrink-0"
                style={{ backgroundColor: color }}
                aria-hidden="true"
              />
              {eligibility ? (
                <RouteEligibilityBadge status={eligibility} />
              ) : (
                <span className="text-[11px] font-medium text-slate-600 truncate">
                  {isLoadingWeather || isLoadingRisk
                    ? 'Evaluating weather & risk…'
                    : hasErrorState
                      ? 'Status details available'
                      : 'Weather & risk breakdown'}
                </span>
              )}
            </div>

            {(hasWeatherSection || hasRiskSection) && (
              <button
                type="button"
                onClick={() => setShowDetails((prev) => !prev)}
                aria-expanded={showDetails}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 rounded"
              >
                <span>{showDetails ? 'Hide details' : 'View details'}</span>
                {showDetails ? (
                  <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                )}
              </button>
            )}
          </div>

          {(showDetails || hasErrorState || isLoadingWeather || isLoadingRisk) && (
            <div className="mt-1 space-y-2">
              {hasWeatherSection && (
                <CheckpointWeatherCard
                  routeIndex={index}
                  summary={weatherSummary}
                  isLoading={isLoadingWeather}
                  errorStatus={weatherErrorStatus}
                  errorMessage={weatherErrorMessage}
                />
              )}
              {hasRiskSection && (
                <RouteRiskSummary
                  routeIndex={index}
                  summary={riskSummary}
                  isLoading={isLoadingRisk}
                  errorMessage={riskErrorMessage}
                />
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
