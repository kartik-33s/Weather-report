import type { RouteEligibilityStatus } from '@/src/types/recommendations';

interface RouteEligibilityBadgeProps {
  status: RouteEligibilityStatus;
}

const ELIGIBILITY_META: Record<RouteEligibilityStatus, { label: string; classes: string }> = {
  eligible: {
    label: 'Eligible',
    classes: 'bg-emerald-950/50 text-emerald-300 border-emerald-800/70',
  },
  ineligible: {
    label: 'Ineligible (No Travel)',
    classes: 'bg-red-950/50 text-red-300 border-red-800/70',
  },
  insufficient_weather_data: {
    label: 'Insufficient Data (<80%)',
    classes: 'bg-amber-950/50 text-amber-200 border-amber-700/70',
  },
  invalid_route_data: {
    label: 'Unavailable',
    classes: 'bg-zinc-900 text-zinc-300 border-zinc-700',
  },
};

export function RouteEligibilityBadge({ status }: RouteEligibilityBadgeProps) {
  const meta = ELIGIBILITY_META[status];
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 text-[10px] font-semibold rounded border whitespace-nowrap ${meta.classes}`}
    >
      {meta.label}
    </span>
  );
}
