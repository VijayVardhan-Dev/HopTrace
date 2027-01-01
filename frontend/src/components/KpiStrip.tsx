import { memo } from "react";
import { formatMs, formatPercent } from "../lib/format";
import type { TraceKPIs } from "../types/hoptrace";
import { ExpressiveShapeBadge, ExpressiveWavyRing } from "./ExpressiveShapes";

interface KpiStripProps {
  kpis: TraceKPIs;
}

export const KpiStrip = memo(function KpiStrip({ kpis }: KpiStripProps) {
  const failedShare =
    kpis.total_traces > 0 ? kpis.failed_traces / kpis.total_traces : 0;
  const accuracy = kpis.root_hop_accuracy ?? 0;
  const accuracyMet =
    kpis.root_hop_accuracy !== null && kpis.root_hop_accuracy >= 0.85;
  const resolvedPct =
    kpis.resolved_rate !== null ? formatPercent(kpis.resolved_rate, 0) : "—";

  return (
    <section className="ht-kpi-grid" aria-label="Key metrics">
      {/* HERO MOMENT #1: Single vibrant primary card with wavy circular ring (inspired by Feeding times + Breathing) */}
      <md-gb-card color="filled" className="m3e-kpi-card m3e-kpi-hero">
        <div className="ht-kpi-hero-inner">
          <div className="ht-kpi-hero-text">
            <span className="m3e-label-lg ht-kpi-hero-label">Accuracy</span>
            <p className="ht-kpi-value m3e-hero-num ht-tabular">
              {formatPercent(kpis.root_hop_accuracy, 1)}
            </p>
            <span className="ht-hero-status m3e-label-sm">
              <md-gb-icon
                className="m3e-icon-filled"
                style={{ "--md-icon-size": "14px" } as React.CSSProperties}
              >
                {accuracyMet ? "verified" : "flag"}
              </md-gb-icon>
              {accuracyMet ? "≥85% goal met" : "Goal ≥85%"} · {resolvedPct} answered
            </span>
          </div>

          <ExpressiveWavyRing
            value={accuracy}
            size={84}
            strokeWidth={6}
            label="Cause accuracy"
          >
            <md-gb-icon
              className="m3e-icon-filled"
              style={{ "--md-icon-size": "24px" } as React.CSSProperties}
            >
              track_changes
            </md-gb-icon>
          </ExpressiveWavyRing>
        </div>
      </md-gb-card>

      {/* Calm harmonious neutral tonal cards with subtle geometric shape accents */}
      <md-gb-card color="filled" className="m3e-kpi-card m3e-kpi-calm">
        <div className="ht-kpi-inner">
          <div className="ht-kpi-top">
            <h3 className="m3e-label-lg">Failed</h3>
            <ExpressiveShapeBadge
              shape="soft-burst"
              size={38}
              className="ht-kpi-shape ht-kpi-shape--error"
            >
              <md-gb-icon
                className="m3e-icon-filled"
                style={{ "--md-icon-size": "18px" } as React.CSSProperties}
              >
                report
              </md-gb-icon>
            </ExpressiveShapeBadge>
          </div>
          <p className="ht-kpi-value ht-tabular">
            <span className="m3e-kpi-num">{kpis.failed_traces}</span>
            <span className="ht-kpi-denom m3e-title-md">
              /{kpis.total_traces}
            </span>
          </p>
          <p className="ht-kpi-meta m3e-label-sm">
            {formatPercent(failedShare, 0)}
            {kpis.uncertain_traces > 0
              ? ` · ${kpis.uncertain_traces} unsure`
              : ""}
          </p>
        </div>
      </md-gb-card>

      <md-gb-card color="filled" className="m3e-kpi-card m3e-kpi-calm">
        <div className="ht-kpi-inner">
          <div className="ht-kpi-top">
            <h3 className="m3e-label-lg">Match rate</h3>
            <ExpressiveShapeBadge
              shape="clover-4"
              size={38}
              className="ht-kpi-shape ht-kpi-shape--secondary"
            >
              <md-gb-icon
                className="m3e-icon-filled"
                style={{ "--md-icon-size": "18px" } as React.CSSProperties}
              >
                call_merge
              </md-gb-icon>
            </ExpressiveShapeBadge>
          </div>
          <p className="ht-kpi-value ht-tabular m3e-kpi-num">
            {formatPercent(kpis.linking_precision, 1)}
          </p>
          <p className="ht-kpi-meta m3e-label-sm">
            {kpis.fuzzy_recovered_count} auto-matched
          </p>
        </div>
      </md-gb-card>

      <md-gb-card color="filled" className="m3e-kpi-card m3e-kpi-calm">
        <div className="ht-kpi-inner">
          <div className="ht-kpi-top">
            <h3 className="m3e-label-lg">Speed</h3>
            <ExpressiveShapeBadge
              shape="slanted"
              size={38}
              className="ht-kpi-shape ht-kpi-shape--tertiary"
            >
              <md-gb-icon
                className="m3e-icon-filled"
                style={{ "--md-icon-size": "18px" } as React.CSSProperties}
              >
                bolt
              </md-gb-icon>
            </ExpressiveShapeBadge>
          </div>
          <p className="ht-kpi-value ht-tabular m3e-kpi-num">
            {formatMs(kpis.median_triage_time_ms)}
          </p>
          <p className="ht-kpi-meta m3e-label-sm">Goal &lt;30s per check</p>
        </div>
      </md-gb-card>
    </section>
  );
});
