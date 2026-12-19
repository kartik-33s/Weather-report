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
  emerald: 'bg-emerald-950/75 text-emerald-100 border border-emerald-400/45',
  amber: 'bg-amber-950/75 text-amber-100 border border-amber-400/45',
  orange: 'bg-orange-950/75 text-orange-100 border border-orange-400/45',
  red: 'bg-red-950/80 text-red-100 border border-red-400/45',
  slate: 'bg-black/55 text-white border border-white/20',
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
  const [tilt, setTilt] = React.useState<{
    active: boolean;
    rx: number;
    ry: number;
    px: number;
    py: number;
    gx: number;
    gy: number;
  }>({ active: false, rx: 0, ry: 0, px: 0, py: 0, gx: 50, gy: 50 });

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!cardRef.current) return;

    const { left, top, width, height } = cardRef.current.getBoundingClientRect();
    const relX = (e.clientX - left) / width; // 0..1
    const relY = (e.clientY - top) / height; // 0..1
    const centeredX = relX * 2 - 1; // -1..1
    const centeredY = relY * 2 - 1; // -1..1

    setTilt({
      active: true,
      rx: centeredY * -7,
      ry: centeredX * 7,
      px: centeredX * 6,
      py: centeredY * 6,
      gx: relX * 100,
      gy: relY * 100,
    });
  };

  const handleMouseLeave = () => {
    setTilt({ active: false, rx: 0, ry: 0, px: 0, py: 0, gx: 50, gy: 50 });
  };

  const dotCount = Math.max(1, Math.min(totalDots, 8));
  const clampedActiveDot = Math.max(0, Math.min(activeDotIndex, dotCount - 1));

  const cardTransform = tilt.active
    ? `perspective(1000px) rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg)`
    : undefined;

  const contentTransform = tilt.active
    ? `translate3d(${tilt.px}px, ${tilt.py}px, 0)`
    : undefined;

  return (
    <div
      ref={cardRef}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      style={{
        transform: cardTransform,
        transition: tilt.active ? 'transform 0.08s ease-out' : 'transform 0.4s ease-out',
        ...styleProp,
      }}
      className={cn(
        'group relative w-full max-w-[340px] aspect-[9/12] overflow-hidden rounded-3xl shadow-xl ring-1 ring-black/10 select-none bg-slate-800',
        className,
      )}
      {...props}
    >
      {/* Background Photo Layer — pinned at z-0 so it is always visible and sharp */}
      <img
        src={imageUrl}
        alt={title}
        referrerPolicy="no-referrer"
        className={cn(
          'absolute inset-0 z-0 h-full w-full object-cover transition-transform duration-500 ease-out',
          tilt.active ? 'scale-108' : 'scale-100',
        )}
      />

      {/* Contrast Gradient Scrim */}
      <div className="pointer-events-none absolute inset-0 z-[1] bg-gradient-to-t from-black/80 via-black/20 to-black/45" />

      {/* Subtle Pointer Sheen */}
      <div
        className="pointer-events-none absolute inset-0 z-[2] transition-opacity duration-300"
        style={{
          opacity: tilt.active ? 0.28 : 0,
          background: `radial-gradient(circle at ${tilt.gx}% ${tilt.gy}%, rgba(255,255,255,0.55) 0%, rgba(255,255,255,0) 60%)`,
        }}
      />

      {/* Razor-Sharp Foreground Content Layer */}
      <div
        style={{
          transform: contentTransform,
          transition: tilt.active ? 'transform 0.08s ease-out' : 'transform 0.4s ease-out',
        }}
        className="relative z-10 h-full w-full p-4 flex flex-col gap-3"
      >
        {/* Glassmorphism Header */}
        <div className="flex items-start justify-between gap-2.5 rounded-xl border border-white/20 bg-black/30 p-3.5 backdrop-blur-md">
          <div className="flex flex-col min-w-0">
            <h3 className="text-lg font-semibold leading-tight text-white truncate">{title}</h3>
            <p className="mt-0.5 text-[11px] leading-snug text-white/80 line-clamp-2">{description}</p>
          </div>
          {logoIcon ? (
            <div className="shrink-0 h-8 w-8 rounded-lg bg-white/15 border border-white/25 text-white flex items-center justify-center">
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
            <div className="grid grid-cols-2 gap-2.5 rounded-xl border border-white/20 bg-black/50 p-3 backdrop-blur-md">
              {metaItems.slice(0, 4).map((item) => (
                <div key={item.label} className="min-w-0">
                  <span className="block text-[10px] uppercase tracking-wider text-white/65">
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
                  index === clampedActiveDot ? 'w-4 bg-white' : 'w-1.5 bg-white/40',
                )}
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
