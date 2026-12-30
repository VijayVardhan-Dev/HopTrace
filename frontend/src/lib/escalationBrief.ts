import {
  HOP_LABELS,
  LINK_LABELS,
  formatCurrency,
  formatMs,
} from "./format";
import type {
  CorrelationIds,
  HopName,
  NormalizedEvent,
  SpikeAlert,
  TraceDetailResponse,
} from "../types/hoptrace";

const ID_LABELS: readonly { key: keyof CorrelationIds; label: string }[] = [
  { key: "order_id", label: "Order ID" },
  { key: "gateway_txn_id", label: "Gateway ID" },
  { key: "fraud_ref_id", label: "Fraud ID" },
  { key: "bank_rrn", label: "Bank Ref" },
];

export async function copyToClipboard(text: string): Promise<boolean> {
  if (
    typeof navigator !== "undefined" &&
    navigator.clipboard &&
    typeof navigator.clipboard.writeText === "function"
  ) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to execCommand fallback for HTTP/restricted origins
    }
  }

  if (typeof document === "undefined") {
    return false;
  }

  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.top = "-9999px";
    textarea.style.left = "-9999px";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    const copied = document.execCommand("copy");
    document.body.removeChild(textarea);
    return copied;
  } catch {
    return false;
  }
}

function collectPresentIds(events: NormalizedEvent[]): string[] {
  const lines: string[] = [];
  for (const { key, label } of ID_LABELS) {
    const values = Array.from(
      new Set(
        events
          .map((e) => e.correlation_ids[key])
          .filter((v): v is string => Boolean(v && v.trim()))
      )
    );
    if (values.length > 0) {
      lines.push(`- ${label}: ${values.join(", ")}`);
    }
  }
  return lines;
}

function findMissingRecoveredBridges(
  events: NormalizedEvent[],
  linkMethod: TraceDetailResponse["link_method"]
): string[] {
  if (linkMethod === "exact") return [];
  const missing: string[] = [];
  const presentHops = new Set<HopName>(events.map((e) => e.hop));

  const needsOrderId =
    presentHops.has("payment_gateway") &&
    events
      .filter((e) => e.hop === "payment_gateway")
      .some((e) => !e.correlation_ids.order_id);
  if (needsOrderId) missing.push("Order ID on Gateway");

  const needsGatewayOnFraud =
    presentHops.has("fraud_engine") &&
    events
      .filter((e) => e.hop === "fraud_engine")
      .some((e) => !e.correlation_ids.gateway_txn_id);
  if (needsGatewayOnFraud) missing.push("Gateway ID on Fraud Check");

  const needsGatewayOnBank =
    presentHops.has("bank_api") &&
    events
      .filter((e) => e.hop === "bank_api")
      .some((e) => !e.correlation_ids.gateway_txn_id);
  if (needsGatewayOnBank) missing.push("Gateway ID on Bank");

  return missing;
}

export function buildTraceEscalationBrief(detail: TraceDetailResponse): string {
  const { trace, verdict, events, link_method, link_confidence, clock_skew_notes } =
    detail;
  const firstEvent = events[0];
  const confidencePct = Math.round((verdict?.confidence ?? 0) * 100);
  const rootHop = verdict?.root_hop ?? "uncertain";

  let title: string;
  if (rootHop === "none") {
    title = "[HopTrace Summary] Healthy Payment — No Escalation Needed";
  } else if (rootHop === "uncertain") {
    title = `[HopTrace Triage Needed] Cause Unsure (${confidencePct}%) — Manual Check Required`;
  } else {
    title = `[HopTrace Incident] Likely Cause: ${HOP_LABELS[rootHop]} (${confidencePct}% sure)`;
  }

  const sections: string[] = [title, ""];

  // Metadata block
  const metaLines = [
    `Payment ID: ${trace.trace_id}`,
    `Merchant: ${firstEvent?.merchant_id ?? "—"}`,
    `Amount: ${
      firstEvent ? formatCurrency(firstEvent.amount, firstEvent.currency) : "—"
    }`,
    `Matched by: ${LINK_LABELS[link_method]} (${Math.round(link_confidence * 100)}%)`,
    `Checked in: ${formatMs(verdict?.triage_time_ms)}`,
  ];
  sections.push(metaLines.join("\n"));

  // Failing hop snapshot
  if (rootHop !== "none" && rootHop !== "uncertain") {
    const hopAttempts = events.filter((e) => e.hop === rootHop);
    const rootEvent = hopAttempts[hopAttempts.length - 1];
    if (rootEvent) {
      const snapshot = [
        "",
        `Failing Step (${HOP_LABELS[rootHop]}):`,
        `- Status: ${rootEvent.status}`,
        `- Error code: ${rootEvent.error_code ?? "NONE"}`,
        `- Latency: ${rootEvent.latency_ms} ms`,
      ];
      if (hopAttempts.length > 1) {
        snapshot.push(`- Attempts: ${hopAttempts.length} retries`);
      }
      snapshot.push(`- Customer: ${rootEvent.masked_customer_ref}`);
      sections.push(snapshot.join("\n"));
    }
  }

  // Present correlation IDs & auto-match recovery note
  const idLines = collectPresentIds(events);
  const recoveredBridges = findMissingRecoveredBridges(events, link_method);
  if (idLines.length > 0 || recoveredBridges.length > 0) {
    sections.push("", "Shared IDs:");
    if (idLines.length > 0) {
      sections.push(idLines.join("\n"));
    }
    if (recoveredBridges.length > 0) {
      sections.push(
        `- Missing bridge recovered via auto-match: ${recoveredBridges.join(", ")}`
      );
    }
  }

  // Clock drift note
  if (clock_skew_notes.length > 0) {
    sections.push(
      "",
      `Clock Drift: ${clock_skew_notes.join("; ")}`
    );
  }

  // Evidence section
  if (verdict && verdict.evidence.length > 0) {
    sections.push(
      "",
      "Why we chose this:",
      ...verdict.evidence.map((item) => `- ${item}`)
    );
  }

  sections.push(
    "",
    "PII-safe brief · No raw emails, card numbers, or phone numbers included."
  );

  return sections.join("\n");
}

export function buildSpikeEscalationBrief(alert: SpikeAlert): string {
  const hopLabel = HOP_LABELS[alert.dominant_hop];
  const severity = alert.severity.toUpperCase();
  const ratePct = Math.round(alert.failure_rate * 100);
  const lagSec = Math.round(alert.detection_lag_sec);

  const visibleIds = alert.affected_trace_ids.slice(0, 8);
  const remaining = Math.max(0, alert.affected_trace_ids.length - visibleIds.length);
  const affectedLine =
    visibleIds.length > 0
      ? `${visibleIds.join(", ")}${remaining > 0 ? ` (+${remaining} more)` : ""}`
      : "None recorded";

  return [
    `[HopTrace Spike Alert · ${severity}] ${hopLabel} Failures`,
    "",
    `Window: ${alert.window_start_utc} -> ${alert.window_end_utc}`,
    `Failures: ${alert.failure_count} / ${alert.total_in_window} (${ratePct}%)`,
    `Detection lag: Detected in ${lagSec}s sim time`,
    `Summary: ${alert.summary}`,
    `Affected Payments: ${affectedLine}`,
    "",
    "PII-safe alert · Generated by HopTrace",
  ].join("\n");
}
