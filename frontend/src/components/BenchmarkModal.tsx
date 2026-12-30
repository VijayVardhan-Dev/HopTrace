import { useEffect, useRef, useState } from "react";
import { getBenchmark } from "../lib/api";
import { formatMs, formatPercent } from "../lib/format";
import type { BenchmarkReport, ScenarioPreset } from "../types/hoptrace";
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

export function BenchmarkModal({
  open,
  scenario,
  missingIdRate,
  onClose,
}: BenchmarkModalProps) {
  const dialogRef = useRef<MdDialogEl>(null);
  const [report, setReport] = useState<BenchmarkReport | null>(null);
  const [loading, setLoading] = useState(false);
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

  const closeDialog = () => {
    if (dialogRef.current) dialogRef.current.open = false;
    else onClose();
  };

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
        {loading ? (
          <div className="ht-dialog-loading m3e-body-md">
            <ExpressiveLoadingIndicator
              size={60}
              label="Running benchmark"
            />
            <span>Running benchmark on 120 realistic payments…</span>
          </div>
        ) : error ? (
          <md-gb-card color="filled" className="ht-error-card" role="alert">
            <div className="ht-error-inner m3e-body-md">
              <md-gb-icon className="m3e-icon-filled">error</md-gb-icon>
              <span>{error}</span>
            </div>
          </md-gb-card>
        ) : report ? (
          <>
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
                  <span>Estimated speedup vs. manual search</span>
                </div>
                <span className="m3e-display-sm ht-tabular">
                  {report.speedup_ratio.toLocaleString()}×
                </span>
              </div>
            </md-gb-card>

            <div className="ht-table-scroll" style={{ padding: 0 }}>
              <table className="ht-data-table">
                <thead>
                  <tr className="m3e-label-lg">
                    <th>Metric</th>
                    <th>HopTrace</th>
                    <th>Manual</th>
                  </tr>
                </thead>
                <tbody className="m3e-body-md">
                  <tr>
                    <td>Root-hop accuracy</td>
                    <td className="ht-tabular m3e-title-sm">
                      {formatPercent(report.root_hop_accuracy, 1)}
                    </td>
                    <td className="ht-tabular">
                      {formatPercent(report.manual_baseline_accuracy, 1)}
                    </td>
                  </tr>
                  <tr>
                    <td>Linking precision / exact recall</td>
                    <td className="ht-tabular m3e-title-sm">
                      {formatPercent(report.linking_precision, 1)}
                    </td>
                    <td className="ht-tabular">
                      {formatPercent(
                        report.manual_baseline.manual_link_recall,
                        1
                      )}
                    </td>
                  </tr>
                  <tr>
                    <td>Resolved coverage (honest uncertainty)</td>
                    <td className="ht-tabular">
                      {formatPercent(report.resolved_rate, 1)} resolved ·{" "}
                      <span className="ht-pill ht-pill--warning m3e-label-sm">
                        {report.uncertain_count} uncertain
                      </span>
                    </td>
                    <td className="ht-cell-muted">Guesses on dropped logs</td>
                  </tr>
                  <tr>
                    <td>Median triage time</td>
                    <td className="ht-mono ht-tabular m3e-title-sm">
                      {formatMs(report.median_triage_time_ms)}
                    </td>
                    <td className="ht-mono ht-tabular">
                      {report.manual_estimated_triage_sec.toFixed(1)} s
                    </td>
                  </tr>
                  <tr>
                    <td>Fuzzy-recovered / missing-ID breaks</td>
                    <td className="ht-tabular">
                      {report.hoptrace.fuzzy_recovered_count} recovered
                    </td>
                    <td className="ht-tabular">
                      {report.manual_baseline.missing_id_breaks} broken chains
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            <section
              className="ht-waterfall-section"
              aria-label="Model Assumptions"
            >
              <h3 className="m3e-title-sm">Model assumptions</h3>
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
