import { AlertTriangle, ChevronLeft, ChevronRight, Clock, Layers, Loader2 } from 'lucide-react';
import type { RouteWeatherSummary } from '@/src/types/weather';

interface ForecastTimelineControlProps {
  offsetHours: number;
  departureIso: string | null;
  forecastTimeIso: string | null;
  summary: RouteWeatherSummary | null;
  isLoading: boolean;
  errorMessage: string | null;
  showHeatmap: boolean;
  onChangeOffset: (hours: number) => void;
  onToggleHeatmap: () => void;
}

const QUICK_OFFSETS = [0, 12, 24, 36, 48] as const;

function computeDisplayIso(departureIso: string | null, offsetHours: number, forecastTimeIso: string | null): string | null {
  if (forecastTimeIso) {
    return forecastTimeIso;
  }
  if (!departureIso) {
    return null;
  }
  const baseMs = Date.parse(departureIso);
  if (Number.isNaN(baseMs)) {
    return null;
  }
  const offsetMatch = departureIso.match(/([+-])(\d{2}):(\d{2})$/);
  const targetMs = baseMs + offsetHours * 3600000;
  if (!offsetMatch) {
    return new Date(targetMs).toISOString();
  }
  const sign = offsetMatch[1] === '-' ? -1 : 1;
  const offsetMinutes =
    sign * (Number.parseInt(offsetMatch[2], 10) * 60 + Number.parseInt(offsetMatch[3], 10));
  const shifted = new Date(targetMs + offsetMinutes * 60000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())}T${pad(shifted.getUTCHours())}:${pad(shifted.getUTCMinutes())}:00${offsetMatch[0]}`;
}

function formatForecastLabel(isoString: string | null): { dateText: string; timeText: string; offsetTag: string } {
  if (!isoString) {
    return { dateText: 'Set departure date & time', timeText: '—', offsetTag: '' };
  }
  const match = isoString.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::\d{2})?(Z|[+-]\d{2}:\d{2})?$/i);
  if (match) {
    const [, year, month, day, hour, minute, rawOffset] = match;
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const monthName = months[Math.max(0, Math.min(11, Number.parseInt(month, 10) - 1))];
    const hourNum = Number.parseInt(hour, 10);
    const period = hourNum >= 12 ? 'PM' : 'AM';
    const hour12 = hourNum % 12 || 12;
    const tzLabel = !rawOffset || rawOffset.toUpperCase() === 'Z' ? 'UTC' : `UTC${rawOffset}`;
    return {
      dateText: `${monthName} ${Number.parseInt(day, 10)}, ${year}`,
      timeText: `${hour12}:${minute} ${period}`,
      offsetTag: tzLabel,
    };
  }
  const parsed = new Date(isoString);
  if (Number.isNaN(parsed.getTime())) {
    return { dateText: isoString, timeText: '', offsetTag: '' };
  }
  return {
    dateText: new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(parsed),
    timeText: new Intl.DateTimeFormat(undefined, { timeStyle: 'short' }).format(parsed),
    offsetTag: '',
  };
}

export function ForecastTimelineControl({
  offsetHours,
  departureIso,
  forecastTimeIso,
  summary,
  isLoading,
  errorMessage,
  showHeatmap,
  onChangeOffset,
  onToggleHeatmap,
}: ForecastTimelineControlProps) {
  const effectiveIso = computeDisplayIso(departureIso, offsetHours, forecastTimeIso);
  const formatted = formatForecastLabel(effectiveIso);
  const hasDeparture = Boolean(departureIso);
  const allUnavailable =
    hasDeparture && !isLoading && !errorMessage && summary !== null && summary.available === 0;
  const partialUnavailable =
    hasDeparture &&
    !isLoading &&
    !errorMessage &&
    summary !== null &&
    summary.available > 0 &&
    summary.unavailable > 0;

  return (
    <section
      aria-label="0 to 48 hour forecast timeline"
      className="bg-white border border-slate-200 rounded-lg p-4 space-y-3"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <span className="h-7 w-7 rounded-md bg-slate-100 text-slate-700 inline-flex items-center justify-center shrink-0 mt-0.5">
            <Clock className="h-3.5 w-3.5" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-700">
                Forecast Timeline (0–48 Hours)
              </h2>
              <span className="font-mono text-[11px] font-semibold text-slate-900 bg-slate-100 px-1.5 py-0.5 rounded tabular-nums">
                +{offsetHours}h
              </span>
              {isLoading && (
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-700">
                  <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                  <span>Updating…</span>
                </span>
              )}
            </div>
            <p className="text-xs text-slate-600 mt-0.5 tabular-nums">
              {hasDeparture ? (
                <>
                  <span className="font-medium text-slate-900">{formatted.dateText}</span>
                  {' · '}
                  <span className="font-medium text-slate-900">{formatted.timeText}</span>
                  {formatted.offsetTag && (
                    <span className="text-slate-500 font-mono text-[11px]"> ({formatted.offsetTag})</span>
                  )}
                </>
              ) : (
                'Enter a departure date and time to view the 0–48 hour route forecast.'
              )}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {hasDeparture && summary && !isLoading && (
            <span
              className={`text-[11px] font-medium px-2 py-1 rounded border tabular-nums ${
                summary.available === 0
                  ? 'bg-slate-100 text-slate-700 border-slate-300'
                  : summary.unavailable > 0
                    ? 'bg-amber-50 text-amber-900 border-amber-200'
                    : 'bg-green-50 text-green-800 border-green-200'
              }`}
            >
              {summary.available === 0
                ? 'Forecast Unavailable'
                : `${summary.available}/${summary.total_checkpoints} available`}
            </span>
          )}

          <button
            type="button"
            onClick={onToggleHeatmap}
            aria-pressed={showHeatmap}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 ${
              showHeatmap
                ? 'bg-slate-900 text-white border-slate-900 hover:bg-slate-800'
                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
            }`}
          >
            <Layers className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{showHeatmap ? 'Heatmap On' : 'Heatmap Off'}</span>
          </button>
        </div>
      </div>

      {/* Interactive 0-48h slider */}
      <div className="space-y-2">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            aria-label="Previous hour"
            disabled={!hasDeparture || offsetHours <= 0}
            onClick={() => onChangeOffset(Math.max(0, offsetHours - 1))}
            className="h-7 w-7 inline-flex items-center justify-center rounded border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors shrink-0"
          >
            <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
          </button>

          <input
            type="range"
            min={0}
            max={48}
            step={1}
            value={offsetHours}
            disabled={!hasDeparture}
            aria-label="Forecast horizon in hours from departure"
            aria-valuemin={0}
            aria-valuemax={48}
            aria-valuenow={offsetHours}
            aria-valuetext={`${offsetHours} hours after departure`}
            onChange={(e) => onChangeOffset(Number(e.target.value))}
            className="flex-1 h-2 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-slate-900 disabled:opacity-40 disabled:cursor-not-allowed"
          />

          <button
            type="button"
            aria-label="Next hour"
            disabled={!hasDeparture || offsetHours >= 48}
            onClick={() => onChangeOffset(Math.min(48, offsetHours + 1))}
            className="h-7 w-7 inline-flex items-center justify-center rounded border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors shrink-0"
          >
            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1" role="group" aria-label="Quick forecast offsets">
            {QUICK_OFFSETS.map((hr) => (
              <button
                key={hr}
                type="button"
                disabled={!hasDeparture}
                onClick={() => onChangeOffset(hr)}
                aria-pressed={offsetHours === hr}
                className={`px-2 py-0.5 text-[11px] font-mono rounded border transition-colors tabular-nums disabled:opacity-40 disabled:cursor-not-allowed ${
                  offsetHours === hr
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                +{hr}h
              </button>
            ))}
          </div>
          <span className="text-[11px] text-slate-500">
            Relative to departure time (distinct from checkpoint arrival ETAs)
          </span>
        </div>
      </div>

      {errorMessage && (
        <div
          role="alert"
          className="bg-red-50 border border-red-200 rounded-md px-3 py-2 flex items-start gap-2 text-xs text-red-800"
        >
          <AlertTriangle className="h-3.5 w-3.5 text-red-700 shrink-0 mt-0.5" aria-hidden="true" />
          <p className="leading-snug">{errorMessage}</p>
        </div>
      )}

      {allUnavailable && (
        <div
          role="status"
          className="bg-slate-100 border border-slate-300 rounded-md px-3 py-2 flex items-start gap-2 text-xs text-slate-700"
        >
          <AlertTriangle className="h-3.5 w-3.5 text-slate-500 shrink-0 mt-0.5" aria-hidden="true" />
          <p className="leading-snug">
            Forecast Unavailable for this route at <span className="font-mono">+{offsetHours}h</span>. Missing hours are shown in grey and never treated as Low risk.
          </p>
        </div>
      )}

      {partialUnavailable && summary && (
        <p className="text-[11px] text-amber-800 leading-snug">
          {summary.unavailable} of {summary.total_checkpoints} checkpoints do not have forecast data at +{offsetHours}h and remain marked Unavailable (grey).
        </p>
      )}
    </section>
  );
}
