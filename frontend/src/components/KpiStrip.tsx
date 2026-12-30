import { CheckCircle2 } from "lucide-react";
import { formatMs, formatPercent } from "../lib/format";
import type { TraceKPIs } from "../types/hoptrace";

interface KpiStripProps {
  kpis: TraceKPIs;
}

export function KpiStrip({ kpis }: KpiStripProps) {
  const failedShare =
    kpis.total_traces > 0 ? kpis.failed_traces / kpis.total_traces : 0;
  const accuracyMet =
    kpis.root_hop_accuracy !== null && kpis.root_hop_accuracy >= 0.85;
  const resolvedPct =
    kpis.resolved_rate !== null ? formatPercent(kpis.resolved_rate, 1) : "—";
  const uncertainPct =
    kpis.resolved_rate !== null
      ? formatPercent(Math.max(0, 1 - kpis.resolved_rate), 1)
      : "—";

  return (
    <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {/* Failed Payments */}
      <div className="rounded-2xl border border-black/[0.06] bg-white p-6 shadow-[0_2px_12px_rgba(0,0,0,0.03)]">
        <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#86868B]">
          Failed Payments
        </p>
        <div className="mt-2 flex items-baseline gap-2">
          <span className="tabular-nums text-[34px] font-semibold leading-none tracking-tight text-[#1D1D1F]">
            {kpis.failed_traces}
          </span>
          <span className="tabular-nums text-[13px] font-medium text-[#6E6E73]">
            / {kpis.total_traces}
          </span>
        </div>
        <p className="mt-3 tabular-nums text-[12px] text-[#6E6E73]">
          {formatPercent(failedShare, 1)} of total traces
          {kpis.uncertain_traces > 0
            ? ` · ${kpis.uncertain_traces} uncertain`
            : ""}
        </p>
      </div>

      {/* Root-Hop Accuracy */}
      <div className="rounded-2xl border border-black/[0.06] bg-white p-6 shadow-[0_2px_12px_rgba(0,0,0,0.03)]">
        <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#86868B]">
          Root-Hop Accuracy
        </p>
        <div className="mt-2 flex items-baseline gap-2">
          <span className="tabular-nums text-[34px] font-semibold leading-none tracking-tight text-[#1D1D1F]">
            {formatPercent(kpis.root_hop_accuracy, 1)}
          </span>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          {accuracyMet ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-[#EBF7EE] px-2.5 py-0.5 text-[11px] font-medium text-[#1D7A3A]">
              <CheckCircle2 className="h-3 w-3" />
              Target ≥ 85%
            </span>
          ) : (
            <span className="text-[12px] text-[#6E6E73]">Target ≥ 85%</span>
          )}
          <span className="tabular-nums text-[11px] text-[#6E6E73]">
            {resolvedPct} resolved · {uncertainPct} uncertain
          </span>
        </div>
      </div>

      {/* Linking Precision */}
      <div className="rounded-2xl border border-black/[0.06] bg-white p-6 shadow-[0_2px_12px_rgba(0,0,0,0.03)]">
        <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#86868B]">
          Linking Precision
        </p>
        <div className="mt-2 flex items-baseline gap-2">
          <span className="tabular-nums text-[34px] font-semibold leading-none tracking-tight text-[#1D1D1F]">
            {formatPercent(kpis.linking_precision, 1)}
          </span>
        </div>
        <p className="mt-3 tabular-nums text-[12px] text-[#0071E3]">
          {kpis.fuzzy_recovered_count} fuzzy-recovered trace
          {kpis.fuzzy_recovered_count === 1 ? "" : "s"}
        </p>
      </div>

      {/* Median Triage Time */}
      <div className="rounded-2xl border border-black/[0.06] bg-white p-6 shadow-[0_2px_12px_rgba(0,0,0,0.03)]">
        <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#86868B]">
          Median Triage Time
        </p>
        <div className="mt-2 flex items-baseline gap-2">
          <span className="tabular-nums text-[34px] font-semibold leading-none tracking-tight text-[#1D1D1F]">
            {formatMs(kpis.median_triage_time_ms)}
          </span>
        </div>
        <p className="mt-3 text-[12px] text-[#6E6E73]">
          Target &lt; 30s per incident
        </p>
      </div>
    </section>
  );
}
