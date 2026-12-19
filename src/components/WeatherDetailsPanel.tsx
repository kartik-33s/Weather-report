import {
  CloudRain,
  Droplets,
  Eye,
  Loader2,
  Snowflake,
  Thermometer,
  Wind,
} from 'lucide-react';
import { WeatherStatusBadge } from '@/src/components/WeatherStatusBadge';
import type { CheckpointWeatherResult, WeatherAvailabilityStatus } from '@/src/types/weather';

interface WeatherDetailsPanelProps {
  result: CheckpointWeatherResult | null;
  isLoading: boolean;
  routeErrorStatus?: WeatherAvailabilityStatus | null;
  routeErrorMessage?: string | null;
  label?: string;
}

function formatWeatherTimestamp(isoString: string | null): string {
  if (!isoString) {
    return 'N/A';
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

export function WeatherDetailsPanel({
  result,
  isLoading,
  routeErrorStatus = null,
  routeErrorMessage = null,
  label = 'Arrival-time weather',
}: WeatherDetailsPanelProps) {
  if (isLoading) {
    return (
      <div className="pt-3 border-t border-slate-100 flex items-center gap-2 text-xs text-slate-500">
        <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" aria-hidden="true" />
        <span>Loading checkpoint weather forecast…</span>
      </div>
    );
  }

  const effectiveStatus: WeatherAvailabilityStatus =
    result?.weather_status ?? routeErrorStatus ?? 'forecast_unavailable';
  const weather = result?.weather ?? null;

  if (!weather || effectiveStatus !== 'available') {
    const message =
      result?.message ??
      routeErrorMessage ??
      'Weather forecast is not available for this checkpoint.';
    return (
      <div className="pt-3 border-t border-slate-100 space-y-2">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <span className="text-xs font-semibold text-slate-800">{label}</span>
          <WeatherStatusBadge status={effectiveStatus} />
        </div>
        <p className="text-xs text-slate-600 leading-relaxed">{message}</p>
      </div>
    );
  }

  return (
    <div className="pt-3 border-t border-slate-100 space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2 min-w-0">
          {weather.condition_icon && (
            <img
              src={weather.condition_icon}
              alt={weather.condition_text ?? 'Weather icon'}
              className="h-7 w-7 shrink-0"
              loading="lazy"
            />
          )}
          <div className="min-w-0">
            <p className="text-xs font-semibold text-slate-900 truncate">
              {weather.condition_text ?? 'Condition unavailable'}
            </p>
            <p className="text-[11px] text-slate-500 tabular-nums">
              Forecast time: {formatWeatherTimestamp(weather.weather_time)}
            </p>
          </div>
        </div>
        <WeatherStatusBadge status="available" />
      </div>

      <dl className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
        <div className="space-y-0.5">
          <dt className="text-slate-500 flex items-center gap-1">
            <Thermometer className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Temperature</span>
          </dt>
          <dd className="font-mono font-medium text-slate-900 tabular-nums">
            {weather.temperature_c !== null ? `${weather.temperature_c.toFixed(1)} °C` : 'N/A'}
            {weather.feelslike_c !== null && (
              <span className="text-slate-500 font-normal block text-[11px]">
                Feels {weather.feelslike_c.toFixed(1)} °C
              </span>
            )}
          </dd>
        </div>

        <div className="space-y-0.5">
          <dt className="text-slate-500 flex items-center gap-1">
            <Wind className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Wind</span>
          </dt>
          <dd className="font-mono font-medium text-slate-900 tabular-nums">
            {weather.wind_mph !== null ? `${weather.wind_mph.toFixed(1)} mph` : 'N/A'}
            {weather.wind_dir && <span className="text-slate-600 font-normal"> {weather.wind_dir}</span>}
            {weather.gust_mph !== null && (
              <span className="text-slate-500 font-normal block text-[11px]">
                Gusts {weather.gust_mph.toFixed(1)} mph
              </span>
            )}
          </dd>
        </div>

        <div className="space-y-0.5">
          <dt className="text-slate-500 flex items-center gap-1">
            <CloudRain className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Rainfall</span>
          </dt>
          <dd className="font-mono font-medium text-slate-900 tabular-nums">
            {weather.precip_mm !== null ? `${weather.precip_mm.toFixed(2)} mm` : 'N/A'}
            {weather.precip_in !== null && (
              <span className="text-slate-500 font-normal block text-[11px]">
                {weather.precip_in.toFixed(2)} in
              </span>
            )}
          </dd>
        </div>

        <div className="space-y-0.5">
          <dt className="text-slate-500 flex items-center gap-1">
            <Snowflake className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Snowfall</span>
          </dt>
          <dd className="font-mono font-medium text-slate-900 tabular-nums">
            {weather.snow_cm !== null ? `${weather.snow_cm.toFixed(2)} cm` : 'N/A'}
          </dd>
        </div>

        <div className="space-y-0.5">
          <dt className="text-slate-500 flex items-center gap-1">
            <Droplets className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Humidity</span>
          </dt>
          <dd className="font-mono font-medium text-slate-900 tabular-nums">
            {weather.humidity !== null ? `${weather.humidity}%` : 'N/A'}
            {weather.cloud !== null && (
              <span className="text-slate-500 font-normal block text-[11px]">
                Cloud {weather.cloud}%
              </span>
            )}
          </dd>
        </div>

        <div className="space-y-0.5">
          <dt className="text-slate-500 flex items-center gap-1">
            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Visibility</span>
          </dt>
          <dd className="font-mono font-medium text-slate-900 tabular-nums">
            {weather.vis_km !== null ? `${weather.vis_km.toFixed(1)} km` : 'N/A'}
          </dd>
        </div>
      </dl>
    </div>
  );
}
