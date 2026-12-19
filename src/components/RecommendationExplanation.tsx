import { Info } from 'lucide-react';
import type { RecommendationData } from '@/src/types/recommendations';

interface RecommendationExplanationProps {
  recommendation: RecommendationData;
}

const CRITERION_LABELS: Record<string, string> = {
  no_travel_exposure: 'No Travel exposure',
  severe_risk_exposure: 'Severe-risk exposure',
  high_risk_exposure: 'High-risk exposure',
  average_assessed_risk: 'Average assessed risk',
  travel_duration: 'Estimated travel time',
  weather_data_coverage: 'Weather data coverage',
  route_order_tiebreak: 'Route order tie-breaker',
  only_eligible_route: 'Only eligible route',
};

export function RecommendationExplanation({ recommendation }: RecommendationExplanationProps) {
  const winningId =
    recommendation.recommended_route_id ?? recommendation.informational_alternative_route_id;
  const nonWinningRoutes = recommendation.routes.filter((r) => r.route_id !== winningId);
  const decidingLabel = recommendation.deciding_criterion
    ? CRITERION_LABELS[recommendation.deciding_criterion] ?? recommendation.deciding_criterion
    : null;

  return (
    <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-3 text-xs">
      <div className="flex items-start gap-2">
        <Info className="h-4 w-4 text-slate-500 shrink-0 mt-0.5" aria-hidden="true" />
        <div className="space-y-1.5 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="font-semibold text-slate-900">Why this outcome was determined</h3>
            {decidingLabel && (
              <span className="text-[10px] font-medium text-slate-700 bg-white border border-slate-200 px-2 py-0.5 rounded">
                Deciding criterion: {decidingLabel}
              </span>
            )}
          </div>
          <p className="text-slate-700 leading-relaxed">{recommendation.explanation}</p>
        </div>
      </div>

      {nonWinningRoutes.length > 0 && (
        <div className="pt-2 border-t border-slate-200 space-y-1.5">
          <p className="text-[11px] font-semibold text-slate-700">Other routes</p>
          <ul className="space-y-1 text-[11px] text-slate-600">
            {nonWinningRoutes.map((route) => (
              <li key={route.route_id} className="leading-snug">
                <span className="font-semibold text-slate-800">Route {route.route_order}:</span>{' '}
                {route.comparison_note ??
                  route.eligibility_reasons[0] ??
                  'Did not outrank the selected route.'}
              </li>
            ))}
          </ul>
        </div>
      )}

      <p className="text-[10px] text-slate-500 pt-1 border-t border-slate-200/70">
        {recommendation.disclaimer}
      </p>
    </div>
  );
}
