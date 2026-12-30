import { useEffect, useRef, useState } from "react";
import {
  HOP_LABELS,
  HOP_ORDER,
  formatCurrency,
  formatMs,
  formatPercent,
  formatTimestamp,
} from "../lib/format";
import type {
  CorrelationIds,
  HopName,
  NormalizedEvent,
  TraceDetailResponse,
} from "../types/hoptrace";
import {
  ExpressiveLoadingIndicator,
  ExpressiveShapeBadge,
  ExpressiveWavyProgress,
} from "./ExpressiveShapes";
import { ManualRawLogsView } from "./ManualRawLogsView";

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

type MdDialogEl = HTMLElement & {
  open: boolean;
};

function statusPillClass(status: NormalizedEvent["status"]): string {
  if (status === "success") return "ht-pill ht-pill--success";
  if (status === "timeout") return "ht-pill ht-pill--warning";
  if (status === "failed") return "ht-pill ht-pill--error";
  return "ht-pill ht-pill--neutral";
}

export function TraceInspector({
  traceId,
  detail,
  loading,
  error,
  onClose,
}: TraceInspectorProps) {
  const dialogRef = useRef<MdDialogEl>(null);
  const autoTabRef = useRef<HTMLElement>(null);
  const manualTabRef = useRef<HTMLElement>(null);
  const [viewMode, setViewMode] = useState<"auto" | "manual">("auto");

  const handleToggleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (
      e.key === "ArrowLeft" ||
      e.key === "ArrowRight" ||
      e.key === "Home" ||
      e.key === "End"
    ) {
      e.preventDefault();
      const next: "auto" | "manual" =
        e.key === "Home"
          ? "auto"
          : e.key === "End"
            ? "manual"
            : viewMode === "auto"
              ? "manual"
              : "auto";
      setViewMode(next);
      (next === "auto" ? autoTabRef : manualTabRef).current?.focus();
    }
  };

  useEffect(() => {
    const el = dialogRef.current;
    if (!el) return;
    if (traceId && !el.open) {
      el.open = true;
    } else if (!traceId && el.open) {
      el.open = false;
    }
  }, [traceId]);

  useEffect(() => {
    const el = dialogRef.current;
    if (!el) return;
    const handleClosed = () => onClose();
    el.addEventListener("closed", handleClosed);
    return () => el.removeEventListener("closed", handleClosed);
  }, [onClose]);

  const events = detail?.events ?? [];
  const verdict = detail?.verdict ?? null;

  const eventsByHop = new Map<HopName, NormalizedEvent[]>();
  for (const ev of events) {
    const bucket = eventsByHop.get(ev.hop) ?? [];
    bucket.push(ev);
    eventsByHop.set(ev.hop, bucket);
  }

  const maxLatency = Math.max(1, ...events.map((ev) => ev.latency_ms ?? 0));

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

  const verdictCardClass = isUncertain
    ? "ht-verdict-card ht-verdict-card--warning"
    : isHealthy
      ? "ht-verdict-card ht-verdict-card--success"
      : "ht-verdict-card";

  const verdictTone = isUncertain
    ? "warning"
    : isHealthy
      ? "success"
      : "error";

  const verdictShape = isUncertain
    ? "cookie-7"
    : isHealthy
      ? "clover-4"
      : "soft-burst";

  const closeSheet = () => {
    if (dialogRef.current) dialogRef.current.open = false;
    else onClose();
  };

  return (
    <md-dialog
      ref={dialogRef}
      className="ht-side-sheet"
      noFocusTrap
      aria-label={traceId ? `Trace inspector for ${traceId}` : "Trace inspector"}
    >
      <div slot="headline" className="ht-dialog-headline">
        <div>
          <div className="ht-cell-inline" style={{ flexWrap: "wrap" }}>
            <span className="m3e-title-lg ht-mono">{traceId ?? "Trace"}</span>
            {detail && (
              <span className="ht-pill ht-pill--primary m3e-label-sm">
                {detail.link_method} · {formatPercent(detail.link_confidence, 0)}
              </span>
            )}
          </div>
          {firstEvent && (
            <p className="ht-dialog-subtitle m3e-body-sm ht-tabular">
              {firstEvent.merchant_id} ·{" "}
              {formatCurrency(firstEvent.amount, firstEvent.currency)} ·{" "}
              {formatTimestamp(firstEvent.timestamp_utc)}
            </p>
          )}
        </div>
        <md-gb-icon-button
          color="tonal"
          size="sm"
          aria-label="Close trace inspector"
          onClick={closeSheet}
        >
          <md-gb-icon>close</md-gb-icon>
        </md-gb-icon-button>
      </div>

      <div slot="content" className="ht-dialog-content">
        <div
          className="m3e-connected-group"
          role="tablist"
          aria-label="Trace view mode"
          onKeyDown={handleToggleKeyDown}
        >
          <md-gb-button
            ref={autoTabRef}
            color={viewMode === "auto" ? "filled" : "tonal"}
            size="xs"
            type="toggle"
            selected={viewMode === "auto"}
            data-active={viewMode === "auto" ? "true" : "false"}
            role="tab"
            aria-selected={viewMode === "auto"}
            aria-controls="trace-panel-auto"
            tabIndex={viewMode === "auto" ? 0 : -1}
            onClick={() => setViewMode("auto")}
          >
            <span>Auto (HopTrace) · 0.26 ms</span>
          </md-gb-button>
          <md-gb-button
            ref={manualTabRef}
            color={viewMode === "manual" ? "filled" : "tonal"}
            size="xs"
            type="toggle"
            selected={viewMode === "manual"}
            data-active={viewMode === "manual" ? "true" : "false"}
            role="tab"
            aria-selected={viewMode === "manual"}
            aria-controls="trace-panel-manual"
            tabIndex={viewMode === "manual" ? 0 : -1}
            onClick={() => setViewMode("manual")}
          >
            <span>Manual (Raw Logs) · ~72 s est.</span>
          </md-gb-button>
        </div>
        {loading ? (
          <div className="ht-dialog-loading m3e-body-md">
            <ExpressiveLoadingIndicator size={56} label="Loading trace timeline" />
            <span>Loading trace timeline…</span>
          </div>
        ) : error ? (
          <md-gb-card color="filled" className="ht-error-card" role="alert">
            <div className="ht-error-inner m3e-body-md">
              <md-gb-icon className="m3e-icon-filled">error</md-gb-icon>
              <span>{error}</span>
            </div>
          </md-gb-card>
        ) : detail ? (
          viewMode === "manual" ? (
            <ManualRawLogsView events={events} />
          ) : (
            <div id="trace-panel-auto" role="tabpanel" style={{ display: "contents" }}>
            <md-gb-card
              color="filled"
              className={verdictCardClass}
              aria-label="Verdict summary"
            >
              <div className="ht-verdict-inner">
                <div className="ht-verdict-head">
                  <div className="ht-verdict-title">
                    <ExpressiveShapeBadge
                      shape={verdictShape}
                      size={50}
                      className="ht-verdict-shape"
                    >
                      <md-gb-icon className="m3e-icon-filled">
                        {isUncertain
                          ? "warning"
                          : isHealthy
                            ? "verified"
                            : "gpp_maybe"}
                      </md-gb-icon>
                    </ExpressiveShapeBadge>
                    <div>
                      <p className="m3e-label-md">Attributed root hop</p>
                      <h3 className="m3e-headline-sm">
                        {verdict ? HOP_LABELS[verdict.root_hop] : "Pending"}
                      </h3>
                    </div>
                  </div>
                  {verdict && (
                    <span className="ht-pill ht-pill--surface m3e-label-md ht-tabular">
                      {formatPercent(verdict.confidence, 0)} conf
                    </span>
                  )}
                </div>

                {verdict && (
                  <>
                    <ExpressiveWavyProgress
                      value={verdict.confidence}
                      tone={verdictTone}
                      height={10}
                      label="Verdict confidence"
                    />
                    <p className="m3e-body-md">{verdict.reason}</p>
                    <p className="m3e-body-sm ht-tabular">
                      Triaged in {formatMs(verdict.triage_time_ms)}
                      {detail.ground_truth
                        ? ` · Scenario: ${detail.ground_truth.scenario_name}`
                        : ""}
                    </p>
                  </>
                )}
              </div>
            </md-gb-card>

            <section
              className="ht-waterfall-section"
              aria-label="4-Hop Chronological Waterfall"
            >
              <h3 className="m3e-title-md">4-hop chronological waterfall</h3>

              <div className="ht-waterfall-section" style={{ gap: "6px" }}>
                {HOP_ORDER.map((hop, hopIdx) => {
                  const hopEvents = eventsByHop.get(hop) ?? [];
                  const isRootHop = verdict?.root_hop === hop;
                  const hasSkew = skewedHops.has(hop);

                  if (hopEvents.length === 0) {
                    return (
                      <md-gb-card
                        key={hop}
                        color="filled"
                        className="ht-hop-step"
                      >
                        <div className="ht-hop-step-inner">
                          <div className="ht-hop-step-head">
                            <div className="ht-cell-inline">
                              <span className="ht-step-num ht-step-num--empty m3e-label-md">
                                —
                              </span>
                              <strong className="m3e-title-sm">
                                {HOP_LABELS[hop]}
                              </strong>
                            </div>
                            <span className="ht-pill ht-pill--neutral m3e-label-sm">
                              Missing / unlinked
                            </span>
                          </div>
                          <p
                            className="ht-cell-muted m3e-body-sm"
                            style={{ margin: 0 }}
                          >
                            Not executed or log missing / unlinked
                          </p>
                        </div>
                      </md-gb-card>
                    );
                  }

                  return hopEvents.map((ev, idx) => {
                    const isRetry = hopEvents.length > 1;
                    const isRootCard =
                      isRootHop && idx === hopEvents.length - 1;
                    return (
                      <md-gb-card
                        key={ev.event_id}
                        color="filled"
                        className="ht-hop-step"
                        data-root-hop={isRootCard}
                      >
                        <div className="ht-hop-step-inner">
                          <div className="ht-hop-step-head">
                            <div
                              className="ht-cell-inline"
                              style={{ flexWrap: "wrap" }}
                            >
                              <span
                                className={`ht-step-num m3e-label-md ${
                                  isRootCard ? "ht-step-num--root" : ""
                                }`}
                              >
                                {hopIdx + 1}
                              </span>
                              <strong className="m3e-title-sm">
                                {HOP_LABELS[hop]}
                              </strong>
                              {isRootCard && (
                                <span className="ht-pill ht-pill--surface m3e-label-sm">
                                  Root Hop
                                </span>
                              )}
                              {isRetry && (
                                <span className="ht-pill ht-pill--primary m3e-label-sm">
                                  <md-gb-icon
                                    style={
                                      { "--md-icon-size": "14px" } as React.CSSProperties
                                    }
                                  >
                                    refresh
                                  </md-gb-icon>
                                  Attempt {idx + 1}
                                </span>
                              )}
                              {hasSkew && idx === 0 && (
                                <span className="ht-pill ht-pill--warning m3e-label-sm">
                                  <md-gb-icon
                                    className="m3e-icon-filled"
                                    style={
                                      { "--md-icon-size": "14px" } as React.CSSProperties
                                    }
                                  >
                                    schedule
                                  </md-gb-icon>
                                  Clock Skew Detected
                                </span>
                              )}
                            </div>
                            <span
                              className={`${statusPillClass(ev.status)} m3e-label-sm`}
                            >
                              {ev.status}
                            </span>
                          </div>

                          <div className="ht-hop-step-head m3e-body-sm">
                            <span className="ht-mono">
                              {ev.error_code ?? "OK"}
                            </span>
                            <span className="ht-mono" style={{ opacity: 0.72 }}>
                              {formatTimestamp(ev.timestamp_utc)}
                            </span>
                          </div>

                          {ev.error_message && (
                            <p className="m3e-body-sm" style={{ margin: 0 }}>
                              {ev.error_message}
                            </p>
                          )}

                          <div className="ht-latency-row">
                            <ExpressiveWavyProgress
                              value={Math.min(1, ev.latency_ms / maxLatency)}
                              tone={isRootCard ? "error" : "primary"}
                              height={10}
                              label={`${HOP_LABELS[hop]} latency`}
                            />
                            <span className="m3e-label-sm ht-mono">
                              {ev.latency_ms} ms
                            </span>
                          </div>

                          <p
                            className="m3e-body-sm ht-mono"
                            style={{ margin: 0, opacity: 0.72 }}
                          >
                            {ev.masked_customer_ref}
                          </p>

                          <dl className="ht-corr-grid m3e-body-sm">
                            {CORR_KEYS.map(({ key, label }) => {
                              const val = ev.correlation_ids[key];
                              return (
                                <div key={key} className="ht-corr-item">
                                  <dt className="ht-mono">{label}:</dt>
                                  <dd
                                    className={
                                      val ? "ht-mono" : "ht-corr-missing"
                                    }
                                    title={val ?? "missing"}
                                  >
                                    {val ?? "missing"}
                                  </dd>
                                </div>
                              );
                            })}
                          </dl>
                        </div>
                      </md-gb-card>
                    );
                  });
                })}
              </div>
            </section>

            {verdict && verdict.evidence.length > 0 && (
              <section
                className="ht-waterfall-section"
                aria-label="Evidence and correlation clues"
              >
                <h3 className="m3e-title-md">
                  Evidence &amp; correlation clues
                </h3>
                <md-gb-list segmented className="ht-waterfall-list">
                  {verdict.evidence.map((item, i) => (
                    <md-gb-list-item key={`${i}-${item}`} non-interactive>
                      <md-gb-icon slot="leading" className="m3e-icon-filled">
                        fact_check
                      </md-gb-icon>
                      <span className="m3e-body-md">{item}</span>
                    </md-gb-list-item>
                  ))}
                </md-gb-list>
              </section>
            )}
            </div>
          )
        ) : null}
      </div>

      <div slot="actions">
        <md-gb-button color="tonal" size="sm" onClick={closeSheet}>
          <span>Close</span>
        </md-gb-button>
      </div>
    </md-dialog>
  );
}
