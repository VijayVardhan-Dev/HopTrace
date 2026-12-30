import {
  AlertTriangle,
  GitMerge,
  HelpCircle,
  Loader2,
  ShieldAlert,
} from "lucide-react";
import type { ScenarioPreset } from "../types/hoptrace";

export type DemoPresetId =
  | "bank_timeout_spike"
  | "missing_id_cascade"
  | "fraud_false_positive"
  | "honest_uncertainty";

export interface DemoPreset {
  id: DemoPresetId;
  label: string;
  scenario: ScenarioPreset;
  missingIdRate: number;
  seed: number;
  hint: string;
}

export const DEMO_PRESETS: readonly DemoPreset[] = [
  {
    id: "bank_timeout_spike",
    label: "Bank Timeout Spike",
    scenario: "bank_timeout_spike",
    missingIdRate: 0.2,
    seed: 42,
    hint: "Triggers < 2 min spike alert banner",
  },
  {
    id: "missing_id_cascade",
    label: "20% Missing-ID Cascade",
    scenario: "missing_id_cascade",
    missingIdRate: 0.2,
    seed: 42,
    hint: "Highlights fuzzy/mixed stitched traces",
  },
  {
    id: "fraud_false_positive",
    label: "Fraud False-Positive",
    scenario: "fraud_false_positive",
    missingIdRate: 0.2,
    seed: 42,
    hint: "Traces gateway declines back to fraud_engine",
  },
  {
    id: "honest_uncertainty",
    label: "Honest Uncertainty",
    scenario: "mixed",
    missingIdRate: 0.35,
    seed: 42,
    hint: "Shows cases where HopTrace refuses to guess",
  },
];

interface DemoPresetsBarProps {
  activePresetId: DemoPresetId | null;
  runningPresetId: DemoPresetId | null;
  disabled: boolean;
  onSelectPreset: (preset: DemoPreset) => void;
}

function PresetIcon({ id }: { id: DemoPresetId }) {
  if (id === "bank_timeout_spike") return <AlertTriangle className="h-3.5 w-3.5" />;
  if (id === "missing_id_cascade") return <GitMerge className="h-3.5 w-3.5" />;
  if (id === "fraud_false_positive") return <ShieldAlert className="h-3.5 w-3.5" />;
  return <HelpCircle className="h-3.5 w-3.5" />;
}

export function DemoPresetsBar({
  activePresetId,
  runningPresetId,
  disabled,
  onSelectPreset,
}: DemoPresetsBarProps) {
  return (
    <section
      aria-label="1-Click judge demo presets"
      className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-black/[0.06] bg-white px-4 py-2.5 shadow-[0_2px_12px_rgba(0,0,0,0.03)]"
    >
      <span className="pl-1 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#86868B]">
        Judge Demo Presets
      </span>

      <div className="flex flex-wrap items-center gap-1.5 rounded-full bg-[#F5F5F7] p-1">
        {DEMO_PRESETS.map((preset) => {
          const isActive = activePresetId === preset.id;
          const isLoading = runningPresetId === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              title={preset.hint}
              disabled={disabled}
              onClick={() => onSelectPreset(preset)}
              className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[12px] font-medium transition disabled:cursor-not-allowed disabled:opacity-60 ${
                isActive
                  ? "bg-white text-[#0071E3] shadow-[0_1px_3px_rgba(0,0,0,0.08)]"
                  : "text-[#6E6E73] hover:text-[#1D1D1F]"
              }`}
            >
              {isLoading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0071E3]" />
              ) : (
                <PresetIcon id={preset.id} />
              )}
              {preset.label}
            </button>
          );
        })}
      </div>
    </section>
  );
}
