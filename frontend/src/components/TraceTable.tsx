import { Clock, Search, X } from "lucide-react";
import {
  HOP_LABELS,
  formatCurrency,
  formatMs,
  formatPercent,
  linkMethodBadgeClass,
  rootHopBadgeClass,
} from "../lib/format";
import type { AttributionHop, TraceSummaryItem } from "../types/hoptrace";

export type TraceFilterTab =
  | "all"
  | "failed"
  | "uncertain"
  | "fuzzy"
  | "healthy";

interface TraceTableProps {
  traces: TraceSummaryItem[];
  activeTab: TraceFilterTab;
  searchQuery: string;
  selectedHopFilter: AttributionHop | null;
  spikeFilterLabel: string | null;
  selectedTraceId: string | null;
  onTabChange: (tab: TraceFilterTab) => void;
  onSearchChange: (query: string) => void;
  onClearHopFilter: () => void;
  onClearSpikeFilter: () => void;
  onSelectTrace: (traceId: string) => void;
}

const FILTER_TABS: readonly { value: TraceFilterTab; label: string }[] = [
  { value: "all", label: "All" },
  { value: "failed", label: "Failed" },
  { value: "uncertain", label: "Uncertain" },
  { value: "fuzzy", label: "Fuzzy Linked" },
  { value: "healthy", label: "Healthy" },
];

export function TraceTable({
  traces,
  activeTab,
  searchQuery,
  selectedHopFilter,
  spikeFilterLabel,
  selectedTraceId,
  onTabChange,
  onSearchChange,
  onClearHopFilter,
  onClearSpikeFilter,
  onSelectTrace,
}: TraceTableProps) {
  return (
    <section className="overflow-hidden rounded-2xl border border-black/[0.06] bg-white shadow-[0_2px_12px_rgba(0,0,0,0.03)]">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-black/[0.06] px-6 py-4">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex items-center rounded-full bg-[#F5F5F7] p-1">
            {FILTER_TABS.map((tab) => {
              const active = activeTab === tab.value;
              return (
                <button
                  key={tab.value}
                  type="button"
                  onClick={() => onTabChange(tab.value)}
                  className={`cursor-pointer rounded-full px-3.5 py-1 text-[12px] font-medium transition ${
                    active
                      ? "bg-white text-[#1D1D1F] shadow-[0_1px_3px_rgba(0,0,0,0.08)]"
                      : "text-[#6E6E73] hover:text-[#1D1D1F]"
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {selectedHopFilter && (
            <button
              type="button"
              onClick={onClearHopFilter}
              className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-[#EBF3FE] px-3 py-1 text-[12px] font-medium text-[#0071E3] transition hover:bg-[#dcebff]"
            >
              Hop: {HOP_LABELS[selectedHopFilter]}
              <X className="h-3 w-3" />
            </button>
          )}

          {spikeFilterLabel && (
            <button
              type="button"
              onClick={onClearSpikeFilter}
              className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-[#FDECEC] px-3 py-1 text-[12px] font-medium text-[#C92A2A] transition hover:bg-[#fadada]"
            >
              {spikeFilterLabel}
              <X className="h-3 w-3" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-3">
          <span className="hidden text-[11px] text-[#86868B] md:inline">
            Use ↑ / ↓ to inspect · Esc to close
          </span>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#86868B]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search trace or merchant…"
              className="h-8 w-56 rounded-full border border-black/[0.08] bg-[#F5F5F7]/70 pl-8 pr-3 text-[12px] text-[#1D1D1F] placeholder-[#86868B] outline-none transition focus:border-[#0071E3] focus:bg-white focus:ring-2 focus:ring-[#0071E3]/15"
            />
          </div>
        </div>
      </div>

      {/* Table */}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[760px] text-left">
          <thead>
            <tr className="border-b border-black/[0.05] text-[11px] font-semibold uppercase tracking-[0.05em] text-[#86868B]">
              <th className="px-6 py-3">Trace ID</th>
              <th className="px-4 py-3">Merchant &amp; Amount</th>
              <th className="px-4 py-3">Link Method</th>
              <th className="px-4 py-3">Root Hop</th>
              <th className="px-4 py-3 text-right">Confidence</th>
              <th className="px-6 py-3 text-right">Triage Time</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-black/[0.04]">
            {traces.length === 0 ? (
              <tr>
                <td
                  colSpan={6}
                  className="px-6 py-12 text-center text-[13px] text-[#86868B]"
                >
                  No traces match the current filter.
                </td>
              </tr>
            ) : (
              traces.map((trace) => {
                const isSelected = trace.trace_id === selectedTraceId;
                const hopLabel = trace.root_hop
                  ? HOP_LABELS[trace.root_hop]
                  : "Pending";
                return (
                  <tr
                    key={trace.trace_id}
                    onClick={() => onSelectTrace(trace.trace_id)}
                    className={`cursor-pointer transition ${
                      isSelected ? "bg-[#EBF3FE]/70" : "hover:bg-[#F5F5F7]/70"
                    }`}
                  >
                    <td className="px-6 py-3.5">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[12px] font-medium text-[#1D1D1F]">
                          {trace.trace_id}
                        </span>
                        {trace.has_clock_skew && (
                          <span
                            title="Clock skew detected across hops"
                            className="inline-flex items-center gap-0.5 rounded-full bg-[#FFF6DF] px-1.5 py-0.5 text-[10px] font-medium text-[#9A6700]"
                          >
                            <Clock className="h-2.5 w-2.5" />
                            Skew
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="flex items-baseline gap-2.5">
                        <span className="text-[13px] font-medium text-[#1D1D1F]">
                          {trace.merchant_id ?? "—"}
                        </span>
                        <span className="tabular-nums text-[12px] text-[#6E6E73]">
                          {formatCurrency(trace.amount, trace.currency)}
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-3.5">
                      <span
                        className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-medium capitalize ${linkMethodBadgeClass(
                          trace.link_method
                        )}`}
                      >
                        {trace.link_method}
                      </span>
                    </td>
                    <td className="px-4 py-3.5">
                      <span
                        className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-medium ${rootHopBadgeClass(
                          trace.root_hop
                        )}`}
                      >
                        {hopLabel}
                      </span>
                    </td>
                    <td className="px-4 py-3.5 text-right tabular-nums text-[13px] font-medium text-[#1D1D1F]">
                      {formatPercent(trace.verdict_confidence, 0)}
                    </td>
                    <td className="px-6 py-3.5 text-right tabular-nums text-[12px] text-[#6E6E73]">
                      {formatMs(trace.triage_time_ms)}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
