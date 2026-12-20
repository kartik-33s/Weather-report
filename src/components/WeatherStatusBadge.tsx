import { AlertTriangle, CheckCircle2, Clock, CloudOff, Loader2 } from 'lucide-react';
import type { WeatherAvailabilityStatus } from '@/src/types/weather';

interface WeatherStatusBadgeProps {
  status: WeatherAvailabilityStatus | 'loading';
}

const BADGE_CONFIG: Record<
  WeatherAvailabilityStatus | 'loading',
  { label: string; className: string }
> = {
  loading: {
    label: 'Loading weather…',
    className: 'bg-zinc-900 text-zinc-400 border-zinc-800',
  },
  available: {
    label: 'Weather available',
    className: 'bg-emerald-950/50 text-emerald-300 border-emerald-800/70',
  },
  forecast_unavailable: {
    label: 'Forecast unavailable',
    className: 'bg-amber-950/50 text-amber-300 border-amber-800/70',
  },
  arrival_time_missing: {
    label: 'Arrival time missing',
    className: 'bg-amber-950/50 text-amber-300 border-amber-800/70',
  },
  api_error: {
    label: 'Weather API error',
    className: 'bg-red-950/50 text-red-300 border-red-800/70',
  },
  configuration_error: {
    label: 'Not configured',
    className: 'bg-zinc-900 text-zinc-300 border-zinc-700',
  },
};

export function WeatherStatusBadge({ status }: WeatherStatusBadgeProps) {
  const config = BADGE_CONFIG[status];

  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-medium border rounded whitespace-nowrap shrink-0 ${config.className}`}
    >
      {status === 'loading' && <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />}
      {status === 'available' && <CheckCircle2 className="h-3 w-3" aria-hidden="true" />}
      {status === 'forecast_unavailable' && <CloudOff className="h-3 w-3" aria-hidden="true" />}
      {status === 'arrival_time_missing' && <Clock className="h-3 w-3" aria-hidden="true" />}
      {(status === 'api_error' || status === 'configuration_error') && (
        <AlertTriangle className="h-3 w-3" aria-hidden="true" />
      )}
      <span>{config.label}</span>
    </span>
  );
}
