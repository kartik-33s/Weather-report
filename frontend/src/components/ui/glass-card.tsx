import * as React from 'react';
import {
  AlertTriangle,
  Check,
  ChevronRight,
  CloudRain,
  Compass,
  ShieldAlert,
  ShieldCheck,
  Truck,
  Wind,
  X,
} from 'lucide-react';

export interface GlassCardStat {
  label: string;
  value: string;
}

export interface GlassCardSection {
  title: string;
  badge?: string;
  badgeTone?: 'emerald' | 'amber' | 'orange' | 'red' | 'slate';
  body?: string;
  metrics?: GlassCardStat[];
}

export interface GlassCardProps extends React.HTMLAttributes<HTMLDivElement> {
  title?: string;
  subtitle?: string;
  statusLabel?: string;
  statusTone?: 'emerald' | 'red' | 'blue' | 'slate';
  stats?: GlassCardStat[];
  sections?: GlassCardSection[];
  primaryActionLabel?: string;
  onPrimaryAction?: () => void;
  onClose?: () => void;
  emblem?: 'recommended' | 'warning' | 'route';
}

const STATUS_BADGE_CLASSES: Record<NonNullable<GlassCardProps['statusTone']>, string> = {
  emerald: 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/35',
  red: 'bg-red-500/20 text-red-200 border border-red-400/35',
  blue: 'bg-blue-500/20 text-blue-200 border border-blue-400/35',
  slate: 'bg-white/10 text-zinc-200 border border-white/20',
};

const SECTION_BADGE_CLASSES: Record<NonNullable<GlassCardSection['badgeTone']>, string> = {
  emerald: 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/30',
  amber: 'bg-amber-500/20 text-amber-200 border border-amber-400/30',
  orange: 'bg-orange-500/20 text-orange-200 border border-orange-400/30',
  red: 'bg-red-500/20 text-red-200 border border-red-400/30',
  slate: 'bg-white/10 text-zinc-200 border border-white/20',
};

const GlassCard = React.forwardRef<HTMLDivElement, GlassCardProps>(
  (
    {
      className = '',
      title = 'Route Details',
      subtitle = 'Weather-aware corridor overview',
      statusLabel,
      statusTone = 'slate',
      stats = [],
      sections = [],
      primaryActionLabel,
      onPrimaryAction,
      onClose,
      emblem = 'route',
      ...props
    },
    ref,
  ) => {
    const EmblemIcon =
      emblem === 'recommended'
        ? ShieldCheck
        : emblem === 'warning'
          ? ShieldAlert
          : Truck;

    const accentRingClass =
      statusTone === 'emerald'
        ? 'bg-emerald-400/12'
        : statusTone === 'red'
          ? 'bg-red-400/12'
          : statusTone === 'blue'
            ? 'bg-blue-400/12'
            : 'bg-white/10';

    return (
      <div
        ref={ref}
        className={`group relative w-full max-w-[430px] [perspective:1200px] ${className}`}
        {...props}
      >
        <div className="relative overflow-hidden rounded-[40px] bg-gradient-to-br from-zinc-900 via-zinc-950 to-black shadow-[0_32px_70px_-20px_rgba(0,0,0,0.65)] ring-1 ring-white/15 transition-transform duration-500 ease-out group-hover:[transform:rotate3d(1,1,0,4deg)]">
          {/* Frosted Glass Inner Pane */}
          <div className="pointer-events-none absolute inset-2.5 rounded-[34px] border border-white/15 bg-gradient-to-b from-white/[0.14] via-white/[0.06] to-white/[0.03]" />

          {/* Signature Layered Concentric Glass Circles (top-right) */}
          <div className="pointer-events-none absolute top-0 right-0" aria-hidden="true">
            {[
              { size: '210px', pos: '-24px', delay: '0ms' },
              { size: '170px', pos: '-4px', delay: '80ms' },
              { size: '130px', pos: '16px', delay: '160ms' },
              { size: '92px', pos: '35px', delay: '240ms' },
            ].map((circle, idx) => (
              <div
                key={idx}
                className={`absolute aspect-square rounded-full ${accentRingClass} shadow-[rgba(0,0,0,0.22)_-8px_10px_20px_0px] transition-transform duration-500 ease-out group-hover:scale-105`}
                style={{
                  width: circle.size,
                  top: circle.pos,
                  right: circle.pos,
                  transitionDelay: circle.delay,
                }}
              />
            ))}

            {/* Signature White Floating Emblem Circle */}
            <div
              className="absolute grid h-[52px] w-[52px] place-content-center rounded-full bg-white shadow-[0_12px_28px_-8px_rgba(0,0,0,0.5)] transition-transform duration-500 ease-out group-hover:scale-110"
              style={{ top: '26px', right: '26px' }}
            >
              <EmblemIcon className="h-5 w-5 text-zinc-950" aria-hidden="true" />
            </div>
          </div>

          {/* Razor-sharp foreground content */}
          <div className="relative z-10 flex flex-col gap-4 p-7 sm:p-8 text-white">
            {/* Header */}
            <div className="pr-16 space-y-2">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-2xl font-black tracking-tight text-white">{title}</h2>
                {statusLabel && (
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${STATUS_BADGE_CLASSES[statusTone]}`}
                  >
                    {statusTone === 'emerald' && <Check className="h-3 w-3" aria-hidden="true" />}
                    {statusTone === 'red' && <AlertTriangle className="h-3 w-3" aria-hidden="true" />}
                    <span>{statusLabel}</span>
                  </span>
                )}
              </div>
              <p className="text-xs leading-relaxed text-zinc-300 line-clamp-2">{subtitle}</p>
            </div>

            {/* Key Route Metrics */}
            {stats.length > 0 && (
              <div className="grid grid-cols-3 gap-2 rounded-2xl border border-white/15 bg-black/35 p-3">
                {stats.map((stat) => (
                  <div key={stat.label} className="min-w-0">
                    <span className="block text-[10px] font-medium uppercase tracking-wider text-zinc-400">
                      {stat.label}
                    </span>
                    <span className="mt-0.5 block font-mono text-sm font-semibold text-white truncate tabular-nums">
                      {stat.value}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {/* Detail Sections (Weather & Risk) */}
            {sections.length > 0 && (
              <div className="space-y-2.5 max-h-[42vh] overflow-y-auto pr-0.5">
                {sections.map((section) => (
                  <div
                    key={section.title}
                    className="rounded-2xl border border-white/12 bg-white/[0.06] p-3.5 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-xs font-semibold text-white">{section.title}</span>
                      {section.badge && (
                        <span
                          className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold ${SECTION_BADGE_CLASSES[section.badgeTone ?? 'slate']}`}
                        >
                          {section.badge}
                        </span>
                      )}
                    </div>
                    {section.body && (
                      <p className="text-[11.5px] leading-relaxed text-zinc-300">{section.body}</p>
                    )}
                    {section.metrics && section.metrics.length > 0 && (
                      <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 pt-1 border-t border-white/10">
                        {section.metrics.map((m) => (
                          <div key={m.label} className="flex items-center justify-between gap-2 text-[11px]">
                            <span className="text-zinc-400 truncate">{m.label}</span>
                            <span className="font-mono font-semibold text-white tabular-nums whitespace-nowrap">
                              {m.value}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* Signature Bottom Action Row */}
            <div className="flex items-center justify-between gap-3 pt-1">
              <div className="flex items-center gap-2">
                {[
                  { Icon: Compass, label: 'Route corridor' },
                  { Icon: Wind, label: 'Wind risk check' },
                  { Icon: CloudRain, label: 'Precipitation check' },
                ].map(({ Icon, label }, idx) => (
                  <span
                    key={label}
                    title={label}
                    className="grid h-8 w-8 place-content-center rounded-full bg-white text-zinc-950 shadow-[0_6px_14px_-4px_rgba(0,0,0,0.5)] transition-transform duration-200 hover:-translate-y-0.5"
                    style={{ transitionDelay: `${idx * 40}ms` }}
                  >
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </span>
                ))}
              </div>

              <div className="flex items-center gap-2">
                {onPrimaryAction && primaryActionLabel && (
                  <button
                    type="button"
                    onClick={onPrimaryAction}
                    className="inline-flex items-center gap-1 rounded-full bg-white px-3.5 py-2 text-xs font-bold text-zinc-950 hover:bg-zinc-200 transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                  >
                    <span>{primaryActionLabel}</span>
                    <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
                {onClose && (
                  <button
                    type="button"
                    onClick={onClose}
                    aria-label="Close route details"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-white/25 bg-white/10 text-white hover:bg-white/20 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  },
);

GlassCard.displayName = 'GlassCard';

export default GlassCard;
