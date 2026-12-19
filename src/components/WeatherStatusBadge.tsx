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
    className: 'bg-slate-100 text-slate-600 border-slate-200',
  },
  available: {
    label: 'Weather available',
    className: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
  forecast_unavailable: {
    label: 'Forecast unavailable',
    className: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  arrival_time_missing: {
    label: 'Arrival time missing',
    className: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  api_error: {
    label: 'Weather API error',
    className: 'bg-red-50 text-red-800 border-red-200',
  },
  configuration_error: {
    label: 'Not configured',
    className: 'bg-slate-100 text-slate-700 border-slate-300',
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
