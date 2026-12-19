import { AlertOctagon, AlertTriangle, CheckCircle2, HelpCircle } from 'lucide-react';
import { RiskLevelBadge } from '@/src/components/RiskLevelBadge';
import type { RecommendationData } from '@/src/types/recommendations';

interface RecommendedRouteBannerProps {
  recommendation: RecommendationData;
  onInspectRoute: (routeId: string) => void;
}

function formatDurationSeconds(seconds: number | null): string {
  if (seconds === null || seconds <= 0) {
    return 'N/A';
  }
  const totalMinutes = Math.round(seconds / 60);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `${minutes} min`;
  if (minutes === 0) return `${hours} hr${hours === 1 ? '' : 's'}`;
  return `${hours} hr${hours === 1 ? '' : 's'} ${minutes} min`;
}

export function RecommendedRouteBanner({
  recommendation,
  onInspectRoute,
}: RecommendedRouteBannerProps) {
  const { recommendation_status, recommended_route_id, informational_alternative_route_id } =
    recommendation;

  if (recommendation_status === 'recommended' && recommended_route_id) {
    const route = recommendation.routes.find((r) => r.route_id === recommended_route_id);
    if (!route) return null;

    return (
      <section
        aria-label="Recommended route"
        className="bg-emerald-50 border border-emerald-300 rounded-lg p-4 space-y-3"
      >
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div className="flex items-start gap-2.5 min-w-0">
            <CheckCircle2 className="h-5 w-5 text-emerald-700 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-emerald-800">
                Recommended Route
              </p>
              <h2 className="text-base font-semibold text-slate-900 truncate">
                Route {route.route_order}
                {route.summary_label ? ` — ${route.summary_label}` : ''}
              </h2>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <RiskLevelBadge level={route.highest_risk ?? 'unavailable'} prefix="Highest" />
            <button
              type="button"
              onClick={() => onInspectRoute(route.route_id)}
              className="px-2.5 py-1 text-xs font-medium text-emerald-900 bg-white border border-emerald-300 rounded-md hover:bg-emerald-100 transition-colors whitespace-nowrap"
            >
              Highlight on map
            </button>
          </div>
        </div>

        <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-emerald-200/80 text-xs">
          <div>
            <dt className="text-emerald-900/75">Distance</dt>
            <dd className="font-mono font-semibold text-slate-900 tabular-nums">
              {route.distance_text || (route.distance_miles !== null ? `${route.distance_miles.toFixed(1)} mi` : 'N/A')}
            </dd>
          </div>
          <div>
            <dt className="text-emerald-900/75">Est. Travel Time</dt>
            <dd className="font-mono font-semibold text-slate-900 tabular-nums">
              {route.duration_text || formatDurationSeconds(route.duration_seconds)}
            </dd>
          </div>
          <div>
            <dt className="text-emerald-900/75">Weather Coverage</dt>
            <dd className="font-mono font-semibold text-slate-900 tabular-nums">
              {route.coverage_percentage.toFixed(1)}%
              {route.partial_checkpoints > 0 && (
                <span className="text-amber-800 font-normal block text-[10px]">
                  {route.partial_checkpoints} partial
                </span>
              )}
            </dd>
          </div>
          <div>
            <dt className="text-emerald-900/75">Severe / No Travel</dt>
            <dd className="font-mono font-semibold text-slate-900 tabular-nums">
              {route.severe_miles.toFixed(1)} / {route.no_travel_miles.toFixed(1)} mi
            </dd>
          </div>
        </dl>

        <p className="text-xs text-slate-800 leading-relaxed">{recommendation.explanation}</p>
      </section>
    );
  }

  if (recommendation_status === 'no_safe_route') {
    const infoRoute = informational_alternative_route_id
      ? recommendation.routes.find((r) => r.route_id === informational_alternative_route_id)
      : null;

    return (
      <section
        role="alert"
        aria-label="No safe route available"
        className="bg-red-50 border border-red-300 rounded-lg p-4 space-y-3"
      >
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div className="flex items-start gap-2.5 min-w-0">
            <AlertOctagon className="h-5 w-5 text-red-700 shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-red-800">
                No Safe Route Available
              </p>
              <h2 className="text-sm font-semibold text-red-950">
                Every eligible route contains No Travel weather exposure
              </h2>
            </div>
          </div>

          {infoRoute && (
            <button
              type="button"
              onClick={() => onInspectRoute(infoRoute.route_id)}
              className="px-2.5 py-1 text-xs font-medium text-red-900 bg-white border border-red-300 rounded-md hover:bg-red-100 transition-colors whitespace-nowrap shrink-0"
            >
              Inspect Route {infoRoute.route_order} (Not safe)
            </button>
          )}
        </div>

        <p className="text-xs text-red-900 leading-relaxed">{recommendation.explanation}</p>

        {infoRoute && (
          <div className="text-[11px] text-red-900/90 pt-2 border-t border-red-200 flex flex-wrap gap-x-4 gap-y-1 font-mono tabular-nums">
            <span>Informational only: Route {infoRoute.route_order}</span>
            <span>No Travel: {infoRoute.no_travel_miles.toFixed(1)} mi</span>
            <span>Severe: {infoRoute.severe_miles.toFixed(1)} mi</span>
            <span>Coverage: {infoRoute.coverage_percentage.toFixed(1)}%</span>
          </div>
        )}
      </section>
    );
  }

  if (recommendation_status === 'insufficient_weather_data') {
    return (
      <section
        role="status"
        aria-label="Insufficient weather coverage"
        className="bg-amber-50 border border-amber-300 rounded-lg p-4 space-y-2"
      >
        <div className="flex items-start gap-2.5">
          <AlertTriangle className="h-5 w-5 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="space-y-1">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-amber-800">
              Insufficient Weather Data
            </p>
            <h2 className="text-sm font-semibold text-amber-950">
              No route meets the {recommendation.min_coverage_threshold_percent}% weather coverage threshold
            </h2>
            <p className="text-xs text-amber-900 leading-relaxed">{recommendation.explanation}</p>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section
      role="status"
      aria-label="Recommendation unavailable"
      className="bg-slate-100 border border-slate-300 rounded-lg p-4 flex items-start gap-2.5"
    >
      <HelpCircle className="h-5 w-5 text-slate-600 shrink-0 mt-0.5" aria-hidden="true" />
      <div className="space-y-1">
        <p className="text-sm font-semibold text-slate-900">Recommendation Unavailable</p>
        <p className="text-xs text-slate-700 leading-relaxed">{recommendation.explanation}</p>
      </div>
    </section>
  );
}
