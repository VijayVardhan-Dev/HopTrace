import { useCallback, useEffect, useRef, useState } from "react";
import { getBenchmark } from "../lib/api";
import { formatMs, formatPercent } from "../lib/format";
import {
  GUARDRAIL_CONFIGS,
  type BenchmarkReport,
  type GuardrailMode,
  type ScenarioPreset,
} from "../types/hoptrace";
import {
  ExpressiveLoadingIndicator,
  ExpressiveShapeBadge,
} from "./ExpressiveShapes";

interface BenchmarkModalProps {
  open: boolean;
  scenario: ScenarioPreset;
  missingIdRate: number;
  onClose: () => void;
}

type MdDialogEl = HTMLElement & { open: boolean };

function formatDeltaPct(current: number, other: number | undefined): string | null {
  if (other === undefined) return null;
  const diff = (current - other) * 100;
  if (Math.abs(diff) < 0.05) return "0.0%";
  return `${diff > 0 ? "+" : ""}${diff.toFixed(1)}%`;
}

function formatDeltaInt(current: number, other: number | undefined): string | null {
  if (other === undefined) return null;
  const diff = current - other;
  if (diff === 0) return "0";
  return `${diff > 0 ? "+" : ""}${diff}`;
}

export function BenchmarkModal({
  open,
  scenario,
  missingIdRate,
  onClose,
}: BenchmarkModalProps) {
  const dialogRef = useRef<MdDialogEl>(null);
  const [activeMode, setActiveMode] = useState<GuardrailMode>("strict");
  const [isRunning, setIsRunning] = useState(false);
  const [resultsByMode, setResultsByMode] = useState<
    Partial<Record<GuardrailMode, BenchmarkReport>>
  >({});
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const el = dialogRef.current;
    if (!el) return;
    if (open && !el.open) {
      el.open = true;
    } else if (!open && el.open) {
      el.open = false;
    }
  }, [open]);

  useEffect(() => {
    const el = dialogRef.current;
    if (!el) return;
    const handleClosed = () => onClose();
    el.addEventListener("closed", handleClosed);
    return () => el.removeEventListener("closed", handleClosed);
  }, [onClose]);

  // Clear cached mode results when scenario or missing-ID rate changes
  useEffect(() => {
    setResultsByMode({});
    setError(null);
  }, [scenario, missingIdRate]);

  const runForMode = useCallback(
    async (mode: GuardrailMode, forceRefresh = false) => {
      if (!forceRefresh && resultsByMode[mode]) {
        return;
      }
      const cfg = GUARDRAIL_CONFIGS[mode];
      setIsRunning(true);
      setError(null);
      try {
        const data = await getBenchmark({
          scenario,
          num_payments: 120,
          missing_id_rate: missingIdRate,
          seed: 42,
          guardrail_mode: mode,
          fuzzy_margin: cfg.fuzzyMargin,
          min_confidence: cfg.minConfidence,
          auto_merge_enabled: cfg.autoMergeEnabled,
        });
        setResultsByMode((prev) => ({ ...prev, [mode]: data }));
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "Failed to run benchmark"
        );
      } finally {
        setIsRunning(false);
      }
    },
    [scenario, missingIdRate, resultsByMode]
  );

  useEffect(() => {
    if (!open) return;
    if (!resultsByMode[activeMode]) {
      void runForMode(activeMode);
    }
  }, [open, activeMode, resultsByMode, runForMode]);

  const handleSelectMode = (mode: GuardrailMode) => {
    if (isRunning || mode === activeMode) return;
    setError(null);
    setActiveMode(mode);
  };

  const closeDialog = () => {
    if (dialogRef.current) dialogRef.current.open = false;
    else onClose();
  };

  const report = resultsByMode[activeMode] ?? null;
  const otherMode: GuardrailMode = activeMode === "strict" ? "relaxed" : "strict";
  const otherReport = resultsByMode[otherMode] ?? null;
  const activeCfg = GUARDRAIL_CONFIGS[activeMode];

  const matchRate = report
    ? (report.match_rate ?? report.linking_precision)
    : null;
  const otherMatchRate = otherReport
    ? (otherReport.match_rate ?? otherReport.linking_precision)
    : undefined;
  const falseMerges = report ? (report.false_merges ?? 0) : 0;
  const otherFalseMerges = otherReport
    ? (otherReport.false_merges ?? 0)
    : undefined;
  const gate02Passed =
    report !== null
      ? (report.gate_02_passed ?? (matchRate !== null && matchRate >= 0.95))
      : true;

  const resolvedDelta = report
    ? formatDeltaPct(report.resolved_rate, otherReport?.resolved_rate)
    : null;
  const matchDelta =
    matchRate !== null ? formatDeltaPct(matchRate, otherMatchRate) : null;
  const falseMergeDelta = report
    ? formatDeltaInt(falseMerges, otherFalseMerges)
    : null;

  return (
    <md-dialog
      ref={dialogRef}
      className="ht-dialog"
      aria-label="HopTrace vs Manual Log Search Benchmark"
    >
      <div slot="headline" className="ht-dialog-headline">
        <div>
          <span className="m3e-headline-sm">Benchmark</span>
          <p className="ht-dialog-subtitle m3e-body-sm">
            <span className="ht-mono">{scenario}</span> · 120 payments ·{" "}
            {Math.round(missingIdRate * 100)}% missing
          </p>
        </div>
        <md-gb-icon-button
          color="tonal"
          size="sm"
          aria-label="Close benchmark modal"
          onClick={closeDialog}
        >
          <md-gb-icon>close</md-gb-icon>
        </md-gb-icon-button>
      </div>

      <div slot="content" className="ht-dialog-content">
        {/* Safe / Strict vs. Relaxed Guardrail Toggle */}
        <section
          aria-label="Guardrail mode toggle"
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "12px",
            marginBottom: "14px",
            padding: "10px 14px",
            borderRadius: "16px",
            background: "var(--md-sys-color-surface-container, #f3edf7)",
          }}
        >
          <div style={{ display: "flex", flexDirection: "column", gap: "2px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <span className="m3e-title-sm">Guardrail Mode</span>
              <span className="ht-pill ht-pill--neutral m3e-label-sm">
                margin {activeCfg.fuzzyMargin} · conf ≥ {activeCfg.minConfidence} ·{" "}
                {activeCfg.autoMergeEnabled ? "auto-merge on" : "auto-merge off"}
              </span>
            </div>
            <span className="m3e-body-sm" style={{ opacity: 0.78 }}>
              {activeCfg.description}
            </span>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <div
              role="group"
              aria-label="Guardrail sensitivity"
              style={{
                display: "inline-flex",
                gap: "4px",
                padding: "3px",
                borderRadius: "999px",
                background: "var(--md-sys-color-surface-container-high, #e6e0e9)",
              }}
            >
              {(["strict", "relaxed"] as const).map((mode) => {
                const selected = activeMode === mode;
                const cfg = GUARDRAIL_CONFIGS[mode];
                return (
                  <md-gb-button
                    key={mode}
                    color={selected ? "filled" : "text"}
                    size="sm"
                    disabled={isRunning}
                    aria-pressed={selected}
                    onClick={() => handleSelectMode(mode)}
                  >
                    <md-gb-icon slot="leading-icon">
                      {mode === "strict" ? "verified_user" : "warning"}
                    </md-gb-icon>
                    <span>{cfg.label}</span>
                  </md-gb-button>
                );
              })}
            </div>

            <md-gb-icon-button
              color="tonal"
              size="sm"
              disabled={isRunning}
              aria-label="Re-run active guardrail mode"
              title="Re-run batch for active mode"
              onClick={() => void runForMode(activeMode, true)}
            >
              <md-gb-icon>refresh</md-gb-icon>
            </md-gb-icon-button>
          </div>
        </section>

        {isRunning && (
          <div
            className="ht-dialog-loading m3e-body-md"
            style={{ padding: "18px 0" }}
            role="status"
          >
            <ExpressiveLoadingIndicator
              size={44}
              label={`Running ${activeCfg.label}`}
            />
            <span>
              Running {activeCfg.label} guardrail on 120 payments…
            </span>
          </div>
        )}

        {error ? (
          <md-gb-card color="filled" className="ht-error-card" role="alert">
            <div className="ht-error-inner m3e-body-md">
              <md-gb-icon className="m3e-icon-filled">error</md-gb-icon>
              <span>{error}</span>
            </div>
          </md-gb-card>
        ) : report && !isRunning ? (
          <>
            {/* Gate 02 Warning Banner when match_rate < 95% */}
            {!gate02Passed && (
              <md-gb-card
                color="filled"
                className="ht-error-card"
                role="alert"
                style={{ marginBottom: "14px" }}
              >
                <div className="ht-error-inner m3e-body-md">
                  <md-gb-icon className="m3e-icon-filled">gpp_bad</md-gb-icon>
                  <div>
                    <div className="m3e-title-sm">
                      Gate 02 Failed — Match Rate below 95% (
                      {formatPercent(matchRate, 1)})
                    </div>
                    <div className="m3e-body-sm">
                      {activeMode === "relaxed" ? (
                        <>
                          Loosening the fuzzy guardrail produced{" "}
                          <strong>{falseMerges} false merges</strong> across
                          unrelated payments. Switch back to{" "}
                          <strong>Safe / Strict</strong> to enforce Gate 02.
                        </>
                      ) : (
                        <>
                          Safe / Strict produced{" "}
                          <strong>{falseMerges} false merges</strong> across
                          unrelated payments, so this batch still misses the
                          Gate 02 threshold.
                        </>
                      )}
                    </div>
                  </div>
                </div>
              </md-gb-card>
            )}

            {/* Gate 02 Trade-Off KPI Cards */}
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))",
                gap: "10px",
                marginBottom: "14px",
              }}
            >
              <md-gb-card color="outlined" style={{ padding: "12px 14px" }}>
                <div className="m3e-label-md" style={{ opacity: 0.72 }}>
                  Resolved Rate
                </div>
                <div
                  className="m3e-headline-sm ht-tabular"
                  style={{ marginTop: "4px" }}
                >
                  {formatPercent(report.resolved_rate, 1)}
                </div>
                <div
                  className="m3e-body-sm ht-tabular"
                  style={{ marginTop: "4px", opacity: 0.8 }}
                >
                  {report.deferred_count ?? report.uncertain_count} deferred
                  {resolvedDelta ? ` · Δ ${resolvedDelta}` : ""}
                </div>
              </md-gb-card>

              <md-gb-card color="outlined" style={{ padding: "12px 14px" }}>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "6px",
                  }}
                >
                  <span className="m3e-label-md" style={{ opacity: 0.72 }}>
                    Match Rate
                  </span>
                  <span
                    className={`ht-pill m3e-label-sm ${
                      gate02Passed ? "ht-pill--success" : "ht-pill--error"
                    }`}
                  >
                    {gate02Passed ? "Gate 02 ≥ 95%" : "Gate 02 Failed"}
                  </span>
                </div>
                <div
                  className="m3e-headline-sm ht-tabular"
                  style={{ marginTop: "4px" }}
                >
                  {formatPercent(matchRate, 1)}
                </div>
                <div
                  className="m3e-body-sm ht-tabular"
                  style={{ marginTop: "4px", opacity: 0.8 }}
                >
                  Threshold ≥ 95%
                  {matchDelta ? ` · Δ ${matchDelta}` : ""}
                </div>
              </md-gb-card>

              <md-gb-card color="outlined" style={{ padding: "12px 14px" }}>
                <div className="m3e-label-md" style={{ opacity: 0.72 }}>
                  False Merges
                </div>
                <div
                  className="m3e-headline-sm ht-tabular"
                  style={{
                    marginTop: "4px",
                    color:
                      falseMerges > 0
                        ? "var(--md-sys-color-error, #b3261e)"
                        : undefined,
                  }}
                >
                  {falseMerges}
                </div>
                <div
                  className="m3e-body-sm ht-tabular"
                  style={{ marginTop: "4px", opacity: 0.8 }}
                >
                  {formatMs(
                    report.pipeline_ms_per_trace ?? report.median_triage_time_ms
                  )}
                  /trace
                  {falseMergeDelta ? ` · Δ ${falseMergeDelta}` : ""}
                </div>
              </md-gb-card>
            </div>

            <md-gb-card color="filled" className="ht-speedup-card">
              <div className="ht-speedup-inner">
                <div className="ht-speedup-label m3e-title-sm">
                  <ExpressiveShapeBadge
                    shape="sunny"
                    size={46}
                    className="ht-speedup-shape"
                  >
                    <md-gb-icon className="m3e-icon-filled">bolt</md-gb-icon>
                  </ExpressiveShapeBadge>
                  <div>
                    <div>Estimated time saved per payment</div>
                    <div className="m3e-body-sm" style={{ opacity: 0.78 }}>
                      Manual lookup estimate vs. full in-memory check
                    </div>
                  </div>
                </div>
                <span className="m3e-headline-lg ht-tabular">
                  ~{Math.round(report.manual_estimated_triage_sec)}s →{" "}
                  {formatMs(
                    report.pipeline_ms_per_trace ?? report.median_triage_time_ms
                  )}
                </span>
              </div>
            </md-gb-card>

            <div className="ht-table-scroll" style={{ padding: 0 }}>
              <table className="ht-data-table">
                <thead>
                  <tr className="m3e-label-lg">
                    <th>Metric</th>
                    <th>HopTrace ({activeCfg.label})</th>
                    <th>Manual (est.)</th>
                  </tr>
                </thead>
                <tbody className="m3e-body-md">
                  <tr>
                    <td>Cause accuracy</td>
                    <td className="ht-tabular m3e-title-sm">
                      {formatPercent(report.root_hop_accuracy, 1)}
                    </td>
                    <td className="ht-tabular">
                      {formatPercent(report.manual_baseline_accuracy, 1)}
                    </td>
                  </tr>
                  <tr>
                    <td>Log match rate</td>
                    <td className="ht-tabular m3e-title-sm">
                      {formatPercent(matchRate, 1)}
                    </td>
                    <td className="ht-tabular">
                      {formatPercent(
                        report.manual_baseline.manual_link_recall,
                        1
                      )}
                    </td>
                  </tr>
                  <tr>
                    <td>Clear answers</td>
                    <td className="ht-tabular">
                      {formatPercent(report.resolved_rate, 1)} answered ·{" "}
                      <span className="ht-pill ht-pill--warning m3e-label-sm">
                        {report.uncertain_count} unsure
                      </span>
                    </td>
                    <td className="ht-cell-muted">Guesses on missing logs</td>
                  </tr>
                  <tr>
                    <td>Pipeline time / payment</td>
                    <td className="ht-mono ht-tabular m3e-title-sm">
                      {formatMs(
                        report.pipeline_ms_per_trace ??
                          report.median_triage_time_ms
                      )}
                    </td>
                    <td className="ht-mono ht-tabular">
                      {report.manual_estimated_triage_sec.toFixed(0)} s
                    </td>
                  </tr>
                  <tr>
                    <td>Rule check only (CPU)</td>
                    <td className="ht-mono ht-tabular">
                      {formatMs(report.median_triage_time_ms)}
                    </td>
                    <td className="ht-cell-muted">—</td>
                  </tr>
                  <tr>
                    <td>Auto-matched / broken chains</td>
                    <td className="ht-tabular">
                      {report.hoptrace.fuzzy_recovered_count} matched
                    </td>
                    <td className="ht-tabular">
                      {report.manual_baseline.missing_id_breaks} broken IDs
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            <section
              className="ht-waterfall-section"
              aria-label="How this is calculated"
            >
              <h3 className="m3e-title-sm">How this is calculated</h3>
              <md-gb-list segmented className="ht-waterfall-list">
                {report.assumptions.map((note, idx) => (
                  <md-gb-list-item key={idx} non-interactive>
                    <md-gb-icon slot="leading" className="m3e-icon-filled">
                      info
                    </md-gb-icon>
                    <span className="m3e-body-sm">{note}</span>
                  </md-gb-list-item>
                ))}
              </md-gb-list>
            </section>
          </>
        ) : null}
      </div>

      <div slot="actions">
        <md-gb-button color="tonal" size="sm" onClick={closeDialog}>
          <span>Close</span>
        </md-gb-button>
      </div>
    </md-dialog>
  );
}
