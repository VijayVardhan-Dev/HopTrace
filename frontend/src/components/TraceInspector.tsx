import { Suspense, lazy, useEffect, useRef, useState } from "react";
import { Check, Copy, Info, RotateCcw } from "lucide-react";
import {
  buildTraceEscalationBrief,
  copyToClipboard,
} from "../lib/escalationBrief";
import {
  HOP_LABELS,
  HOP_ORDER,
  HOP_SHORT_LABELS,
  LINK_LABELS,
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
const ManualRawLogsView = lazy(() =>
  import("./ManualRawLogsView").then((m) => ({ default: m.ManualRawLogsView }))
);

interface TraceInspectorProps {
  traceId: string | null;
  detail: TraceDetailResponse | null;
  loading: boolean;
  error: string | null;
  onClose: () => void;
}

const CORR_KEYS: readonly { key: keyof CorrelationIds; label: string }[] = [
  { key: "order_id", label: "Order ID" },
  { key: "gateway_txn_id", label: "Gateway ID" },
  { key: "fraud_ref_id", label: "Fraud ID" },
  { key: "bank_rrn", label: "Bank Ref" },
];

type BridgeKind = "exact" | "fuzzy" | "missing";

function getBridgeBetween(
  fromHop: HopName,
  toHop: HopName,
  eventsByHop: Map<HopName, NormalizedEvent[]>
): { kind: BridgeKind; label: string } {
  const fromEvents = eventsByHop.get(fromHop) ?? [];
  const toEvents = eventsByHop.get(toHop) ?? [];
  if (fromEvents.length === 0 || toEvents.length === 0) {
    return { kind: "missing", label: "No log" };
  }
  const bridgeKeys: readonly (keyof CorrelationIds)[] =
    fromHop === "checkout" && toHop === "payment_gateway"
      ? ["order_id"]
      : ["gateway_txn_id"];

  for (const key of bridgeKeys) {
    const left = new Set(
      fromEvents
        .map((e) => e.correlation_ids[key])
        .filter((v): v is string => Boolean(v))
    );
    const right = new Set(
      toEvents
        .map((e) => e.correlation_ids[key])
        .filter((v): v is string => Boolean(v))
    );
    for (const v of left) {
      if (right.has(v)) {
        return {
          kind: "exact",
          label: key === "order_id" ? "Order ID" : "Gateway ID",
        };
      }
    }
  }
  return { kind: "fuzzy", label: "Auto-matched" };
}

function formatCustomerRef(raw: string): string {
  const parts = raw.split("|").map((p) => {
    const idx = p.indexOf(":");
    return idx >= 0 ? p.slice(idx + 1) : p;
  });
  return parts.filter(Boolean).join(" · ");
}

function expectedBridgeKey(hop: HopName): { key: keyof CorrelationIds; label: string } | null {
  if (hop === "payment_gateway") return { key: "order_id", label: "Order ID" };
  if (hop === "fraud_engine" || hop === "bank_api") {
    return { key: "gateway_txn_id", label: "Gateway ID" };
  }
  return null;
}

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
  const copyTimerRef = useRef<number | null>(null);
  const [copiedBrief, setCopiedBrief] = useState(false);
  const autoTabRef = useRef<HTMLElement>(null);
  const manualTabRef = useRef<HTMLElement>(null);
  const [viewMode, setViewMode] = useState<"auto" | "manual">("auto");
  const [animStep, setAnimStep] = useState<number>(4);
  const [replayNonce, setReplayNonce] = useState<number>(0);
  const [showLegend, setShowLegend] = useState<boolean>(false);

  useEffect(() => {
    setCopiedBrief(false);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
  }, [traceId]);

  useEffect(() => {
    if (!traceId || !detail || viewMode !== "auto") return;
    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (prefersReduced) {
      setAnimStep(4);
      return;
    }
    setAnimStep(0);
    const timers = [
      window.setTimeout(() => setAnimStep(1), 160),
      window.setTimeout(() => setAnimStep(2), 520),
      window.setTimeout(() => setAnimStep(3), 880),
      window.setTimeout(() => setAnimStep(4), 1240),
    ];
    return () => {
      timers.forEach((id) => window.clearTimeout(id));
    };
  }, [traceId, detail?.trace.trace_id, viewMode, replayNonce]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const handleCopyBrief = async () => {
    if (!detail) return;
    const brief = buildTraceEscalationBrief(detail);
    const ok = await copyToClipboard(brief);
    if (!ok) return;
    setCopiedBrief(true);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => {
      setCopiedBrief(false);
      copyTimerRef.current = null;
    }, 2000);
  };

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
      aria-label={traceId ? `Payment details for ${traceId}` : "Payment details"}
    >
      <div slot="headline" className="ht-dialog-headline">
        <div>
          <div className="ht-cell-inline" style={{ flexWrap: "wrap" }}>
            <span className="m3e-title-lg ht-mono">{traceId ?? "Payment"}</span>
            {detail && (
              <span className="ht-pill ht-pill--primary m3e-label-sm">
                {LINK_LABELS[detail.link_method]} ·{" "}
                {formatPercent(detail.link_confidence, 0)}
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
        <div className="ht-cell-inline" style={{ flexShrink: 0 }}>
          {detail && (
            <md-gb-button
              color="tonal"
              size="xs"
              aria-label="Copy escalation brief"
              onClick={(e: React.MouseEvent) => {
                e.stopPropagation();
                void handleCopyBrief();
              }}
            >
              {copiedBrief ? (
                <Check size={14} aria-hidden="true" />
              ) : (
                <Copy size={14} aria-hidden="true" />
              )}
              <span>{copiedBrief ? "Copied" : "Copy brief"}</span>
            </md-gb-button>
          )}
          <md-gb-icon-button
            color="tonal"
            size="sm"
            aria-label="Close payment details"
            onClick={closeSheet}
          >
            <md-gb-icon>close</md-gb-icon>
          </md-gb-icon-button>
        </div>
      </div>

      <div slot="content" className="ht-dialog-content">
        <div
          className="m3e-connected-group ht-inspector-tabs"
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
            <span>
              Auto (HopTrace)
              <span className="ht-tab-meta"> · 0.26 ms</span>
            </span>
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
            <span>
              Manual (Raw Logs)
              <span className="ht-tab-meta"> · ~72 s est.</span>
            </span>
          </md-gb-button>
        </div>
        {loading ? (
          <div className="ht-dialog-loading m3e-body-md">
            <ExpressiveLoadingIndicator size={56} label="Loading payment steps" />
            <span>Loading payment steps…</span>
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
            <Suspense
              fallback={
                <div className="ht-dialog-loading m3e-body-sm">
                  <ExpressiveLoadingIndicator size={40} label="Loading raw logs" />
                  <span>Loading raw logs…</span>
                </div>
              }
            >
              <ManualRawLogsView events={events} />
            </Suspense>
          ) : (
            <div id="trace-panel-auto" role="tabpanel" style={{ display: "contents" }}>
            <md-gb-card
              color="filled"
              className={verdictCardClass}
              aria-label="Likely cause"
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
                      <p className="m3e-label-md">Likely cause</p>
                      <h3 className="m3e-headline-sm">
                        {verdict ? HOP_LABELS[verdict.root_hop] : "Pending"}
                      </h3>
                    </div>
                  </div>
                  {verdict && (
                    <span className="ht-pill ht-pill--surface m3e-label-md ht-tabular">
                      {formatPercent(verdict.confidence, 0)} sure
                    </span>
                  )}
                </div>

                {verdict && (
                  <>
                    <ExpressiveWavyProgress
                      value={verdict.confidence}
                      tone={verdictTone}
                      height={10}
                      label="Confidence"
                    />
                    <p className="m3e-body-md">{verdict.reason}</p>
                    <p className="m3e-body-sm ht-tabular" style={{ opacity: 0.8 }}>
                      Checked in {formatMs(verdict.triage_time_ms)}
                      {detail.ground_truth
                        ? ` · Case: ${detail.ground_truth.scenario_name.replace(/_/g, " ")}`
                        : ""}
                    </p>
                  </>
                )}
              </div>
            </md-gb-card>

            {/* Minimal Material 3 Linking Strip */}
            <section
              className="ht-waterfall-section"
              aria-label="How the steps are linked"
            >
              <div className="ht-flow-map-head">
                <h3 className="m3e-title-md">How steps linked</h3>
                <div className="ht-cell-inline">
                  <span className="m3e-label-sm ht-cell-muted">
                    {animStep < 4
                      ? animStep === 0
                        ? "Scanning raw logs…"
                        : `Linking step ${Math.min(animStep + 1, 4)} of 4…`
                      : verdict?.root_hop === "none"
                        ? "All steps passed"
                        : detail.link_method === "exact"
                          ? "All connected via shared IDs"
                          : `Auto-matched (${formatPercent(detail.link_confidence, 0)} sure)`}
                  </span>
                  <button
                    type="button"
                    className={`ht-replay-btn m3e-label-sm${showLegend ? " is-active" : ""}`}
                    aria-label="What do the colors mean?"
                    aria-expanded={showLegend}
                    title="Color legend"
                    onClick={() => setShowLegend((v) => !v)}
                  >
                    <Info size={14} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="ht-replay-btn m3e-label-sm"
                    aria-label="Replay linking animation"
                    onClick={() => setReplayNonce((n) => n + 1)}
                  >
                    <RotateCcw size={13} aria-hidden="true" />
                    <span>Replay</span>
                  </button>
                </div>
              </div>

              {showLegend && (
                <div className="ht-flow-legend m3e-label-sm" role="note">
                  <span className="ht-flow-legend-item">
                    <span className="ht-legend-dot ht-legend-dot--root" />
                    Root cause
                  </span>
                  <span className="ht-flow-legend-item">
                    <span className="ht-legend-dot ht-legend-dot--cascade" />
                    Knock-on error
                  </span>
                  <span className="ht-flow-legend-item">
                    <span className="ht-legend-dot ht-legend-dot--ok" />
                    Passed
                  </span>
                  <span className="ht-flow-legend-item">
                    <span className="ht-legend-dot ht-legend-dot--missing" />
                    Missing log
                  </span>
                  <span className="ht-flow-legend-item">
                    <span className="ht-legend-line ht-legend-line--exact" />
                    ID exact
                  </span>
                  <span className="ht-flow-legend-item">
                    <span className="ht-legend-line ht-legend-line--fuzzy" />
                    auto match
                  </span>
                </div>
              )}

              <div className="ht-flow-map" role="list" data-anim-step={animStep}>
                {HOP_ORDER.map((hop, idx) => {
                  const hopEvents = eventsByHop.get(hop) ?? [];
                  const lastEvent = hopEvents[hopEvents.length - 1];
                  const isMissing = hopEvents.length === 0;
                  const isRoot = verdict?.root_hop === hop;
                  const isFailedOrTimeout =
                    lastEvent?.status === "failed" ||
                    lastEvent?.status === "timeout";
                  const hasOtherRoot =
                    Boolean(verdict?.root_hop) &&
                    verdict?.root_hop !== "none" &&
                    verdict?.root_hop !== "uncertain" &&
                    !isRoot;
                  const isCascade = isFailedOrTimeout && hasOtherRoot;
                  const isRevealed = animStep >= idx;
                  const isLocked = animStep >= 4;
                  const rawNodeState = isRoot
                    ? "root"
                    : isMissing
                      ? "missing"
                      : isCascade
                        ? "cascade"
                        : lastEvent?.status === "timeout"
                          ? "warning"
                          : lastEvent?.status === "failed"
                            ? "cascade"
                            : "ok";
                  // Stay neutral while scanning the full chain; reveal root (red) + knock-on (amber) / all green once stitched
                  const nodeState = !isLocked
                    ? isMissing
                      ? "missing"
                      : "scanning"
                    : rawNodeState;
                  const nextHop = idx < HOP_ORDER.length - 1 ? HOP_ORDER[idx + 1] : null;
                  const bridge = nextHop
                    ? getBridgeBetween(hop, nextHop, eventsByHop)
                    : null;
                  const bridgeRevealed = animStep > idx;

                  return (
                    <div key={hop} className="ht-flow-slot" role="listitem">
                      <div
                        className={`ht-flow-node${isRevealed ? " is-revealed" : ""}${isRoot && isLocked ? " is-root-locked" : ""}`}
                        data-state={nodeState}
                      >
                        <md-gb-icon
                          className="m3e-icon-filled"
                          style={{ "--md-icon-size": "16px" } as React.CSSProperties}
                        >
                          {nodeState === "scanning"
                            ? "radio_button_checked"
                            : nodeState === "root"
                              ? "error"
                              : nodeState === "missing"
                                ? "remove"
                                : nodeState === "cascade" || nodeState === "warning"
                                  ? "warning"
                                  : "check_circle"}
                        </md-gb-icon>
                        <span className="m3e-label-sm">
                          {HOP_SHORT_LABELS[hop]}
                        </span>
                      </div>

                      {bridge && (
                        <div
                          className={`ht-flow-connector${bridgeRevealed ? " is-linked" : ""}`}
                          data-kind={bridge.kind}
                          title={bridge.label}
                          aria-label={`Link to ${HOP_SHORT_LABELS[nextHop!]}: ${bridge.label}`}
                        >
                          <span className="ht-flow-line" />
                          <span className="ht-flow-link-dot m3e-label-sm">
                            {bridge.kind === "fuzzy"
                              ? "auto"
                              : bridge.kind === "missing"
                                ? "—"
                                : "ID"}
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>

            <section
              className="ht-waterfall-section"
              aria-label="Payment journey"
            >
              <h3 className="m3e-title-md">Payment journey</h3>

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
                        className="ht-hop-step ht-hop-step--empty"
                      >
                        <div className="ht-hop-step-inner">
                          <div className="ht-hop-step-head">
                            <div className="ht-cell-inline">
                              <span className="ht-step-num ht-step-num--empty m3e-label-md">
                                {hopIdx + 1}
                              </span>
                              <strong className="m3e-title-sm">
                                {HOP_LABELS[hop]}
                              </strong>
                            </div>
                            <span className="ht-pill ht-pill--neutral m3e-label-sm">
                              Not recorded
                            </span>
                          </div>
                          <p
                            className="ht-cell-muted m3e-body-sm"
                            style={{ margin: 0 }}
                          >
                            Step didn’t run or its log wasn’t received.
                          </p>
                        </div>
                      </md-gb-card>
                    );
                  }

                  return hopEvents.map((ev, idx) => {
                    const isRetry = hopEvents.length > 1;
                    const isRootCard =
                      isRootHop && idx === hopEvents.length - 1;
                    const bridgeReq = expectedBridgeKey(hop);
                    const bridgeMissing =
                      bridgeReq !== null && !ev.correlation_ids[bridgeReq.key];
                    const presentIds = CORR_KEYS.filter(
                      ({ key }) => Boolean(ev.correlation_ids[key])
                    );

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
                                  Cause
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
                                  Retry {idx + 1}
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
                                  Time drift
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
                              height={8}
                              label={`${HOP_LABELS[hop]} latency`}
                            />
                            <span className="m3e-label-sm ht-mono">
                              {ev.latency_ms} ms
                            </span>
                          </div>

                          <div className="ht-id-chips" aria-label="Shared IDs">
                            {presentIds.map(({ key, label }) => (
                              <span
                                key={key}
                                className="ht-id-chip m3e-label-sm"
                                title={`${label}: ${ev.correlation_ids[key]}`}
                              >
                                <span className="ht-id-chip-key">{label}</span>
                                <span className="ht-mono">
                                  {ev.correlation_ids[key]}
                                </span>
                              </span>
                            ))}
                            {bridgeMissing && bridgeReq && (
                              <span className="ht-id-chip ht-id-chip--missing m3e-label-sm">
                                {bridgeReq.label} missing
                              </span>
                            )}
                          </div>

                          <p
                            className="m3e-body-sm"
                            style={{ margin: 0, opacity: 0.65 }}
                            title={ev.masked_customer_ref}
                          >
                            {formatCustomerRef(ev.masked_customer_ref)}
                          </p>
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
                aria-label="Why we chose this"
              >
                <h3 className="m3e-title-md">Why we chose this</h3>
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
