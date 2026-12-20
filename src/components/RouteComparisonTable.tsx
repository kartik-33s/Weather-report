import { CheckCircle2 } from 'lucide-react';
import { RouteEligibilityBadge } from '@/src/components/RouteEligibilityBadge';
import type { RecommendationData } from '@/src/types/recommendations';

interface RouteComparisonTableProps {
  recommendation: RecommendationData;
  selectedRouteId: string | null;
  onSelectRoute: (routeId: string) => void;
}

function formatDuration(seconds: number | null): string {
  if (seconds === null || seconds <= 0) return 'N/A';
  const mins = Math.round(seconds / 60);
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h === 0) return `${m} min`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

export function RouteComparisonTable({
  recommendation,
  selectedRouteId,
  onSelectRoute,
}: RouteComparisonTableProps) {
  return (
    <section
      aria-label="Route comparison matrix"
      className="bg-zinc-950 border border-zinc-800 rounded-lg overflow-hidden"
    >
      <div className="px-4 py-3 border-b border-zinc-800/80 flex items-center justify-between gap-2 flex-wrap">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-zinc-300">
          Route Risk Comparison (est. exposure miles)
        </h3>
        <span className="text-[11px] text-zinc-400">
          Priority: No Travel → Severe → High → Avg Risk → Time → Coverage
        </span>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="bg-zinc-900 border-b border-zinc-800 text-[11px] text-zinc-400">
              <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Route</th>
              <th className="py-2.5 px-2.5 font-semibold whitespace-nowrap">Eligibility</th>
              <th className="py-2.5 px-2 font-semibold text-right whitespace-nowrap">Low</th>
              <th className="py-2.5 px-2 font-semibold text-right whitespace-nowrap">Mod</th>
              <th className="py-2.5 px-2 font-semibold text-right whitespace-nowrap">High</th>
              <th className="py-2.5 px-2 font-semibold text-right whitespace-nowrap">Severe</th>
              <th className="py-2.5 px-2 font-semibold text-right whitespace-nowrap">No Travel</th>
              <th className="py-2.5 px-2 font-semibold text-right whitespace-nowrap">Unavail</th>
              <th className="py-2.5 px-2.5 font-semibold text-right whitespace-nowrap">Avg Risk</th>
              <th className="py-2.5 px-2.5 font-semibold text-right whitespace-nowrap">Coverage</th>
              <th className="py-2.5 px-3 font-semibold text-right whitespace-nowrap">Duration</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-800/80">
            {recommendation.routes.map((route) => {
              const isRecommended = route.route_id === recommendation.recommended_route_id;
              const isInfoAlt = route.route_id === recommendation.informational_alternative_route_id;
              const isSelected = route.route_id === selectedRouteId;

              return (
                <tr
                  key={route.route_id}
                  onClick={() => onSelectRoute(route.route_id)}
                  className={`cursor-pointer transition-colors ${
                    isRecommended
                      ? 'bg-emerald-950/50/60 hover:bg-emerald-950/50'
                      : isSelected
                        ? 'bg-blue-950/40 hover:bg-blue-950/60'
                        : 'hover:bg-zinc-900'
                  }`}
                >
                  <td className="py-2.5 px-3 whitespace-nowrap">
                    <div className="flex items-center gap-1.5">
                      <span className="font-semibold text-zinc-50">Route {route.route_order}</span>
                      {isRecommended && (
                        <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-emerald-300">
                          <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                          <span>Rec.</span>
                        </span>
                      )}
                      {isInfoAlt && !isRecommended && (
                        <span className="text-[10px] font-medium text-red-300">Info only</span>
                      )}
                    </div>
                  </td>
                  <td className="py-2.5 px-2.5 whitespace-nowrap">
                    <RouteEligibilityBadge status={route.eligibility} />
                  </td>
                  <td className="py-2.5 px-2 text-right font-mono tabular-nums text-green-800">
                    {route.low_miles.toFixed(1)}
                  </td>
                  <td className="py-2.5 px-2 text-right font-mono tabular-nums text-yellow-900">
                    {route.moderate_miles.toFixed(1)}
                  </td>
                  <td className="py-2.5 px-2 text-right font-mono tabular-nums text-orange-200">
                    {route.high_miles.toFixed(1)}
                  </td>
                  <td className="py-2.5 px-2 text-right font-mono tabular-nums text-red-400 font-semibold">
                    {route.severe_miles.toFixed(1)}
                  </td>
                  <td className="py-2.5 px-2 text-right font-mono tabular-nums text-red-300 font-semibold">
                    {route.no_travel_miles.toFixed(1)}
                  </td>
                  <td className="py-2.5 px-2 text-right font-mono tabular-nums text-zinc-400">
                    {route.unavailable_miles.toFixed(1)}
                  </td>
                  <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-zinc-50">
                    {route.average_assessed_risk !== null
                      ? route.average_assessed_risk.toFixed(2)
                      : 'N/A'}
                  </td>
                  <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-zinc-50">
                    {route.coverage_percentage.toFixed(1)}%
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-zinc-50 whitespace-nowrap">
                    {route.duration_text || formatDuration(route.duration_seconds)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
