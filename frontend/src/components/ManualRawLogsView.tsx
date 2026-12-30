import { useMemo, type ReactNode } from "react";
import type { CorrelationIds, HopName, NormalizedEvent } from "../types/hoptrace";

interface ManualRawLogsViewProps {
  events: NormalizedEvent[];
}

const CORR_KEYS: readonly (keyof CorrelationIds)[] = [
  "order_id",
  "gateway_txn_id",
  "fraud_ref_id",
  "bank_rrn",
];

const CORR_LINE_RE =
  /^(\s*"(order_id|gateway_txn_id|fraud_ref_id|bank_rrn)":\s*)("[^"]*")([,]?)$/;

interface MissingLinkNote {
  missingId: keyof CorrelationIds;
  targetService: string;
}

function getMissingBridgeIds(event: NormalizedEvent): MissingLinkNote[] {
  const missing: MissingLinkNote[] = [];
  const { correlation_ids: ids, hop } = event;

  if (hop === "checkout") {
    if (!ids.order_id) {
      missing.push({ missingId: "order_id", targetService: "payment_gateway" });
    }
  } else if (hop === "payment_gateway") {
    if (!ids.order_id) {
      missing.push({ missingId: "order_id", targetService: "checkout" });
    }
    if (!ids.gateway_txn_id) {
      missing.push({
        missingId: "gateway_txn_id",
        targetService: "fraud_engine / bank_api",
      });
    }
  } else if (hop === "fraud_engine" || hop === "bank_api") {
    if (!ids.gateway_txn_id) {
      missing.push({
        missingId: "gateway_txn_id",
        targetService: "payment_gateway",
      });
    }
  }

  return missing;
}

function hashString(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function scrambleDeterministic(events: NormalizedEvent[]): NormalizedEvent[] {
  if (events.length < 2) return events.slice();

  const sorted = events
    .map((event) => ({ event, key: hashString(event.event_id) }))
    .sort((a, b) =>
      a.key !== b.key
        ? a.key - b.key
        : a.event.event_id.localeCompare(b.event.event_id)
    )
    .map((entry) => entry.event);

  const sameAsOriginal = sorted.every(
    (ev, idx) => ev.event_id === events[idx].event_id
  );
  if (sameAsOriginal) {
    return [...sorted.slice(1), sorted[0]];
  }
  return sorted;
}

function serviceTone(hop: HopName): string {
  if (hop === "checkout") return "ht-pill ht-pill--neutral m3e-label-sm";
  if (hop === "payment_gateway") return "ht-pill ht-pill--primary m3e-label-sm";
  if (hop === "fraud_engine") return "ht-pill ht-pill--warning m3e-label-sm";
  return "ht-pill ht-pill--error m3e-label-sm";
}

function renderJsonWithHighlightedIds(event: NormalizedEvent): ReactNode[] {
  const lines = JSON.stringify(event, null, 2).split("\n");
  return lines.map((line, index) => {
    const match = CORR_LINE_RE.exec(line);
    const keyName = match?.[2] as keyof CorrelationIds | undefined;
    if (match && keyName && CORR_KEYS.includes(keyName)) {
      const [, prefix, , valueLiteral, trailingComma] = match;
      return (
        <span key={index}>
          {prefix}
          <mark
            style={{
              backgroundColor: "var(--md-sys-color-primary-container)",
              color: "var(--md-sys-color-on-primary-container)",
              borderRadius: "4px",
              padding: "0 4px",
              fontWeight: 600,
            }}
          >
            {valueLiteral}
          </mark>
          {trailingComma}
          {index < lines.length - 1 ? "\n" : ""}
        </span>
      );
    }
    return (
      <span key={index}>
        {line}
        {index < lines.length - 1 ? "\n" : ""}
      </span>
    );
  });
}

export function ManualRawLogsView({ events }: ManualRawLogsViewProps) {
  const scrambledEvents = useMemo(() => scrambleDeterministic(events), [events]);

  if (scrambledEvents.length === 0) {
    return (
      <md-gb-card color="filled" className="ht-hop-step">
        <div className="ht-hop-step-inner">
          <p className="ht-cell-muted m3e-body-sm" style={{ margin: 0 }}>
            No raw log events available for this payment.
          </p>
        </div>
      </md-gb-card>
    );
  }

  return (
    <section
      id="trace-panel-manual"
      role="tabpanel"
      aria-label="Raw unlinked logs"
      style={{ display: "flex", flexDirection: "column", gap: "12px" }}
    >
      <p
        className="m3e-body-sm"
        style={{
          margin: 0,
          color: "var(--md-sys-color-on-surface-variant)",
        }}
      >
        {scrambledEvents.length} unlinked raw log entries (arbitrary order, no
        automatic correlation)
      </p>

      {scrambledEvents.map((ev) => {
        const missingIds = getMissingBridgeIds(ev);
        return (
          <md-gb-card
            key={ev.event_id}
            color="filled"
            style={
              {
                "--container-shape": "14px",
              } as React.CSSProperties
            }
          >
            <div
              style={{
                padding: "14px 16px",
                display: "flex",
                flexDirection: "column",
                gap: "10px",
                backgroundColor: "var(--md-sys-color-surface-container-lowest)",
                borderRadius: "14px",
                border: "1px solid var(--md-sys-color-outline-variant)",
              }}
            >
              <div
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "8px",
                }}
              >
                <span className={`${serviceTone(ev.hop)} ht-mono`}>
                  {ev.hop}
                </span>
                <span
                  className="m3e-body-sm ht-mono"
                  style={{
                    color: "var(--md-sys-color-on-surface-variant)",
                    fontSize: "0.75rem",
                  }}
                >
                  {ev.timestamp_utc}
                </span>
              </div>

              {missingIds.length > 0 && (
                <div
                  role="note"
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    gap: "4px",
                    padding: "8px 10px",
                    borderRadius: "10px",
                    backgroundColor: "var(--md-sys-color-error-container)",
                    color: "var(--md-sys-color-on-error-container)",
                    fontSize: "0.75rem",
                    lineHeight: 1.4,
                  }}
                >
                  {missingIds.map((item) => (
                    <div
                      key={item.missingId}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "6px",
                      }}
                    >
                      <md-gb-icon
                        className="m3e-icon-filled"
                        style={
                          {
                            "--md-icon-size": "15px",
                            flexShrink: 0,
                          } as React.CSSProperties
                        }
                      >
                        link_off
                      </md-gb-icon>
                      <span>
                        Missing{" "}
                        <strong className="ht-mono">{item.missingId}</strong> —
                        cannot link to{" "}
                        <span className="ht-mono">{item.targetService}</span>
                      </span>
                    </div>
                  ))}
                </div>
              )}

              <pre
                className="ht-mono"
                style={{
                  margin: 0,
                  padding: "12px",
                  borderRadius: "10px",
                  backgroundColor: "var(--md-sys-color-surface-container)",
                  color: "var(--md-sys-color-on-surface)",
                  fontSize: "0.74rem",
                  lineHeight: 1.5,
                  overflowX: "auto",
                  whiteSpace: "pre",
                }}
              >
                <code>{renderJsonWithHighlightedIds(ev)}</code>
              </pre>
            </div>
          </md-gb-card>
        );
      })}
    </section>
  );
}
