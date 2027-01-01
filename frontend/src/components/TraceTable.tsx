import { memo, useEffect, useRef } from "react";
import {
  HOP_LABELS,
  LINK_LABELS,
  formatCurrency,
  formatMs,
  formatPercent,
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
  { value: "uncertain", label: "Unsure" },
  { value: "fuzzy", label: "Auto-matched" },
  { value: "healthy", label: "Healthy" },
];

type MdTextFieldEl = HTMLElement & { value: string };

function hopPillClass(hop: TraceSummaryItem["root_hop"]): string {
  if (hop === "none") return "ht-pill ht-pill--success";
  if (hop === "uncertain") return "ht-pill ht-pill--warning";
  if (!hop) return "ht-pill ht-pill--neutral";
  return "ht-pill ht-pill--error";
}

function linkPillClass(method: TraceSummaryItem["link_method"]): string {
  if (method === "exact") return "ht-pill ht-pill--neutral";
  if (method === "fuzzy") return "ht-pill ht-pill--tertiary";
  return "ht-pill ht-pill--primary";
}

export const TraceTable = memo(function TraceTable({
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
  const searchRef = useRef<MdTextFieldEl>(null);

  useEffect(() => {
    const el = searchRef.current;
    if (!el) return;
    if (el.value !== searchQuery) {
      el.value = searchQuery;
    }
    const handleInput = () => {
      onSearchChange(el.value);
    };
    el.addEventListener("input", handleInput);
    return () => el.removeEventListener("input", handleInput);
  }, [searchQuery, onSearchChange]);

  return (
    <md-gb-card color="filled" className="ht-section-card" aria-label="Traces">
      <div className="ht-table-toolbar">
        <div className="ht-table-filters">
          {/* Official M3 Expressive Connected Toggle Button Group */}
          <div
            className="m3e-connected-group"
            role="tablist"
            aria-label="Trace status filters"
          >
            {FILTER_TABS.map((tab) => {
              const active = activeTab === tab.value;
              return (
                <md-gb-button
                  key={tab.value}
                  color={active ? "filled" : "tonal"}
                  size="xs"
                  type="toggle"
                  selected={active}
                  data-active={active ? "true" : "false"}
                  role="tab"
                  aria-selected={active}
                  onClick={() => onTabChange(tab.value)}
                >
                  {active && (
                    <md-gb-icon
                      className="m3e-icon-filled"
                      style={{ "--md-icon-size": "16px" } as React.CSSProperties}
                    >
                      check
                    </md-gb-icon>
                  )}
                  <span>{tab.label}</span>
                </md-gb-button>
              );
            })}
          </div>

          {selectedHopFilter && (
            <md-gb-button
              color="outlined"
              size="xs"
              onClick={onClearHopFilter}
            >
              <span>Step: {HOP_LABELS[selectedHopFilter]}</span>
              <md-gb-icon
                style={{ "--md-icon-size": "16px" } as React.CSSProperties}
              >
                close
              </md-gb-icon>
            </md-gb-button>
          )}

          {spikeFilterLabel && (
            <md-gb-button
              color="outlined"
              size="xs"
              onClick={onClearSpikeFilter}
            >
              <span>{spikeFilterLabel}</span>
              <md-gb-icon
                style={{ "--md-icon-size": "16px" } as React.CSSProperties}
              >
                close
              </md-gb-icon>
            </md-gb-button>
          )}
        </div>

        <div className="ht-search-area">
          <md-outlined-text-field
            ref={searchRef}
            className="ht-search-field"
            type="search"
            value={searchQuery}
            placeholder="Search payment or merchant"
            aria-label="Search payment or merchant"
          >
            <md-icon slot="leading-icon">search</md-icon>
          </md-outlined-text-field>
        </div>
      </div>

      <div className="ht-table-scroll ht-desktop-table">
        <table className="ht-data-table">
          <thead>
            <tr className="m3e-label-md">
              <th>Payment</th>
              <th>Merchant</th>
              <th>Matched by</th>
              <th>Cause</th>
              <th>Confidence</th>
              <th>Speed</th>
            </tr>
          </thead>
          <tbody className="m3e-body-md">
            {traces.length === 0 ? (
              <tr>
                <td colSpan={6} className="ht-table-empty m3e-body-lg">
                  No payments match the current filter.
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
                    aria-selected={isSelected}
                    onClick={() => onSelectTrace(trace.trace_id)}
                  >
                    <td>
                      <div className="ht-cell-inline">
                        <span className="ht-mono">{trace.trace_id}</span>
                        {trace.has_clock_skew && (
                          <span
                            className="ht-pill ht-pill--warning m3e-label-sm"
                            title="A step's timestamp arrived earlier than the step before it"
                          >
                            <md-gb-icon
                              className="m3e-icon-filled"
                              style={
                                { "--md-icon-size": "14px" } as React.CSSProperties
                              }
                            >
                              schedule
                            </md-gb-icon>
                            Drift
                          </span>
                        )}
                      </div>
                    </td>
                    <td>
                      <div className="ht-cell-stack">
                        <span className="m3e-title-sm">
                          {trace.merchant_id ?? "—"}
                        </span>
                        <span className="ht-cell-muted ht-tabular m3e-body-sm">
                          {formatCurrency(trace.amount, trace.currency)}
                        </span>
                      </div>
                    </td>
                    <td>
                      <span
                        className={`${linkPillClass(trace.link_method)} m3e-label-md`}
                        title={`${Math.round(trace.link_confidence * 100)}% match confidence`}
                      >
                        {LINK_LABELS[trace.link_method]}
                      </span>
                    </td>
                    <td>
                      <span
                        className={`${hopPillClass(trace.root_hop)} m3e-label-md`}
                      >
                        {hopLabel}
                      </span>
                    </td>
                    <td className="ht-tabular m3e-label-md">
                      {formatPercent(trace.verdict_confidence, 0)}
                    </td>
                    <td className="ht-tabular ht-mono m3e-body-sm">
                      {formatMs(trace.triage_time_ms)}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Mobile Material 3 Tonal Card List (zero horizontal scroll) */}
      <div className="ht-mobile-trace-list" role="list" aria-label="Payments">
        {traces.length === 0 ? (
          <p className="ht-table-empty m3e-body-md" style={{ margin: 0 }}>
            No payments match the current filter.
          </p>
        ) : (
          traces.map((trace) => {
            const isSelected = trace.trace_id === selectedTraceId;
            const hopLabel = trace.root_hop
              ? HOP_LABELS[trace.root_hop]
              : "Pending";
            return (
              <button
                key={trace.trace_id}
                type="button"
                role="listitem"
                className="ht-trace-mobile-card"
                aria-selected={isSelected}
                onClick={() => onSelectTrace(trace.trace_id)}
              >
                <div className="ht-trace-mobile-row">
                  <span className="ht-mono m3e-title-sm ht-trace-mobile-id">
                    {trace.trace_id}
                  </span>
                  <span
                    className={`${hopPillClass(trace.root_hop)} m3e-label-sm`}
                  >
                    {hopLabel}
                  </span>
                </div>

                <div className="ht-trace-mobile-row m3e-body-sm">
                  <span className="ht-cell-muted ht-tabular">
                    {trace.merchant_id ?? "—"} ·{" "}
                    {formatCurrency(trace.amount, trace.currency)}
                  </span>
                  <span className="ht-tabular ht-mono ht-cell-muted">
                    {formatPercent(trace.verdict_confidence, 0)} ·{" "}
                    {formatMs(trace.triage_time_ms)}
                  </span>
                </div>

                <div className="ht-trace-mobile-pills">
                  <span
                    className={`${linkPillClass(trace.link_method)} m3e-label-sm`}
                  >
                    {LINK_LABELS[trace.link_method]}
                  </span>
                  {trace.has_clock_skew && (
                    <span className="ht-pill ht-pill--warning m3e-label-sm">
                      <md-gb-icon
                        className="m3e-icon-filled"
                        style={
                          { "--md-icon-size": "13px" } as React.CSSProperties
                        }
                      >
                        schedule
                      </md-gb-icon>
                      Drift
                    </span>
                  )}
                </div>
              </button>
            );
          })
        )}
      </div>
    </md-gb-card>
  );
});
