import { useEffect, useState } from 'react';
import { Eye } from 'lucide-react';
import { RouteEligibilityBadge } from '@/src/components/RouteEligibilityBadge';
import { BorderBeam } from '@/src/components/ui/border-beam';
import GlassCard, {
  type GlassCardSection,
  type GlassCardStat,
} from '@/src/components/ui/glass-card';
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

const RISK_BADGE_TONES: Record<RiskLevelSlug, NonNullable<GlassCardSection['badgeTone']>> = {
  low: 'emerald',
  moderate: 'amber',
  high: 'orange',
  severe: 'red',
  no_travel: 'red',
};

const ELIGIBILITY_LABELS: Record<RouteEligibilityStatus, string> = {
  eligible: 'Eligible',
  ineligible: 'Ineligible (No Travel)',
  insufficient_weather_data: 'Insufficient Data (<80%)',
  invalid_route_data: 'Unavailable',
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

  useEffect(() => {
    if (!showDetails) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setShowDetails(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showDetails]);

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

  // Build detailed sections for the floating GlassCard
  const glassStats: GlassCardStat[] = [
    { label: 'Distance', value: route.distance_text },
    { label: 'Duration', value: route.duration_text },
    {
      label: 'Checkpoints',
      value: isGeneratingCheckpoints
        ? '…'
        : checkpointCount !== undefined
          ? String(checkpointCount)
          : '—',
    },
  ];

  const glassSections: GlassCardSection[] = [];

  if (hasWeatherSection) {
    if (isLoadingWeather) {
      glassSections.push({
        title: 'Route Weather',
        badge: 'Loading',
        badgeTone: 'slate',
        body: 'Retrieving checkpoint weather conditions along this corridor…',
      });
    } else if (weatherErrorStatus) {
      glassSections.push({
        title: 'Route Weather',
        badge: weatherErrorStatus === 'configuration_error' ? 'Key missing' : 'Unavailable',
        badgeTone: 'red',
        body: weatherErrorMessage ?? 'Weather forecast data is currently unavailable for this route.',
      });
    } else if (weatherSummary) {
      glassSections.push({
        title: 'Route Weather',
        badge: `${weatherSummary.available}/${weatherSummary.total_checkpoints} covered`,
        badgeTone: weatherSummary.available === weatherSummary.total_checkpoints ? 'emerald' : 'amber',
        body: weatherSummary.overview || undefined,
        metrics: [
          {
            label: 'Max wind',
            value:
              weatherSummary.max_wind_mph !== null
                ? `${weatherSummary.max_wind_mph} mph`
                : '—',
          },
          {
            label: 'Max wind (kph)',
            value:
              weatherSummary.max_wind_kph !== null
                ? `${weatherSummary.max_wind_kph} kph`
                : '—',
          },
          {
            label: 'Max precip',
            value:
              weatherSummary.max_precip_mm !== null
                ? `${weatherSummary.max_precip_mm} mm`
                : '—',
          },
          {
            label: 'Max snow',
            value:
              weatherSummary.max_snow_cm !== null
                ? `${weatherSummary.max_snow_cm} cm`
                : '—',
          },
        ],
      });
    }
  }

  if (hasRiskSection) {
    if (isLoadingRisk) {
      glassSections.push({
        title: 'Risk Assessment',
        badge: 'Evaluating',
        badgeTone: 'slate',
        body: 'Applying load-weight wind, rain, and snow rules across checkpoints…',
      });
    } else if (riskErrorMessage) {
      glassSections.push({
        title: 'Risk Assessment',
        badge: 'Unavailable',
        badgeTone: 'red',
        body: riskErrorMessage,
      });
    } else if (riskSummary) {
      const highest = riskSummary.highest_risk;
      glassSections.push({
        title: 'Risk Assessment',
        badge: highest ? `${RISK_SHORT_LABELS[highest]} peak` : 'Unavailable',
        badgeTone: highest ? RISK_BADGE_TONES[highest] : 'slate',
        body: riskSummary.distance_note || undefined,
        metrics: [
          {
            label: 'Assessed',
            value: `${riskSummary.assessed_checkpoints}/${riskSummary.total_checkpoints}`,
          },
          {
            label: 'Low / Mod',
            value: `${riskSummary.low} / ${riskSummary.moderate}`,
          },
          {
            label: 'High / Severe',
            value: `${riskSummary.high} / ${riskSummary.severe}`,
          },
          {
            label: 'No travel',
            value: String(riskSummary.no_travel),
          },
        ],
      });
    }
  }

  if (eligibility) {
    glassSections.push({
      title: 'Recommendation Eligibility',
      badge: ELIGIBILITY_LABELS[eligibility] ?? eligibility,
      badgeTone:
        eligibility === 'eligible'
          ? 'emerald'
          : eligibility === 'ineligible'
            ? 'red'
            : eligibility === 'insufficient_weather_data'
              ? 'amber'
              : 'slate',
      body: isRecommended
        ? 'Selected as the safest and most practical route among evaluated alternatives.'
        : isInformationalAlternative
          ? 'Displayed for comparison only because it exceeds acceptable risk thresholds.'
          : 'Evaluated against weather exposure miles and travel time.',
    });
  }

  const beamColors = isRecommended
    ? { from: '#059669', to: '#6ee7b7' }
    : isInformationalAlternative
      ? { from: '#dc2626', to: '#fca5a5' }
      : isSelected
        ? { from: '#1d4ed8', to: '#38bdf8' }
        : { from: '#475569', to: '#94a3b8' };

  return (
    <div className="space-y-2">
      <BorderBeam
        className="w-full rounded-[24px] shadow-sm"
        borderWidth={2}
        duration={isRecommended || isSelected ? 5 : 8}
        delay={index * 0.7}
        colorFrom={beamColors.from}
        colorTo={beamColors.to}
        trackColor={isRecommended ? 'rgba(16, 185, 129, 0.25)' : isSelected ? 'rgba(29, 78, 216, 0.25)' : 'rgba(148, 163, 184, 0.25)'}
      >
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
      </BorderBeam>

      {hasMetaRow && (
        <div
          className={`rounded-xl border px-3 py-2 text-xs transition-colors ${
            isRecommended
              ? 'bg-emerald-950/50 border-emerald-800/70'
              : isSelected
                ? 'bg-blue-950/40 border-blue-800/70'
                : 'bg-zinc-950 border-zinc-800'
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
                <span className="text-[11px] font-medium text-zinc-400 truncate">
                  {isLoadingWeather || isLoadingRisk
                    ? 'Evaluating weather & risk…'
                    : hasErrorState
                      ? 'Weather or risk unavailable'
                      : 'Weather & risk breakdown'}
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={() => setShowDetails(true)}
              className="inline-flex items-center gap-1.5 rounded-full bg-zinc-100 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-zinc-200 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
            >
              <Eye className="h-3 w-3" aria-hidden="true" />
              <span>View details</span>
            </button>
          </div>
        </div>
      )}

      {/* Floating GlassCard overlay when clicking "View details" */}
      {showDetails && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 sm:p-6 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label={`Route ${index + 1} details`}
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              setShowDetails(false);
            }
          }}
        >
          <BorderBeam
            className="w-full max-w-[434px] rounded-[42px] shadow-2xl"
            borderWidth={2}
            duration={5.5}
            colorFrom={beamColors.from}
            colorTo={beamColors.to}
            trackColor="rgba(255, 255, 255, 0.14)"
          >
            <GlassCard
              title={`Route ${index + 1}`}
              subtitle={route.summary || 'Google Routes API driving corridor'}
              statusLabel={badge}
              statusTone={badgeTone}
              emblem={
                isRecommended
                  ? 'recommended'
                  : isInformationalAlternative
                    ? 'warning'
                    : 'route'
              }
              stats={glassStats}
              sections={glassSections}
              primaryActionLabel={isSelected ? 'Selected on map' : 'Select route'}
              onPrimaryAction={() => {
                onSelect(route.route_id);
                setShowDetails(false);
              }}
              onClose={() => setShowDetails(false)}
            />
          </BorderBeam>
        </div>
      )}
    </div>
  );
}
