import { CheckCircle2, Clock, WifiOff, XCircle } from 'lucide-react';
import type { ServiceConnectionStatus } from '@/src/types/health';

interface StatusIndicatorProps {
  status: ServiceConnectionStatus;
  labelOverride?: string;
}

const STATUS_META: Record<
  ServiceConnectionStatus,
  {
    defaultLabel: string;
    textClass: string;
    Icon: typeof CheckCircle2;
  }
> = {
  checking: {
    defaultLabel: 'Checking',
    textClass: 'text-amber-700',
    Icon: Clock,
  },
  connected: {
    defaultLabel: 'Connected',
    textClass: 'text-emerald-700',
    Icon: CheckCircle2,
  },
  disconnected: {
    defaultLabel: 'Disconnected',
    textClass: 'text-red-700',
    Icon: XCircle,
  },
  unreachable: {
    defaultLabel: 'Unreachable',
    textClass: 'text-red-700',
    Icon: WifiOff,
  },
};

export function StatusIndicator({ status, labelOverride }: StatusIndicatorProps) {
  const { defaultLabel, textClass, Icon } = STATUS_META[status];
  const label = labelOverride ?? defaultLabel;

  return (
    <span className={`inline-flex items-center gap-2 text-lg font-semibold ${textClass}`}>
      <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}
