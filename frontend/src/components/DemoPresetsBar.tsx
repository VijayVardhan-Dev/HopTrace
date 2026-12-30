import type { ScenarioPreset } from "../types/hoptrace";

export type DemoPresetId =
  | "real_world"
  | "bank_timeout_spike"
  | "missing_id_cascade"
  | "fraud_false_positive"
  | "honest_uncertainty";

export interface DemoPreset {
  id: DemoPresetId;
  label: string;
  icon: string;
  scenario: ScenarioPreset;
  missingIdRate: number;
  seed: number;
  hint: string;
}

export const DEMO_PRESETS: readonly DemoPreset[] = [
  {
    id: "real_world",
    label: "Real World",
    icon: "public",
    scenario: "real_world",
    missingIdRate: 0.25,
    seed: 42,
    hint: "Bursty traffic, dropped logs & ambiguous errors",
  },
  {
    id: "bank_timeout_spike",
    label: "Bank Outage",
    icon: "warning",
    scenario: "bank_timeout_spike",
    missingIdRate: 0.2,
    seed: 42,
    hint: "Triggers bank outage alert",
  },
  {
    id: "missing_id_cascade",
    label: "Missing IDs",
    icon: "call_merge",
    scenario: "missing_id_cascade",
    missingIdRate: 0.2,
    seed: 42,
    hint: "Shows auto-matched payments",
  },
  {
    id: "fraud_false_positive",
    label: "Fraud Blocks",
    icon: "gpp_maybe",
    scenario: "fraud_false_positive",
    missingIdRate: 0.2,
    seed: 42,
    hint: "Gateway declines traced to fraud check",
  },
  {
    id: "honest_uncertainty",
    label: "Unsure",
    icon: "help",
    scenario: "mixed",
    missingIdRate: 0.35,
    seed: 42,
    hint: "Payments marked unsure when logs are missing",
  },
];

interface DemoPresetsBarProps {
  activePresetId: DemoPresetId | null;
  runningPresetId: DemoPresetId | null;
  disabled: boolean;
  onSelectPreset: (preset: DemoPreset) => void;
}

export function DemoPresetsBar({
  activePresetId,
  runningPresetId,
  disabled,
  onSelectPreset,
}: DemoPresetsBarProps) {
  return (
    <section className="ht-presets" aria-label="Demo presets">
      <span className="ht-presets-label m3e-label-md">Presets</span>

      <div className="m3e-connected-group" role="group" aria-label="Presets">
        {DEMO_PRESETS.map((preset) => {
          const isActive = activePresetId === preset.id;
          const isLoading = runningPresetId === preset.id;
          return (
            <md-gb-button
              key={preset.id}
              color={isActive ? "filled" : "tonal"}
              size="xs"
              type="toggle"
              selected={isActive}
              disabled={disabled}
              title={preset.hint}
              data-active={isActive ? "true" : "false"}
              aria-pressed={isActive}
              onClick={() => {
                if (!disabled) onSelectPreset(preset);
              }}
            >
              <md-gb-icon
                className={isActive ? "m3e-icon-filled" : ""}
                style={{ "--md-icon-size": "16px" } as React.CSSProperties}
              >
                {isLoading
                  ? "progress_activity"
                  : isActive
                    ? "check"
                    : preset.icon}
              </md-gb-icon>
              <span>{preset.label}</span>
            </md-gb-button>
          );
        })}
      </div>
    </section>
  );
}
