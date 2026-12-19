import * as React from 'react';

function cn(...classes: Array<string | false | null | undefined>) {
  return classes.filter(Boolean).join(' ');
}

export interface CardMetaItem {
  label: string;
  value: string;
}

export interface InteractiveProductCardProps extends React.HTMLAttributes<HTMLDivElement> {
  imageUrl: string;
  logoUrl?: string;
  logoIcon?: React.ReactNode;
  title: string;
  description: string;
  price: string;
  pillTone?: 'emerald' | 'amber' | 'orange' | 'red' | 'slate';
  metaItems?: CardMetaItem[];
  activeDotIndex?: number;
  totalDots?: number;
}

const PILL_TONE_CLASSES: Record<NonNullable<InteractiveProductCardProps['pillTone']>, string> = {
  emerald: 'bg-emerald-950/75 text-emerald-100 border border-emerald-400/40',
  amber: 'bg-amber-950/75 text-amber-100 border border-amber-400/40',
  orange: 'bg-orange-950/75 text-orange-100 border border-orange-400/40',
  red: 'bg-red-950/80 text-red-100 border border-red-400/45',
  slate: 'bg-black/50 text-white border border-white/15',
};

export function InteractiveProductCard({
  className,
  imageUrl,
  logoUrl,
  logoIcon,
  title,
  description,
  price,
  pillTone = 'slate',
  metaItems,
  activeDotIndex = 0,
  totalDots = 4,
  style: styleProp,
  ...props
}: InteractiveProductCardProps) {
  const cardRef = React.useRef<HTMLDivElement>(null);
  const [tiltStyle, setTiltStyle] = React.useState<React.CSSProperties>({});

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!cardRef.current) return;

    const { left, top, width, height } = cardRef.current.getBoundingClientRect();
    const x = e.clientX - left;
    const y = e.clientY - top;

    const rotateX = ((y - height / 2) / (height / 2)) * -8;
    const rotateY = ((x - width / 2) / (width / 2)) * 8;

    setTiltStyle({
      transform: `perspective(1000px) rotateX(${rotateX}deg) rotateY(${rotateY}deg) scale3d(1.03, 1.03, 1.03)`,
      transition: 'transform 0.1s ease-out',
    });
  };

  const handleMouseLeave = () => {
    setTiltStyle({
      transform: 'perspective(1000px) rotateX(0deg) rotateY(0deg) scale3d(1, 1, 1)',
      transition: 'transform 0.4s ease-in-out',
    });
  };

  const dotCount = Math.max(1, Math.min(totalDots, 8));
  const clampedActiveDot = Math.max(0, Math.min(activeDotIndex, dotCount - 1));

  return (
    <div
      ref={cardRef}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      style={{
        transformStyle: 'preserve-3d',
        ...styleProp,
        ...tiltStyle,
      }}
      className={cn(
        'group relative w-full max-w-[340px] aspect-[9/12] rounded-3xl bg-slate-900 shadow-lg select-none',
        className,
      )}
      {...props}
    >
      {/* Clipped background layer so scaled image stays inside rounded corners */}
      <div
        className="absolute inset-0 overflow-hidden rounded-3xl"
        style={{ transform: 'translateZ(-10px)' }}
      >
        <img
          src={imageUrl}
          alt={title}
          referrerPolicy="no-referrer"
          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-110"
          style={{ transform: 'scale(1.08)' }}
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/30 to-black/35" />
      </div>

      {/* Main 3D floating content */}
      <div
        className="absolute inset-0 p-4 flex flex-col gap-3"
        style={{ transform: 'translateZ(32px)' }}
      >
        {/* Glassmorphism Header */}
        <div className="flex items-start justify-between gap-2.5 rounded-xl border border-white/15 bg-white/10 p-3.5 backdrop-blur-md">
          <div className="flex flex-col min-w-0">
            <h3 className="text-lg font-semibold leading-tight text-white truncate">{title}</h3>
            <p className="mt-0.5 text-[11px] leading-snug text-white/75 line-clamp-2">{description}</p>
          </div>
          {logoIcon ? (
            <div className="shrink-0 h-8 w-8 rounded-lg bg-white/15 border border-white/20 text-white flex items-center justify-center">
              {logoIcon}
            </div>
          ) : logoUrl ? (
            <img src={logoUrl} alt="Checkpoint icon" referrerPolicy="no-referrer" className="h-5 w-auto shrink-0" />
          ) : null}
        </div>

        {/* Highlight Pill Badge */}
        <div className="self-start">
          <div
            className={cn(
              'inline-flex items-center rounded-full px-3.5 py-1.5 text-xs font-semibold backdrop-blur-sm whitespace-nowrap',
              PILL_TONE_CLASSES[pillTone],
            )}
          >
            {price}
          </div>
        </div>

        {/* Bottom Glass Metadata + Route Progress Dots */}
        <div className="mt-auto space-y-3">
          {metaItems && metaItems.length > 0 && (
            <div className="grid grid-cols-2 gap-2 rounded-xl border border-white/15 bg-black/45 p-3 backdrop-blur-md">
              {metaItems.slice(0, 4).map((item) => (
                <div key={item.label} className="min-w-0">
                  <span className="block text-[10px] uppercase tracking-wider text-white/60">
                    {item.label}
                  </span>
                  <span className="block text-xs font-mono font-semibold text-white truncate tabular-nums">
                    {item.value}
                  </span>
                </div>
              ))}
            </div>
          )}

          <div className="flex w-full justify-center gap-1.5 pb-0.5" aria-hidden="true">
            {Array.from({ length: dotCount }).map((_, index) => (
              <div
                key={index}
                className={cn(
                  'h-1.5 rounded-full transition-all',
                  index === clampedActiveDot ? 'w-4 bg-white' : 'w-1.5 bg-white/35',
                )}
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
