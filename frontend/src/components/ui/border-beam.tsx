import * as React from 'react';

export interface BorderBeamProps extends React.HTMLAttributes<HTMLDivElement> {
  /** Duration of one full beam orbit in seconds. Default 6. */
  duration?: number;
  /** Optional animation delay in seconds. Default 0. */
  delay?: number;
  /** Border thickness in pixels. Default 2. */
  borderWidth?: number;
  /** Leading beam color. */
  colorFrom?: string;
  /** Trailing beam color. */
  colorTo?: string;
  /** Static subtle base ring color underneath the moving beam. */
  trackColor?: string;
  /** Reverse spin direction. */
  reverse?: boolean;
}

export function BorderBeam({
  children,
  className = '',
  duration = 6,
  delay = 0,
  borderWidth = 2,
  colorFrom = '#1d4ed8',
  colorTo = '#38bdf8',
  trackColor = 'rgba(148, 163, 184, 0.28)',
  reverse = false,
  style,
  ...props
}: BorderBeamProps) {
  return (
    <div
      className={`relative overflow-hidden ${className}`}
      style={{
        padding: `${borderWidth}px`,
        backgroundColor: trackColor,
        ...style,
      }}
      {...props}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -inset-[100%] border-beam-spinner"
        style={{
          background: `conic-gradient(from 0deg, transparent 0deg, transparent 275deg, ${colorFrom} 325deg, ${colorTo} 352deg, transparent 360deg)`,
          animationDuration: `${duration}s`,
          animationDelay: `${delay}s`,
          animationDirection: reverse ? 'reverse' : 'normal',
        }}
      />
      <div className="relative z-10 h-full w-full rounded-[inherit]">
        {children}
      </div>
    </div>
  );
}
