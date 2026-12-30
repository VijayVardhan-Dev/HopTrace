import {
  Area,
  AreaChart,
  CartesianGrid,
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

interface AnalyticsChartsProps {
  timelineBuckets: TimelineBucket[];
  hopBreakdown: HopBreakdownItem[];
  selectedHop: AttributionHop | null;
  onSelectHop: (hop: AttributionHop | null) => void;
}

const HOP_BAR_COLORS: Record<AttributionHop, string> = {
  checkout: "#0071E3",
  payment_gateway: "#5856D6",
  fraud_engine: "#FF9500",
  bank_api: "#D93025",
  uncertain: "#9A6700",
};

interface CustomTooltipProps {
  active?: boolean;
  label?: string;
  payload?: Array<{
    name: string;
    value: number;
    color: string;
  }>;
}

function TimelineTooltip({ active, label, payload }: CustomTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div className="rounded-xl border border-black/[0.08] bg-white/95 px-3.5 py-2.5 shadow-[0_8px_24px_rgba(0,0,0,0.08)] backdrop-blur">
      <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-[#86868B]">
        {label} UTC
      </p>
      <div className="space-y-1">
        {payload.map((entry) => (
          <div
            key={entry.name}
            className="flex items-center justify-between gap-4 text-[12px]"
          >
            <span className="flex items-center gap-1.5 text-[#6E6E73]">
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: entry.color }}
              />
              {entry.name}
            </span>
            <span className="tabular-nums font-semibold text-[#1D1D1F]">
              {entry.value}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function AnalyticsCharts({
  timelineBuckets,
  hopBreakdown,
  selectedHop,
  onSelectHop,
}: AnalyticsChartsProps) {
  const maxCount = Math.max(1, ...hopBreakdown.map((item) => item.count));

  return (
    <section className="grid grid-cols-1 gap-4 lg:grid-cols-5">
      {/* Failure Timeline — 60% width */}
      <div className="rounded-2xl border border-black/[0.06] bg-white p-6 shadow-[0_2px_12px_rgba(0,0,0,0.03)] lg:col-span-3">
        <div className="mb-5 flex items-center justify-between">
          <div>
            <h2 className="text-[16px] font-semibold tracking-tight text-[#1D1D1F]">
              Failure Timeline
            </h2>
            <p className="mt-0.5 text-[12px] text-[#86868B]">
              Failed and uncertain traces across simulated time buckets
            </p>
          </div>
          <div className="flex items-center gap-4 text-[11px] font-medium text-[#6E6E73]">
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-[#D93025]" />
              Failed
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-[#0071E3]" />
              Uncertain
            </span>
          </div>
        </div>

        <div className="h-[220px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart
              data={timelineBuckets}
              margin={{ top: 6, right: 8, left: -24, bottom: 0 }}
            >
              <defs>
                <linearGradient id="failedFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#D93025" stopOpacity={0.18} />
                  <stop offset="95%" stopColor="#D93025" stopOpacity={0.01} />
                </linearGradient>
                <linearGradient id="uncertainFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#0071E3" stopOpacity={0.16} />
                  <stop offset="95%" stopColor="#0071E3" stopOpacity={0.01} />
                </linearGradient>
              </defs>
              <CartesianGrid
                stroke="#E5E5EA"
                strokeDasharray="3 3"
                vertical={false}
              />
              <XAxis
                dataKey="bucket_label"
                axisLine={false}
                tickLine={false}
                tick={{ fill: "#86868B", fontSize: 11 }}
              />
              <YAxis
                allowDecimals={false}
                axisLine={false}
                tickLine={false}
                tick={{ fill: "#86868B", fontSize: 11 }}
              />
              <Tooltip content={<TimelineTooltip />} />
              <Area
                type="monotone"
                dataKey="failed"
                name="Failed"
                stroke="#D93025"
                strokeWidth={2}
                fill="url(#failedFill)"
                activeDot={{ r: 4, strokeWidth: 0, fill: "#D93025" }}
              />
              <Area
                type="monotone"
                dataKey="uncertain"
                name="Uncertain"
                stroke="#0071E3"
                strokeWidth={1.75}
                fill="url(#uncertainFill)"
                activeDot={{ r: 4, strokeWidth: 0, fill: "#0071E3" }}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Root-Hop Attribution — 40% width */}
      <div className="rounded-2xl border border-black/[0.06] bg-white p-6 shadow-[0_2px_12px_rgba(0,0,0,0.03)] lg:col-span-2">
        <div className="mb-5 flex items-start justify-between gap-2">
          <div>
            <h2 className="text-[16px] font-semibold tracking-tight text-[#1D1D1F]">
              Root-Hop Attribution
            </h2>
            <p className="mt-0.5 text-[12px] text-[#86868B]">
              Click a hop to filter traces below
            </p>
          </div>
          {selectedHop && (
            <button
              type="button"
              onClick={() => onSelectHop(null)}
              className="cursor-pointer text-[12px] font-medium text-[#0071E3] hover:underline"
            >
              Clear
            </button>
          )}
        </div>

        <div className="space-y-3.5">
          {hopBreakdown.map((item) => {
            const isActive = selectedHop === item.hop;
            const widthPct = item.count > 0 ? Math.max(4, (item.count / maxCount) * 100) : 0;
            return (
              <button
                key={item.hop}
                type="button"
                onClick={() => onSelectHop(isActive ? null : item.hop)}
                className={`group block w-full cursor-pointer rounded-xl px-2.5 py-2 text-left transition ${
                  isActive
                    ? "bg-[#EBF3FE] ring-1 ring-[#0071E3]/30"
                    : "hover:bg-[#F5F5F7]"
                }`}
              >
                <div className="mb-1.5 flex items-center justify-between text-[13px]">
                  <span className="font-medium text-[#1D1D1F]">
                    {HOP_LABELS[item.hop]}
                  </span>
                  <span className="tabular-nums text-[12px] text-[#6E6E73]">
                    <strong className="font-semibold text-[#1D1D1F]">
                      {item.count}
                    </strong>{" "}
                    ({formatPercent(item.share, 0)})
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-[#F5F5F7]">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{
                      width: `${widthPct}%`,
                      backgroundColor: HOP_BAR_COLORS[item.hop],
                    }}
                  />
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
