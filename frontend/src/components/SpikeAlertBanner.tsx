import { useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import {
  buildSpikeEscalationBrief,
  copyToClipboard,
} from "../lib/escalationBrief";
import { HOP_LABELS } from "../lib/format";
import type { SpikeAlert } from "../types/hoptrace";

interface SpikeAlertBannerProps {
  alerts: SpikeAlert[];
  onInspectSpike: (alert: SpikeAlert) => void;
  onDismiss: (alertId: string) => void;
}

export function SpikeAlertBanner({
  alerts,
  onInspectSpike,
  onDismiss,
}: SpikeAlertBannerProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  if (alerts.length === 0) return null;

  const MAX_COLLAPSED = 1;
  const hiddenCount = Math.max(0, alerts.length - MAX_COLLAPSED);
  const displayedAlerts = expanded ? alerts : alerts.slice(0, MAX_COLLAPSED);

  const handleCopyAlert = async (alert: SpikeAlert) => {
    const ok = await copyToClipboard(buildSpikeEscalationBrief(alert));
    if (!ok) return;
    setCopiedId(alert.alert_id);
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    timerRef.current = window.setTimeout(() => {
      setCopiedId(null);
      timerRef.current = null;
    }, 2000);
  };

  return (
    <section className="ht-spike-strip" aria-label="Active spike alerts">
      {displayedAlerts.map((alert) => {
        const hopLabel = HOP_LABELS[alert.dominant_hop];
        const isCopied = copiedId === alert.alert_id;
        return (
          <div
            key={alert.alert_id}
            className="ht-spike-chip"
            role="alert"
            data-severity={alert.severity}
          >
            <span className="ht-spike-dot" aria-hidden="true" />
            <span className="m3e-label-lg">{hopLabel}</span>
            <span className="ht-spike-meta m3e-body-sm ht-tabular">
              {alert.failure_count} failed · {Math.round(alert.failure_rate * 100)}%
              · {Math.round(alert.detection_lag_sec)}s
            </span>
            <button
              type="button"
              className="ht-spike-copy m3e-label-md"
              aria-label={`Copy ${hopLabel} spike alert`}
              onClick={() => void handleCopyAlert(alert)}
            >
              {isCopied ? (
                <Check size={14} aria-hidden="true" />
              ) : (
                <Copy size={14} aria-hidden="true" />
              )}
              <span>{isCopied ? "Copied" : "Copy"}</span>
            </button>
            <button
              type="button"
              className="ht-spike-action m3e-label-md"
              onClick={() => onInspectSpike(alert)}
            >
              Inspect
            </button>
            <button
              type="button"
              className="ht-spike-dismiss"
              aria-label={`Dismiss ${hopLabel} spike`}
              onClick={() => onDismiss(alert.alert_id)}
            >
              <md-gb-icon style={{ "--md-icon-size": "16px" } as React.CSSProperties}>
                close
              </md-gb-icon>
            </button>
          </div>
        );
      })}

      {hiddenCount > 0 && (
        <button
          type="button"
          className="ht-spike-toggle m3e-label-md"
          onClick={() => setExpanded((prev) => !prev)}
        >
          {expanded ? "Show fewer" : `+${hiddenCount} more alert${hiddenCount === 1 ? "" : "s"}`}
        </button>
      )}
    </section>
  );
}
