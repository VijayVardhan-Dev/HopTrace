import type { ReactNode } from "react";

export type ExpressiveShapeName =
  | "soft-burst"
  | "cookie-7"
  | "clover-4"
  | "sunny"
  | "puffy-diamond"
  | "cookie-9"
  | "arch"
  | "slanted"
  | "gem"
  | "flower";

/**
 * Generates normalized SVG paths matching Google's Material 3 Expressive
 * 35-shape RoundedPolygon library in a 100×100 viewBox.
 */
function buildPolarShapePath(
  lobes: number,
  innerRadius: number,
  outerRadius: number,
  phase = 0,
  samples = 112,
  power = 0.85
): string {
  const pts: string[] = [];
  for (let i = 0; i < samples; i++) {
    const theta = (i / samples) * Math.PI * 2;
    const wave = 0.5 + 0.5 * Math.cos(lobes * (theta + phase));
    const r = innerRadius + (outerRadius - innerRadius) * Math.pow(wave, power);
    const x = 50 + r * Math.cos(theta);
    const y = 50 + r * Math.sin(theta);
    pts.push(`${i === 0 ? "M" : "L"}${x.toFixed(2)},${y.toFixed(2)}`);
  }
  return pts.join(" ") + " Z";
}

const SHAPE_PATHS: Record<ExpressiveShapeName, string> = {
  "soft-burst": buildPolarShapePath(10, 39, 48, 0, 110, 0.9),
  "cookie-7": buildPolarShapePath(7, 38, 48, -Math.PI / 2, 105, 0.78),
  "cookie-9": buildPolarShapePath(9, 40, 48, -Math.PI / 2, 108, 0.82),
  "clover-4": buildPolarShapePath(4, 29, 49, Math.PI / 4, 96, 0.72),
  sunny: buildPolarShapePath(8, 34, 48, 0, 104, 1.05),
  "puffy-diamond": buildPolarShapePath(4, 34, 48, 0, 96, 0.9),
  flower: buildPolarShapePath(12, 37, 48, 0, 120, 0.7),
  arch: "M 50,6 C 78,6 92,24 92,50 L 92,82 C 92,89 86,94 79,94 L 21,94 C 14,94 8,89 8,82 L 8,50 C 8,24 22,6 50,6 Z",
  slanted:
    "M 26,10 L 82,10 C 90,10 95,18 92,26 L 78,80 C 76,87 70,90 64,90 L 18,90 C 10,90 5,82 8,74 L 22,20 C 24,13 20,10 26,10 Z",
  gem: "M 50,6 L 86,34 C 92,39 93,47 89,54 L 68,87 C 64,92 57,94 50,94 C 43,94 36,92 32,87 L 11,54 C 7,47 8,39 14,34 Z",
};

interface ExpressiveShapeBadgeProps {
  shape: ExpressiveShapeName;
  size?: number;
  className?: string;
  children?: ReactNode;
  spinOnHover?: boolean;
}

export function ExpressiveShapeBadge({
  shape,
  size = 44,
  className = "",
  children,
  spinOnHover = true,
}: ExpressiveShapeBadgeProps) {
  return (
    <div
      className={`m3e-shape-badge ${spinOnHover ? "m3e-shape-badge--spin" : ""} ${className}`}
      style={{ width: size, height: size }}
    >
      <svg
        className="m3e-shape-svg"
        viewBox="0 0 100 100"
        aria-hidden="true"
        focusable="false"
      >
        <path d={SHAPE_PATHS[shape]} fill="currentColor" />
      </svg>
      <span className="m3e-shape-content">{children}</span>
    </div>
  );
}

/**
 * Material 3 Expressive Wavy Circular Progress Ring (inspired by the Breathing
 * screen in m3.material.io/blog/building-with-m3-expressive).
 */
export function ExpressiveWavyRing({
  value,
  size = 76,
  strokeWidth = 6,
  label = "Progress",
  children,
}: {
  value: number; // 0..1
  size?: number;
  strokeWidth?: number;
  label?: string;
  children?: ReactNode;
}) {
  const clamped = Math.max(0, Math.min(1, value));
  const samples = 96;
  const cx = 50;
  const cy = 50;
  const baseR = 40;
  const amp = 3.2;
  const waves = 10;

  // Build wavy arc path for active portion
  const activeCount = Math.max(2, Math.round(samples * clamped));
  const startAngle = -Math.PI / 2;
  const activePts: string[] = [];
  for (let i = 0; i <= activeCount; i++) {
    const t = i / samples;
    const angle = startAngle + t * Math.PI * 2;
    const r = baseR + Math.sin(waves * angle) * amp;
    const x = cx + r * Math.cos(angle);
    const y = cy + r * Math.sin(angle);
    activePts.push(`${i === 0 ? "M" : "L"}${x.toFixed(2)},${y.toFixed(2)}`);
  }

  // Smooth circular track behind remainder
  return (
    <div
      className="m3e-wavy-ring"
      style={{ width: size, height: size }}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(clamped * 100)}
    >
      <svg viewBox="0 0 100 100" className="m3e-wavy-ring-svg" aria-hidden="true">
        <circle
          cx={cx}
          cy={cy}
          r={baseR}
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          opacity={0.22}
        />
        <path
          d={activePts.join(" ")}
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          className="m3e-wavy-ring-active"
        />
      </svg>
      <div className="m3e-wavy-ring-center">{children}</div>
    </div>
  );
}

/**
 * Material 3 Expressive Morphing Loading Indicator
 */
export function ExpressiveLoadingIndicator({
  size = 48,
  contained = true,
  label = "Loading",
}: {
  size?: number;
  contained?: boolean;
  label?: string;
}) {
  return (
    <div
      className={`m3e-loader ${contained ? "m3e-loader--contained" : ""}`}
      style={{ width: size, height: size }}
      role="progressbar"
      aria-label={label}
    >
      <svg viewBox="0 0 100 100" className="m3e-loader-svg" aria-hidden="true">
        <path className="m3e-loader-path" fill="currentColor" />
      </svg>
    </div>
  );
}

/**
 * Material 3 Expressive Wavy Linear Progress Indicator
 */
export function ExpressiveWavyProgress({
  value = 0,
  indeterminate = false,
  tone = "primary",
  height = 10,
  label = "Progress",
}: {
  value?: number;
  indeterminate?: boolean;
  tone?: "primary" | "error" | "warning" | "success" | "tertiary";
  height?: number;
  label?: string;
}) {
  const clamped = Math.max(0, Math.min(1, value));
  const wavePath =
    "M 0 5 Q 10 0, 20 5 T 40 5 T 60 5 T 80 5 T 100 5 T 120 5 T 140 5 T 160 5 T 180 5 T 200 5 T 220 5 T 240 5 T 260 5 T 280 5 T 300 5 T 320 5 T 340 5 T 360 5 T 380 5 T 400 5";

  return (
    <div
      className={`m3e-wavy m3e-wavy--${tone} ${indeterminate ? "m3e-wavy--indeterminate" : ""}`}
      style={{ height }}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={indeterminate ? undefined : Math.round(clamped * 100)}
    >
      <div className="m3e-wavy-track" />
      <div
        className="m3e-wavy-active"
        style={indeterminate ? undefined : { width: `${clamped * 100}%` }}
      >
        <svg
          className="m3e-wavy-svg"
          viewBox="0 0 200 10"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <path
            d={wavePath}
            fill="none"
            stroke="currentColor"
            strokeWidth="3.2"
            strokeLinecap="round"
          />
        </svg>
      </div>
    </div>
  );
}

const AMBIENT_SHAPES: readonly {
  shape: ExpressiveShapeName;
  className: string;
}[] = [
  { shape: "soft-burst", className: "ht-ambient-shape ht-ambient-1" },
  { shape: "cookie-9", className: "ht-ambient-shape ht-ambient-2" },
  { shape: "clover-4", className: "ht-ambient-shape ht-ambient-3" },
  { shape: "sunny", className: "ht-ambient-shape ht-ambient-4" },
  { shape: "cookie-7", className: "ht-ambient-shape ht-ambient-5" },
  { shape: "slanted", className: "ht-ambient-shape ht-ambient-6" },
];

export function AmbientM3Background() {
  return (
    <div className="ht-ambient-bg" aria-hidden="true">
      {AMBIENT_SHAPES.map((item, idx) => (
        <svg key={idx} viewBox="0 0 100 100" className={item.className}>
          <path d={SHAPE_PATHS[item.shape]} fill="currentColor" />
        </svg>
      ))}
    </div>
  );
}
