import { useEffect, useState } from "react";
import { Info, Loader2, X, Zap } from "lucide-react";
import { getBenchmark } from "../lib/api";
import { formatMs, formatPercent } from "../lib/format";
import type { BenchmarkReport, ScenarioPreset } from "../types/hoptrace";

interface BenchmarkModalProps {
  open: boolean;
  scenario: ScenarioPreset;
  missingIdRate: number;
  onClose: () => void;
}

export function BenchmarkModal({
  open,
  scenario,
  missingIdRate,
  onClose,
}: BenchmarkModalProps) {
  const [report, setReport] = useState<BenchmarkReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    getBenchmark({
      scenario,
      num_payments: 120,
      missing_id_rate: missingIdRate,
      seed: 42,
    })
      .then((data) => {
        if (!cancelled) setReport(data);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : "Failed to run benchmark"
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, scenario, missingIdRate]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="HopTrace vs Manual Log Search Benchmark"
    >
      <div
        className="fixed inset-0 bg-black/25 backdrop-blur-[3px]"
        onClick={onClose}
      />

      <div className="relative z-10 w-full max-w-2xl overflow-hidden rounded-2xl border border-black/[0.08] bg-white shadow-[0_24px_60px_rgba(0,0,0,0.16)]">
        <div className="flex items-start justify-between border-b border-black/[0.06] px-6 py-5">
          <div>
            <h2 className="text-[19px] font-semibold tracking-tight text-[#1D1D1F]">
              HopTrace vs. Manual Log Search
            </h2>
            <p className="mt-0.5 text-[12px] text-[#6E6E73]">
              Scenario: <span className="font-medium text-[#1D1D1F]">{scenario}</span> ·
              120 payments · {Math.round(missingIdRate * 100)}% missing/mangled IDs
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close benchmark modal"
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full bg-[#F5F5F7] text-[#6E6E73] transition hover:bg-[#E5E5EA] hover:text-[#1D1D1F]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="px-6 py-6">
          {loading ? (
            <div className="flex h-44 items-center justify-center gap-2 text-[13px] text-[#6E6E73]">
              <Loader2 className="h-4 w-4 animate-spin text-[#0071E3]" />
              Running benchmark on 120 realistic payments…
            </div>
          ) : error ? (
            <div className="rounded-xl bg-[#FDECEC] p-4 text-[13px] text-[#C92A2A]">
              {error}
            </div>
          ) : report ? (
            <div className="space-y-5">
              {/* Speedup callout */}
              <div className="flex items-center justify-between rounded-xl bg-[#EBF3FE] px-4 py-3">
                <div className="flex items-center gap-2 text-[13px] font-medium text-[#0071E3]">
                  <Zap className="h-4 w-4" />
                  Estimated triage speedup over manual exact-ID log search
                </div>
                <span className="tabular-nums text-[18px] font-semibold text-[#0071E3]">
                  {report.speedup_ratio.toLocaleString()}×
                </span>
              </div>

              {/* Comparison table */}
              <div className="overflow-hidden rounded-xl border border-black/[0.06]">
                <table className="w-full text-left text-[13px]">
                  <thead className="bg-[#F5F5F7] text-[11px] font-semibold uppercase tracking-[0.05em] text-[#86868B]">
                    <tr>
                      <th className="px-4 py-3">Metric</th>
                      <th className="px-4 py-3 text-right">
                        HopTrace
                        <span className="ml-1.5 rounded bg-[#EBF7EE] px-1.5 py-0.5 text-[9px] font-semibold text-[#1D7A3A]">
                          Verified
                        </span>
                      </th>
                      <th className="px-4 py-3 text-right">
                        Manual Search
                        <span className="ml-1.5 rounded bg-[#FFF6DF] px-1.5 py-0.5 text-[9px] font-semibold text-[#9A6700]">
                          Modeled
                        </span>
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-black/[0.05]">
                    <tr>
                      <td className="px-4 py-3.5 font-medium text-[#1D1D1F]">
                        Root-Hop Accuracy
                      </td>
                      <td className="px-4 py-3.5 text-right tabular-nums font-semibold text-[#1D7A3A]">
                        {formatPercent(report.root_hop_accuracy, 1)}
                      </td>
                      <td className="px-4 py-3.5 text-right tabular-nums text-[#6E6E73]">
                        {formatPercent(report.manual_baseline_accuracy, 1)}
                      </td>
                    </tr>
                    <tr>
                      <td className="px-4 py-3.5 font-medium text-[#1D1D1F]">
                        Linking Precision / Exact Recall
                      </td>
                      <td className="px-4 py-3.5 text-right tabular-nums font-semibold text-[#0071E3]">
                        {formatPercent(report.linking_precision, 1)}
                      </td>
                      <td className="px-4 py-3.5 text-right tabular-nums text-[#6E6E73]">
                        {formatPercent(
                          report.manual_baseline.manual_link_recall,
                          1
                        )}
                      </td>
                    </tr>
                    <tr>
                      <td className="px-4 py-3.5 font-medium text-[#1D1D1F]">
                        Median Triage Time
                      </td>
                      <td className="px-4 py-3.5 text-right tabular-nums font-semibold text-[#1D1D1F]">
                        {formatMs(report.median_triage_time_ms)}
                      </td>
                      <td className="px-4 py-3.5 text-right tabular-nums text-[#6E6E73]">
                        {report.manual_estimated_triage_sec.toFixed(1)} s
                      </td>
                    </tr>
                    <tr>
                      <td className="px-4 py-3.5 font-medium text-[#1D1D1F]">
                        Resolved Coverage (Honest Uncertainty)
                      </td>
                      <td className="px-4 py-3.5 text-right tabular-nums text-[#1D1D1F]">
                        {formatPercent(report.resolved_rate, 1)} resolved ·{" "}
                        <span className="text-[#9A6700]">
                          {report.uncertain_count} uncertain
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-right tabular-nums text-[#6E6E73]">
                        Guesses on dropped logs
                      </td>
                    </tr>
                    <tr>
                      <td className="px-4 py-3.5 font-medium text-[#1D1D1F]">
                        Fuzzy-Recovered / Missing-ID Breaks
                      </td>
                      <td className="px-4 py-3.5 text-right tabular-nums text-[#1D1D1F]">
                        {report.hoptrace.fuzzy_recovered_count} recovered
                      </td>
                      <td className="px-4 py-3.5 text-right tabular-nums text-[#6E6E73]">
                        {report.manual_baseline.missing_id_breaks} broken chains
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>

              {/* Transparent Model Assumptions */}
              <div className="rounded-xl border border-black/[0.06] bg-[#F5F5F7]/80 p-4">
                <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#6E6E73]">
                  <Info className="h-3.5 w-3.5" />
                  Model Assumptions
                </div>
                <ul className="space-y-1.5 text-[11px] leading-relaxed text-[#6E6E73]">
                  {report.assumptions.map((note, idx) => (
                    <li key={idx} className="flex gap-2">
                      <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-[#86868B]" />
                      <span>{note}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
