import { memo, useMemo } from "react";
import {
  Bar,
  BarChart,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { HOP_LABELS, formatPercent } from "../lib/format";
import type {
  AttributionHop,
  HopBreakdownItem,
  TimelineBucket,
} from "../types/hoptrace";
import { ExpressiveWavyProgress } from "./ExpressiveShapes";

interface AnalyticsChartsProps {
  timelineBuckets: TimelineBucket[];
  hopBreakdown: HopBreakdownItem[];
  selectedHop: AttributionHop | null;
  onSelectHop: (hop: AttributionHop | null) => void;
}

interface ChartDatum extends TimelineBucket {
  issues: number;
  isSpike: boolean;
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: ChartDatum }>;
}

function TimelineTooltip({ active, payload }: CustomTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const d = payload[0].payload;
  return (
    <div className="ht-tooltip m3e-body-sm">
      <p className="m3e-label-md ht-mono">{d.bucket_label} UTC</p>
      <div className="ht-tooltip-row">
        <span>Failed</span>
        <strong className="ht-tabular">{d.failed}</strong>
      </div>
      <div className="ht-tooltip-row">
        <span>Unsure</span>
        <strong className="ht-tabular">{d.uncertain}</strong>
      </div>
    </div>
  );
}

/**
 * Custom pill-bar top stamp inspired by Material 3 Expressive "Steps" chart:
 * peaks/spikes receive a soft-burst emblem right inside the top of the pill bar.
 */
function SpikeStampLabel(props: {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  index?: number;
  data: ChartDatum[];
}) {
  const { x = 0, y = 0, width = 0, height = 0, index = -1, data } = props;
  const datum = data[index];
  if (!datum || !datum.isSpike || height < 28) return null;
  const cx = x + width / 2;
  const cy = y + 18;
  return (
    <g transform={`translate(${cx}, ${cy})`} aria-hidden="true">
      <circle
        r={11}
        fill="var(--md-sys-color-surface-container-lowest)"
        opacity={0.94}
      />
      <text
        textAnchor="middle"
        dominantBaseline="central"
        fontSize={12}
        fontWeight={700}
        fill="var(--md-sys-color-tertiary)"
      >
        !
      </text>
    </g>
  );
}

export const AnalyticsCharts = memo(function AnalyticsCharts({
  timelineBuckets,
  hopBreakdown,
  selectedHop,
  onSelectHop,
}: AnalyticsChartsProps) {
  const { chartData, totalIssues, avgIssues, peakThreshold } = useMemo(() => {
    const raw = timelineBuckets.map((b) => ({
      ...b,
      issues: b.failed + b.uncertain,
    }));
    const total = raw.reduce((acc, r) => acc + r.issues, 0);
    const avg = raw.length > 0 ? total / raw.length : 0;
    const maxVal = Math.max(0, ...raw.map((r) => r.issues));
    const threshold = Math.max(3, Math.ceil(avg * 1.45));
    const data: ChartDatum[] = raw.map((r) => ({
      ...r,
      isSpike: maxVal > 0 && r.issues >= threshold,
    }));
    return {
      chartData: data,
      totalIssues: total,
      avgIssues: avg,
      peakThreshold: threshold,
    };
  }, [timelineBuckets]);

  return (
    <section className="ht-analytics-grid" aria-label="Analytics overview">
      {/* HERO MOMENT #2: M3 Expressive "Steps"-style Pill-Bar Chart */}
      <md-gb-card color="filled" className="ht-section-card ht-chart-card">
        <div className="ht-card-header">
          <div className="ht-chart-headline">
            <span className="m3e-title-md">Issues over time</span>
            <div className="ht-chart-stat">
              <span className="m3e-display-sm ht-tabular">{totalIssues}</span>
              <span className="m3e-label-md ht-cell-muted">
                issues · avg {avgIssues.toFixed(1)}/window
              </span>
            </div>
          </div>

          <div className="ht-legend m3e-label-sm">
            <span className="ht-legend-item">
              <span
                className="ht-legend-swatch"
                style={{ backgroundColor: "var(--md-sys-color-primary)" }}
              />
              Normal
            </span>
            <span className="ht-legend-item">
              <span
                className="ht-legend-swatch"
                style={{ backgroundColor: "var(--md-sys-color-tertiary)" }}
              />
              Spike
            </span>
          </div>
        </div>

        <div className="ht-chart-box">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={chartData}
              margin={{ top: 18, right: 4, left: 8, bottom: 0 }}
              barCategoryGap="24%"
            >
              <XAxis
                dataKey="bucket_label"
                axisLine={false}
                tickLine={false}
                tick={{
                  fill: "var(--md-sys-color-on-surface-variant)",
                  fontSize: 11,
                  fontFamily: "Google Sans Flex, Roboto Flex, sans-serif",
                }}
              />
              <YAxis
                orientation="right"
                allowDecimals={false}
                axisLine={false}
                tickLine={false}
                tick={{
                  fill: "var(--md-sys-color-on-surface-variant)",
                  fontSize: 11,
                  fontFamily: "Google Sans Flex, Roboto Flex, sans-serif",
                }}
              />
              <ReferenceLine
                y={peakThreshold}
                stroke="var(--md-sys-color-outline-variant)"
                strokeDasharray="4 4"
                strokeWidth={1.5}
              />
              <Tooltip
                cursor={{
                  fill: "var(--md-sys-color-surface-container-high)",
                  radius: 16,
                }}
                content={<TimelineTooltip />}
              />
              <Bar
                dataKey="issues"
                radius={[999, 999, 999, 999]}
                maxBarSize={48}
                animationDuration={650}
                animationEasing="ease-out"
                label={(labelProps) => (
                  <SpikeStampLabel
                    x={Number(labelProps.x ?? 0)}
                    y={Number(labelProps.y ?? 0)}
                    width={Number(labelProps.width ?? 0)}
                    height={Number(labelProps.height ?? 0)}
                    index={labelProps.index}
                    data={chartData}
                  />
                )}
              >
                {chartData.map((entry, idx) => (
                  <Cell
                    key={`bar-${idx}`}
                    fill={
                      entry.isSpike
                        ? "var(--md-sys-color-tertiary)"
                        : "var(--md-sys-color-primary)"
                    }
                    opacity={entry.issues === 0 ? 0.25 : 1}
                  />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </md-gb-card>

      <md-gb-card color="filled" className="ht-section-card">
        <div className="ht-card-header">
          <h2 className="m3e-title-md">Where it broke</h2>
          {selectedHop && (
            <md-gb-button
              color="tonal"
              size="xs"
              onClick={() => onSelectHop(null)}
            >
              <md-gb-icon>close</md-gb-icon>
              <span>Clear</span>
            </md-gb-button>
          )}
        </div>

        {/* Official M3E Segmented List — calm bar normally, wavy spring when selected */}
        <md-gb-list segmented className="ht-segmented-list">
          {hopBreakdown.map((item) => {
            const isActive = selectedHop === item.hop;
            return (
              <md-gb-list-item
                key={item.hop}
                checked={isActive}
                aria-pressed={isActive}
                onClick={() => onSelectHop(isActive ? null : item.hop)}
              >
                <div className="ht-hop-row">
                  <div className="ht-hop-row-head">
                    <span className="m3e-title-sm">
                      {HOP_LABELS[item.hop]}
                    </span>
                    <span className="m3e-label-md ht-tabular">
                      {item.count}{" "}
                      <span className="ht-cell-muted">
                        ({formatPercent(item.share, 0)})
                      </span>
                    </span>
                  </div>
                  {isActive ? (
                    <ExpressiveWavyProgress
                      value={item.share}
                      tone={item.hop === "uncertain" ? "warning" : "primary"}
                      height={10}
                      label={`${HOP_LABELS[item.hop]} share`}
                    />
                  ) : (
                    <div className="m3e-pill-meter" aria-hidden="true">
                      <div
                        className="m3e-pill-meter-fill"
                        data-tone={
                          item.hop === "uncertain" ? "warning" : "primary"
                        }
                        style={{ width: `${Math.max(4, item.share * 100)}%` }}
                      />
                    </div>
                  )}
                </div>
              </md-gb-list-item>
            );
          })}
        </md-gb-list>
      </md-gb-card>
    </section>
  );
});
