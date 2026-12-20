import type { RiskDisplayLevel } from '@/src/types/risk';

interface RiskLevelBadgeProps {
  level: RiskDisplayLevel;
  prefix?: string;
}

const RISK_META: Record<RiskDisplayLevel, { label: string; classes: string; dot: string }> = {
  low: {
    label: 'Low',
    classes: 'bg-green-50 text-green-800 border-green-200',
    dot: 'bg-green-600',
  },
  moderate: {
    label: 'Moderate',
    classes: 'bg-yellow-50 text-yellow-900 border-yellow-300',
    dot: 'bg-yellow-500',
  },
  high: {
    label: 'High',
    classes: 'bg-orange-950/50 text-orange-200 border-orange-700/70',
    dot: 'bg-orange-500',
  },
  severe: {
    label: 'Severe',
    classes: 'bg-red-950/50 text-red-300 border-red-700/70',
    dot: 'bg-red-600',
  },
  no_travel: {
    label: 'No Travel',
    classes: 'bg-red-900 text-white border-red-950',
    dot: 'bg-red-200',
  },
  unavailable: {
    label: 'Unavailable',
    classes: 'bg-zinc-900 text-zinc-300 border-zinc-700',
    dot: 'bg-slate-400',
  },
};

export function RiskLevelBadge({ level, prefix }: RiskLevelBadgeProps) {
  const meta = RISK_META[level];
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2 py-0.5 text-[11px] font-semibold rounded border whitespace-nowrap ${meta.classes}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full shrink-0 ${meta.dot}`} aria-hidden="true" />
      <span>{prefix ? `${prefix}: ${meta.label}` : meta.label}</span>
    </span>
  );
}

export const RISK_LEGEND_ITEMS: ReadonlyArray<{ level: RiskDisplayLevel; label: string; swatch: string }> = [
  { level: 'low', label: 'Low', swatch: 'bg-green-600' },
  { level: 'moderate', label: 'Moderate', swatch: 'bg-yellow-500' },
  { level: 'high', label: 'High', swatch: 'bg-orange-500' },
  { level: 'severe', label: 'Severe', swatch: 'bg-red-600' },
  { level: 'no_travel', label: 'No Travel', swatch: 'bg-red-900' },
  { level: 'unavailable', label: 'Unavailable', swatch: 'bg-slate-400' },
];
