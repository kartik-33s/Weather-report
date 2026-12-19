import { useEffect } from 'react';
import { Clock, Compass, Flag, MapPin, Navigation, X } from 'lucide-react';
import { RiskBreakdown } from '@/src/components/RiskBreakdown';
import { InteractiveProductCard } from '@/src/components/ui/card-7';
import { WeatherDetailsPanel } from '@/src/components/WeatherDetailsPanel';
import type { CheckpointItem } from '@/src/types/checkpoints';
import type { CheckpointRiskResult, RiskLevelSlug } from '@/src/types/risk';
import type { CheckpointWeatherResult, WeatherAvailabilityStatus } from '@/src/types/weather';
import { getCheckpointScene } from '@/src/utils/routeScenes';

interface CheckpointDetailsPanelProps {
  checkpoint: CheckpointItem;
  routeIndex: number;
  checkpointCount?: number;
  weatherResult?: CheckpointWeatherResult | null;
  isLoadingWeather?: boolean;
  routeWeatherErrorStatus?: WeatherAvailabilityStatus | null;
  routeWeatherErrorMessage?: string | null;
  riskResult?: CheckpointRiskResult | null;
  loadWeightLbs?: number | null;
  isLoadingRisk?: boolean;
  routeRiskErrorMessage?: string | null;
  forecastOffsetHours?: number | null;
  forecastTimeViewed?: string | null;
  isForecastMode?: boolean;
  onClose: () => void;
}

function formatArrivalDisplay(isoString: string | null): string {
  if (!isoString) {
    return 'Departure time required';
  }
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return isoString;
  }
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

function formatCompactTime(isoString: string | null): string {
  if (!isoString) {
    return 'No ETA';
  }
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return isoString;
  }
  return new Intl.DateTimeFormat(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);
}

const TYPE_STYLES: Record<CheckpointItem['checkpoint_type'], string> = {
  START: 'bg-slate-900 text-white',
  INTERMEDIATE: 'bg-slate-100 text-slate-800 border border-slate-200',
  DESTINATION: 'bg-red-600 text-white',
};

const RISK_LABEL: Record<RiskLevelSlug, string> = {
  low: 'Low risk',
  moderate: 'Moderate risk',
  high: 'High risk',
  severe: 'Severe risk',
  no_travel: 'No travel',
};

const RISK_PILL_TONE: Record<RiskLevelSlug, 'emerald' | 'amber' | 'orange' | 'red'> = {
  low: 'emerald',
  moderate: 'amber',
  high: 'orange',
  severe: 'red',
  no_travel: 'red',
};

export function CheckpointDetailsPanel({
  checkpoint,
  routeIndex,
  checkpointCount = 4,
  weatherResult = null,
  isLoadingWeather = false,
  routeWeatherErrorStatus = null,
  routeWeatherErrorMessage = null,
  riskResult = null,
  loadWeightLbs = null,
  isLoadingRisk = false,
  routeRiskErrorMessage = null,
  forecastOffsetHours = null,
  forecastTimeViewed = null,
  isForecastMode = false,
  onClose,
}: CheckpointDetailsPanelProps) {
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const weather = weatherResult?.weather ?? null;
  const finalRisk = riskResult?.final_risk ?? null;
  const sceneUrl = getCheckpointScene(
    weather?.condition_text,
    weather?.wind_mph,
    weather?.precip_mm,
    weather?.snow_cm,
    finalRisk,
  );

  const pillLabel = isLoadingRisk
    ? 'Assessing risk…'
    : finalRisk
      ? `${RISK_LABEL[finalRisk]}${weather?.temperature_c !== null && weather?.temperature_c !== undefined ? ` · ${Math.round(weather.temperature_c)}°C` : ''}`
      : weather?.temperature_c !== null && weather?.temperature_c !== undefined
        ? `${Math.round(weather.temperature_c)}°C${weather.condition_text ? ` · ${weather.condition_text}` : ''}`
        : `${checkpoint.distance_from_origin_miles.toFixed(1)} mi`;

  const pillTone = finalRisk ? RISK_PILL_TONE[finalRisk] : 'slate';

  const descriptionParts = [
    `Route ${routeIndex + 1}`,
    checkpoint.checkpoint_type,
    `${checkpoint.distance_from_origin_miles.toFixed(1)} mi`,
  ];

  const totalDots = Math.max(1, Math.min(checkpointCount, 8));
  const dotIndex =
    checkpointCount > 1
      ? Math.round(((checkpoint.sequence_number - 1) / (checkpointCount - 1)) * (totalDots - 1))
      : 0;

  const cardIcon =
    checkpoint.checkpoint_type === 'DESTINATION' ? (
      <Flag className="h-4 w-4" aria-hidden="true" />
    ) : checkpoint.checkpoint_type === 'START' ? (
      <Navigation className="h-4 w-4" aria-hidden="true" />
    ) : (
      <MapPin className="h-4 w-4" aria-hidden="true" />
    );

  const cardMeta = [
    {
      label: 'Distance',
      value: `${checkpoint.distance_from_origin_miles.toFixed(1)} mi`,
    },
    {
      label: 'ETA',
      value: formatCompactTime(checkpoint.estimated_arrival_time),
    },
    {
      label: 'Wind',
      value:
        weather?.wind_mph !== null && weather?.wind_mph !== undefined
          ? `${Math.round(weather.wind_mph)} mph`
          : '—',
    },
    {
      label: 'Precip',
      value:
        weather?.precip_mm !== null && weather?.precip_mm !== undefined
          ? `${weather.precip_mm} mm`
          : '—',
    },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 sm:p-6 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={`Checkpoint #${checkpoint.sequence_number} details`}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <section className="w-full max-w-3xl max-h-[90vh] overflow-y-auto bg-white border border-slate-200 rounded-2xl shadow-2xl p-4 sm:p-6 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="h-8 w-8 rounded-lg bg-slate-100 text-slate-700 inline-flex items-center justify-center shrink-0">
              {checkpoint.checkpoint_type === 'DESTINATION' ? (
                <Flag className="h-4 w-4" aria-hidden="true" />
              ) : (
                <MapPin className="h-4 w-4" aria-hidden="true" />
              )}
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-base font-semibold text-slate-900">
                  Checkpoint #{checkpoint.sequence_number}
                </h3>
                <span
                  className={`inline-flex items-center px-2 py-0.5 text-[10px] font-semibold tracking-wide rounded ${TYPE_STYLES[checkpoint.checkpoint_type]}`}
                >
                  {checkpoint.checkpoint_type}
                </span>
              </div>
              <p className="text-xs text-slate-500 font-mono truncate">
                Route {routeIndex + 1} · {checkpoint.checkpoint_id}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close checkpoint details"
            className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-[276px_minmax(0,1fr)] gap-5 items-start">
          <div className="flex justify-center md:justify-start">
            <InteractiveProductCard
              imageUrl={sceneUrl}
              logoIcon={cardIcon}
              title={`Checkpoint #${checkpoint.sequence_number}`}
              description={descriptionParts.join(' · ')}
              price={pillLabel}
              pillTone={pillTone}
              metaItems={cardMeta}
              activeDotIndex={dotIndex}
              totalDots={totalDots}
              className="max-w-[276px]"
            />
          </div>

          <div className="min-w-0 space-y-3">
            <dl
              className={`grid grid-cols-1 gap-3 pt-1 text-xs ${
                forecastTimeViewed ? 'sm:grid-cols-2' : 'sm:grid-cols-3'
              }`}
            >
              <div className="space-y-0.5">
                <dt className="text-slate-500 flex items-center gap-1">
                  <Compass className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Coordinates</span>
                </dt>
                <dd className="font-mono font-medium text-slate-900 tabular-nums">
                  {checkpoint.latitude.toFixed(5)}, {checkpoint.longitude.toFixed(5)}
                </dd>
              </div>

              <div className="space-y-0.5">
                <dt className="text-slate-500">Distance from origin</dt>
                <dd className="font-mono font-medium text-slate-900 tabular-nums">
                  {checkpoint.distance_from_origin_miles.toFixed(2)} mi{' '}
                  <span className="text-slate-500 font-normal">
                    ({checkpoint.distance_from_origin_km.toFixed(2)} km)
                  </span>
                </dd>
              </div>

              <div className="space-y-0.5">
                <dt className="text-slate-500 flex items-center gap-1">
                  <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Estimated arrival</span>
                </dt>
                <dd
                  className={`font-medium tabular-nums ${
                    checkpoint.estimated_arrival_time ? 'text-slate-900' : 'text-amber-700'
                  }`}
                >
                  {formatArrivalDisplay(checkpoint.estimated_arrival_time)}
                </dd>
              </div>

              {forecastTimeViewed && (
                <div className="space-y-0.5">
                  <dt className="text-slate-500 flex items-center gap-1">
                    <Clock className="h-3.5 w-3.5 text-blue-700" aria-hidden="true" />
                    <span>
                      Forecast viewed{forecastOffsetHours !== null ? ` (+${forecastOffsetHours}h)` : ''}
                    </span>
                  </dt>
                  <dd className="font-medium text-blue-900 tabular-nums">
                    {formatArrivalDisplay(forecastTimeViewed)}
                  </dd>
                </div>
              )}
            </dl>

            <WeatherDetailsPanel
              result={weatherResult}
              isLoading={isLoadingWeather}
              routeErrorStatus={routeWeatherErrorStatus}
              routeErrorMessage={routeWeatherErrorMessage}
              label={isForecastMode ? `Forecast weather (+${forecastOffsetHours ?? 0}h)` : 'Arrival-time weather'}
            />

            <RiskBreakdown
              result={riskResult}
              loadWeightLbs={loadWeightLbs}
              isLoading={isLoadingRisk}
              errorMessage={routeRiskErrorMessage}
            />
          </div>
        </div>
      </section>
    </div>
  );
}
