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
  if (alerts.length === 0) return null;

  return (
    <section className="ht-spike-strip" aria-label="Active spike alerts">
      {alerts.map((alert) => {
        const hopLabel = HOP_LABELS[alert.dominant_hop];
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
    </section>
  );
}
