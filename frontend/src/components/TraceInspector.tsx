import { useEffect } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Loader2,
  RotateCw,
  ShieldAlert,
  X,
} from "lucide-react";
import {
  HOP_LABELS,
  HOP_ORDER,
  formatCurrency,
  formatMs,
  formatPercent,
  formatTimestamp,
  linkMethodBadgeClass,
  rootHopBadgeClass,
  statusBadgeClass,
} from "../lib/format";
import type {
  CorrelationIds,
  HopName,
  NormalizedEvent,
  TraceDetailResponse,
} from "../types/hoptrace";

interface TraceInspectorProps {
  traceId: string | null;
  detail: TraceDetailResponse | null;
  loading: boolean;
  error: string | null;
  onClose: () => void;
}

const CORR_KEYS: readonly { key: keyof CorrelationIds; label: string }[] = [
  { key: "order_id", label: "order_id" },
  { key: "gateway_txn_id", label: "gateway_txn_id" },
  { key: "fraud_ref_id", label: "fraud_ref_id" },
  { key: "bank_rrn", label: "bank_rrn" },
];

export function TraceInspector({
  traceId,
  detail,
  loading,
  error,
  onClose,
}: TraceInspectorProps) {
  useEffect(() => {
    if (!traceId) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [traceId]);

  if (!traceId) return null;

  const events = detail?.events ?? [];
  const verdict = detail?.verdict ?? null;
  const maxLatency = Math.max(100, ...events.map((e) => e.latency_ms));

  const eventsByHop = new Map<HopName, NormalizedEvent[]>();
  for (const ev of events) {
    const bucket = eventsByHop.get(ev.hop) ?? [];
    bucket.push(ev);
    eventsByHop.set(ev.hop, bucket);
  }

  const skewedHops = new Set<string>();
  for (const note of detail?.clock_skew_notes ?? []) {
    for (const hop of HOP_ORDER) {
      if (note.startsWith(`clock_skew detected: ${hop} `)) {
        skewedHops.add(hop);
      }
    }
  }

  const firstEvent = events[0];
  const isUncertain = verdict?.root_hop === "uncertain";
  const isHealthy = verdict?.root_hop === "none";

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label={`Trace inspector for ${traceId}`}
    >
      {/* Frosted backdrop */}
      <div
        className="fixed inset-0 bg-black/20 backdrop-blur-[2px] transition-opacity"
        onClick={onClose}
      />

      {/* Slide-over drawer */}
      <aside className="relative z-10 flex h-full w-full max-w-[560px] flex-col border-l border-black/[0.08] bg-[#F5F5F7] shadow-[-12px_0_40px_rgba(0,0,0,0.08)]">
        {/* Drawer Header */}
        <div className="flex items-start justify-between border-b border-black/[0.06] bg-white/85 px-6 py-4 backdrop-blur-xl">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-mono text-[15px] font-semibold tracking-tight text-[#1D1D1F]">
                {traceId}
              </h2>
              {detail && (
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium capitalize ${linkMethodBadgeClass(
                    detail.link_method
                  )}`}
                >
                  {detail.link_method} · {formatPercent(detail.link_confidence, 0)}
                </span>
              )}
            </div>
            {firstEvent && (
              <p className="mt-1 tabular-nums text-[12px] text-[#6E6E73]">
                {firstEvent.merchant_id} ·{" "}
                {formatCurrency(firstEvent.amount, firstEvent.currency)} ·{" "}
                {formatTimestamp(firstEvent.timestamp_utc)}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close trace inspector"
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full bg-[#F5F5F7] text-[#6E6E73] transition hover:bg-[#E5E5EA] hover:text-[#1D1D1F]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Drawer Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5">
          {loading ? (
            <div className="flex h-48 items-center justify-center gap-2 text-[13px] text-[#6E6E73]">
              <Loader2 className="h-4 w-4 animate-spin text-[#0071E3]" />
              Loading trace timeline…
            </div>
          ) : error ? (
            <div className="rounded-2xl border border-[#C92A2A]/20 bg-[#FDECEC] p-4 text-[13px] text-[#C92A2A]">
              {error}
            </div>
          ) : detail ? (
            <div className="space-y-5">
              {/* Verdict Summary Card */}
              <div
                className={`rounded-2xl border p-5 shadow-[0_2px_12px_rgba(0,0,0,0.03)] ${
                  isUncertain
                    ? "border-[#9A6700]/20 bg-[#FFF6DF]"
                    : isHealthy
                      ? "border-[#1D7A3A]/15 bg-[#EBF7EE]"
                      : "border-black/[0.06] bg-white"
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    {isUncertain ? (
                      <AlertTriangle className="h-5 w-5 text-[#9A6700]" />
                    ) : isHealthy ? (
                      <CheckCircle2 className="h-5 w-5 text-[#1D7A3A]" />
                    ) : (
                      <ShieldAlert className="h-5 w-5 text-[#C92A2A]" />
                    )}
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#6E6E73]">
                        Attributed Root Hop
                      </p>
                      <p className="text-[18px] font-semibold tracking-tight text-[#1D1D1F]">
                        {verdict ? HOP_LABELS[verdict.root_hop] : "Pending"}
                      </p>
                    </div>
                  </div>
                  {verdict && (
                    <span
                      className={`rounded-full px-3 py-1 text-[11px] font-semibold tabular-nums ${rootHopBadgeClass(
                        verdict.root_hop
                      )}`}
                    >
                      {formatPercent(verdict.confidence, 0)} conf
                    </span>
                  )}
                </div>

                {verdict && (
                  <>
                    <div className="mt-3.5 h-1.5 w-full overflow-hidden rounded-full bg-black/[0.06]">
                      <div
                        className="h-full rounded-full transition-all"
                        style={{
                          width: `${Math.round(verdict.confidence * 100)}%`,
                          backgroundColor: isUncertain
                            ? "#9A6700"
                            : isHealthy
                              ? "#1D7A3A"
                              : "#C92A2A",
                        }}
                      />
                    </div>
                    <p className="mt-3 text-[13px] leading-relaxed text-[#1D1D1F]">
                      {verdict.reason}
                    </p>
                    <p className="mt-2 tabular-nums text-[11px] text-[#6E6E73]">
                      Triaged in {formatMs(verdict.triage_time_ms)}
                      {detail.ground_truth
                        ? ` · Scenario: ${detail.ground_truth.scenario_name}`
                        : ""}
                    </p>
                  </>
                )}
              </div>

              {/* 4-Hop Chronological Waterfall */}
              <div className="rounded-2xl border border-black/[0.06] bg-white p-5 shadow-[0_2px_12px_rgba(0,0,0,0.03)]">
                <h3 className="mb-4 text-[12px] font-semibold uppercase tracking-[0.06em] text-[#86868B]">
                  4-Hop Chronological Waterfall
                </h3>

                <div className="relative space-y-3">
                  {/* Vertical connector line */}
                  <div className="pointer-events-none absolute bottom-5 left-[15px] top-5 w-px bg-black/[0.08]" />

                  {HOP_ORDER.map((hop) => {
                    const hopEvents = eventsByHop.get(hop) ?? [];
                    const isRootHop = verdict?.root_hop === hop;
                    const hasSkew = skewedHops.has(hop);

                    if (hopEvents.length === 0) {
                      return (
                        <div key={hop} className="relative flex gap-3.5 pl-0">
                          <span className="z-10 mt-3 flex h-[31px] w-[31px] shrink-0 items-center justify-center rounded-full border border-dashed border-black/15 bg-[#F5F5F7] text-[10px] font-semibold text-[#86868B]">
                            —
                          </span>
                          <div className="flex-1 rounded-xl border border-dashed border-black/12 bg-[#F5F5F7]/60 px-4 py-3">
                            <p className="text-[13px] font-medium text-[#6E6E73]">
                              {HOP_LABELS[hop]}
                            </p>
                            <p className="mt-0.5 text-[11px] text-[#86868B]">
                              Not executed or log missing / unlinked
                            </p>
                          </div>
                        </div>
                      );
                    }

                    return hopEvents.map((ev, idx) => {
                      const isRetry = hopEvents.length > 1;
                      const latencyPct = Math.max(
                        4,
                        Math.min(100, (ev.latency_ms / maxLatency) * 100)
                      );
                      return (
                        <div key={ev.event_id} className="relative flex gap-3.5">
                          <span
                            className={`z-10 mt-3 flex h-[31px] w-[31px] shrink-0 items-center justify-center rounded-full text-[11px] font-semibold ${
                              isRootHop && idx === hopEvents.length - 1
                                ? "bg-[#C92A2A] text-white shadow-sm"
                                : ev.status === "success"
                                  ? "bg-[#EBF7EE] text-[#1D7A3A] ring-1 ring-[#1D7A3A]/20"
                                  : "bg-[#FDECEC] text-[#C92A2A] ring-1 ring-[#C92A2A]/20"
                            }`}
                          >
                            {HOP_ORDER.indexOf(hop) + 1}
                          </span>

                          <div
                            className={`flex-1 rounded-xl border px-4 py-3 transition ${
                              isRootHop && idx === hopEvents.length - 1
                                ? "border-[#C92A2A]/35 bg-[#FDECEC]/40 ring-1 ring-[#C92A2A]/15"
                                : "border-black/[0.06] bg-[#FAFAFC]"
                            }`}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-[13px] font-semibold text-[#1D1D1F]">
                                  {HOP_LABELS[hop]}
                                </span>
                                {isRootHop && idx === hopEvents.length - 1 && (
                                  <span className="rounded-full bg-[#C92A2A] px-2 py-0.5 text-[10px] font-semibold text-white">
                                    Root Hop
                                  </span>
                                )}
                                {isRetry && (
                                  <span className="inline-flex items-center gap-0.5 rounded-full bg-[#EBF3FE] px-2 py-0.5 text-[10px] font-medium text-[#0071E3]">
                                    <RotateCw className="h-2.5 w-2.5" />
                                    Attempt {idx + 1}
                                  </span>
                                )}
                                {hasSkew && idx === 0 && (
                                  <span className="inline-flex items-center gap-0.5 rounded-full bg-[#FFF6DF] px-2 py-0.5 text-[10px] font-medium text-[#9A6700]">
                                    <Clock className="h-2.5 w-2.5" />
                                    Clock Skew Detected
                                  </span>
                                )}
                              </div>
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-semibold capitalize ${statusBadgeClass(
                                  ev.status
                                )}`}
                              >
                                {ev.status}
                              </span>
                            </div>

                            <div className="mt-1.5 flex items-center justify-between text-[11px] text-[#6E6E73]">
                              <span className="font-mono">
                                {ev.error_code ?? "OK"}
                              </span>
                              <span className="tabular-nums">
                                {formatTimestamp(ev.timestamp_utc)}
                              </span>
                            </div>

                            {ev.error_message && (
                              <p className="mt-1.5 text-[11px] text-[#6E6E73]">
                                {ev.error_message}
                              </p>
                            )}

                            {/* Latency bar */}
                            <div className="mt-2.5 flex items-center gap-2.5">
                              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-black/[0.06]">
                                <div
                                  className="h-full rounded-full"
                                  style={{
                                    width: `${latencyPct}%`,
                                    backgroundColor:
                                      ev.status === "success"
                                        ? "#0071E3"
                                        : "#D93025",
                                  }}
                                />
                              </div>
                              <span className="w-16 text-right tabular-nums text-[11px] font-medium text-[#1D1D1F]">
                                {ev.latency_ms} ms
                              </span>
                            </div>

                            <p className="mt-2 truncate font-mono text-[10px] text-[#86868B]">
                              {ev.masked_customer_ref}
                            </p>

                            {/* Per-hop correlation IDs */}
                            <div className="mt-2 grid grid-cols-2 gap-1 border-t border-black/[0.05] pt-2">
                              {CORR_KEYS.map(({ key, label }) => {
                                const val = ev.correlation_ids[key];
                                return (
                                  <div
                                    key={key}
                                    className="truncate text-[10px]"
                                  >
                                    <span className="text-[#86868B]">
                                      {label}:{" "}
                                    </span>
                                    <span
                                      className={`font-mono ${
                                        val
                                          ? "text-[#1D1D1F]"
                                          : "italic text-[#C92A2A]/70"
                                      }`}
                                    >
                                      {val ?? "missing"}
                                    </span>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        </div>
                      );
                    });
                  })}
                </div>
              </div>

              {/* Evidence List */}
              {verdict && verdict.evidence.length > 0 && (
                <div className="rounded-2xl border border-black/[0.06] bg-white p-5 shadow-[0_2px_12px_rgba(0,0,0,0.03)]">
                  <h3 className="mb-3 text-[12px] font-semibold uppercase tracking-[0.06em] text-[#86868B]">
                    Evidence &amp; Correlation Clues
                  </h3>
                  <ul className="space-y-2">
                    {verdict.evidence.map((item, i) => (
                      <li
                        key={`${i}-${item}`}
                        className="flex items-start gap-2.5 rounded-lg bg-[#F5F5F7]/80 px-3 py-2 font-mono text-[11px] leading-relaxed text-[#1D1D1F]"
                      >
                        <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#0071E3]" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          ) : null}
        </div>
      </aside>
    </div>
  );
}
