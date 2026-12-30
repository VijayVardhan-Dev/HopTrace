import { AlertTriangle, ArrowUpRight, X } from "lucide-react";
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
    <section className="space-y-2.5" aria-label="Active failure spike alerts">
      {alerts.map((alert) => {
        const isCritical = alert.severity === "critical";
        const hopLabel = HOP_LABELS[alert.dominant_hop];
        return (
          <div
            key={alert.alert_id}
            role="alert"
            className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-black/[0.06] px-5 py-3.5 shadow-[0_2px_12px_rgba(0,0,0,0.03)] backdrop-blur-xl ${
              isCritical ? "bg-[#FDECEC]/90" : "bg-[#FFF6DF]/90"
            }`}
          >
            <div className="flex min-w-0 items-center gap-3">
              <div
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                  isCritical
                    ? "bg-[#C92A2A]/12 text-[#C92A2A]"
                    : "bg-[#9A6700]/12 text-[#9A6700]"
                }`}
              >
                <AlertTriangle className="h-4.5 w-4.5" strokeWidth={2.2} />
              </div>

              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`text-[13px] font-semibold tracking-tight ${
                      isCritical ? "text-[#C92A2A]" : "text-[#9A6700]"
                    }`}
                  >
                    Spike Detected — {hopLabel}
                  </span>
                  <span
                    className={`inline-flex items-center rounded-full px-2.5 py-0.5 tabular-nums text-[11px] font-medium ${
                      isCritical
                        ? "bg-[#C92A2A]/10 text-[#C92A2A]"
                        : "bg-[#9A6700]/10 text-[#9A6700]"
                    }`}
                  >
                    Detected in {Math.round(alert.detection_lag_sec)}s sim time
                  </span>
                </div>
                <p className="mt-0.5 truncate text-[12px] text-[#1D1D1F]/80">
                  {alert.summary}
                </p>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={() => onInspectSpike(alert)}
                className={`inline-flex h-8 cursor-pointer items-center gap-1 rounded-full px-3.5 text-[12px] font-medium transition ${
                  isCritical
                    ? "bg-[#C92A2A] text-white hover:bg-[#b02525]"
                    : "bg-[#9A6700] text-white hover:bg-[#825700]"
                }`}
              >
                Inspect Spike Traces
                <ArrowUpRight className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onDismiss(alert.alert_id)}
                aria-label={`Dismiss spike alert for ${hopLabel}`}
                className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full bg-white/70 text-[#6E6E73] transition hover:bg-white hover:text-[#1D1D1F]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        );
      })}
    </section>
  );
}
