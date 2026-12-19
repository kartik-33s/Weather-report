import type { RouteEligibilityStatus } from '@/src/types/recommendations';

interface RouteEligibilityBadgeProps {
  status: RouteEligibilityStatus;
}

const ELIGIBILITY_META: Record<RouteEligibilityStatus, { label: string; classes: string }> = {
  eligible: {
    label: 'Eligible',
    classes: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
  ineligible: {
    label: 'Ineligible (No Travel)',
    classes: 'bg-red-50 text-red-800 border-red-200',
  },
  insufficient_weather_data: {
    label: 'Insufficient Data (<80%)',
    classes: 'bg-amber-50 text-amber-900 border-amber-300',
  },
  invalid_route_data: {
    label: 'Unavailable',
    classes: 'bg-slate-100 text-slate-700 border-slate-300',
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
