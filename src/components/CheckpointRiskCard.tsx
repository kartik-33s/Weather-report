import { RiskLevelBadge } from '@/src/components/RiskLevelBadge';
import type { CheckpointRiskResult } from '@/src/types/risk';

interface CheckpointRiskCardProps {
  result: CheckpointRiskResult;
}

export function CheckpointRiskCard({ result }: CheckpointRiskCardProps) {
  const displayLevel = result.final_risk ?? 'unavailable';

  return (
    <div className="bg-zinc-900 border border-zinc-800 rounded-md p-3 space-y-2 text-xs">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          <span className="font-semibold text-zinc-50">Checkpoint Risk</span>
          {result.risk_status === 'partial' && (
            <span className="text-[10px] font-medium uppercase tracking-wide text-amber-300 bg-amber-900/60 border border-amber-800/70 px-1.5 py-0.5 rounded">
              Partial data
            </span>
          )}
        </div>
        <RiskLevelBadge level={displayLevel} />
      </div>

      {result.reasons.length > 0 && (
        <ul className="space-y-1 text-[11px] text-zinc-300 list-disc pl-4">
          {result.reasons.map((reason, idx) => (
            <li key={`${result.checkpoint_id}-reason-${idx}`} className="leading-snug">
              {reason}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
