import { BarChart3, Loader2, Play, Activity } from "lucide-react";
import { SCENARIO_OPTIONS } from "../lib/format";
import type { ScenarioPreset } from "../types/hoptrace";

export type HealthState = "checking" | "connected" | "disconnected";

interface HeaderProps {
  health: HealthState;
  scenario: ScenarioPreset;
  missingIdRate: number;
  isRunning: boolean;
  onScenarioChange: (scenario: ScenarioPreset) => void;
  onMissingIdRateChange: (rate: number) => void;
  onRunAndAnalyze: () => void;
  onOpenBenchmark: () => void;
}

const MISSING_ID_OPTIONS: readonly { value: number; label: string }[] = [
  { value: 0, label: "0% missing" },
  { value: 0.2, label: "20% missing" },
  { value: 0.35, label: "35% missing" },
];

export function Header({
  health,
  scenario,
  missingIdRate,
  isRunning,
  onScenarioChange,
  onMissingIdRateChange,
  onRunAndAnalyze,
  onOpenBenchmark,
}: HeaderProps) {
  const dotColor =
    health === "connected"
      ? "bg-[#1D7A3A]"
      : health === "disconnected"
        ? "bg-[#C92A2A]"
        : "bg-[#9A6700] animate-pulse";

  const healthTitle =
    health === "connected"
      ? "API connected (/api/health ok)"
      : health === "disconnected"
        ? "API disconnected — start FastAPI on port 8000"
        : "Checking API connection…";

  return (
    <header className="sticky top-0 z-30 border-b border-black/[0.06] bg-white/75 backdrop-blur-xl">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-6 py-3.5">
        <div className="flex items-center gap-3">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#1D1D1F] text-white shadow-sm">
            <Activity className="h-4 w-4" strokeWidth={2.2} />
          </div>
          <div className="flex items-center gap-2.5">
            <span className="text-[17px] font-semibold tracking-tight text-[#1D1D1F]">
              HopTrace
            </span>
            <span
              className="inline-flex items-center gap-1.5 rounded-full bg-[#F5F5F7] px-2 py-0.5 text-[11px] font-medium text-[#6E6E73]"
              title={healthTitle}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${dotColor}`} />
              {health === "connected"
                ? "Live"
                : health === "disconnected"
                  ? "Offline"
                  : "Checking"}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Scenario preset"
            value={scenario}
            onChange={(e) => onScenarioChange(e.target.value as ScenarioPreset)}
            className="h-9 cursor-pointer rounded-full border border-black/[0.08] bg-white px-3.5 text-[13px] font-medium text-[#1D1D1F] outline-none transition hover:border-black/[0.16] focus:border-[#0071E3] focus:ring-2 focus:ring-[#0071E3]/20"
          >
            {SCENARIO_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          <select
            aria-label="Missing correlation ID rate"
            value={String(missingIdRate)}
            onChange={(e) => onMissingIdRateChange(Number(e.target.value))}
            className="h-9 cursor-pointer rounded-full border border-black/[0.08] bg-white px-3.5 text-[13px] font-medium text-[#1D1D1F] outline-none transition hover:border-black/[0.16] focus:border-[#0071E3] focus:ring-2 focus:ring-[#0071E3]/20"
          >
            {MISSING_ID_OPTIONS.map((opt) => (
              <option key={opt.value} value={String(opt.value)}>
                {opt.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={onOpenBenchmark}
            className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border border-black/[0.08] bg-white px-4 text-[13px] font-medium text-[#1D1D1F] transition hover:bg-[#F5F5F7]"
          >
            <BarChart3 className="h-3.5 w-3.5 text-[#6E6E73]" />
            Benchmark
          </button>

          <button
            type="button"
            onClick={onRunAndAnalyze}
            disabled={isRunning}
            className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full bg-[#0071E3] px-4 text-[13px] font-medium text-white shadow-sm transition hover:bg-[#0077ED] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isRunning ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Analyzing…
              </>
            ) : (
              <>
                <Play className="h-3.5 w-3.5 fill-current" />
                Run &amp; Analyze
              </>
            )}
          </button>
        </div>
      </div>
    </header>
  );
}
