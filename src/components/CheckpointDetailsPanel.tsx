import { Clock, Compass, Flag, MapPin, X } from 'lucide-react';
import { RiskBreakdown } from '@/src/components/RiskBreakdown';
import { WeatherDetailsPanel } from '@/src/components/WeatherDetailsPanel';
import type { CheckpointItem } from '@/src/types/checkpoints';
import type { CheckpointRiskResult } from '@/src/types/risk';
import type { CheckpointWeatherResult, WeatherAvailabilityStatus } from '@/src/types/weather';

interface CheckpointDetailsPanelProps {
  checkpoint: CheckpointItem;
  routeIndex: number;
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

const TYPE_STYLES: Record<CheckpointItem['checkpoint_type'], string> = {
  START: 'bg-slate-900 text-white',
  INTERMEDIATE: 'bg-slate-100 text-slate-800 border border-slate-200',
  DESTINATION: 'bg-red-600 text-white',
};

export function CheckpointDetailsPanel({
  checkpoint,
  routeIndex,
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
  return (
    <section
      aria-label="Selected checkpoint details"
      className="bg-white border border-slate-200 rounded-lg p-4 space-y-3"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="h-7 w-7 rounded-md bg-slate-100 text-slate-700 inline-flex items-center justify-center shrink-0">
            {checkpoint.checkpoint_type === 'DESTINATION' ? (
              <Flag className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-sm font-semibold text-slate-900">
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
          className="p-1 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <dl
        className={`grid grid-cols-1 gap-3 pt-3 border-t border-slate-100 text-xs ${
          forecastTimeViewed ? 'sm:grid-cols-2 lg:grid-cols-4' : 'sm:grid-cols-3'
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
    </section>
  );
}
