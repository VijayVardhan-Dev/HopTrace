import { useRef } from "react";
import { Upload } from "lucide-react";
import { SCENARIO_OPTIONS } from "../lib/format";
import type { ScenarioPreset } from "../types/hoptrace";
import {
  ExpressiveShapeBadge,
  ExpressiveWavyProgress,
} from "./ExpressiveShapes";

export type HealthState = "checking" | "connected" | "disconnected";

interface HeaderProps {
  health: HealthState;
  scenario: ScenarioPreset;
  missingIdRate: number;
  isRunning: boolean;
  isDark: boolean;
  onOpenTheme: () => void;
  onToggleDark: () => void;
  onScenarioChange: (scenario: ScenarioPreset) => void;
  onMissingIdRateChange: (rate: number) => void;
  onRunAndAnalyze: () => void;
  onOpenBenchmark: () => void;
  onOpenUploadLogs: () => void;
}

const MISSING_ID_OPTIONS: readonly { value: number; label: string }[] = [
  { value: 0, label: "0%" },
  { value: 0.2, label: "20%" },
  { value: 0.35, label: "35%" },
];

type PopoverEl = HTMLElement & {
  togglePopover?: () => boolean;
  hidePopover?: () => void;
};

function closePopover(id: string) {
  const el = document.getElementById(id) as PopoverEl | null;
  el?.hidePopover?.();
}

function toggleAnchoredPopover(id: string, anchor: HTMLElement | null) {
  const pop = document.getElementById(id) as PopoverEl | null;
  if (!pop) return;
  if (anchor) {
    const rect = anchor.getBoundingClientRect();
    pop.style.top = `${Math.round(rect.bottom + 8)}px`;
    const maxRight = Math.max(12, window.innerWidth - rect.right);
    pop.style.right = `${Math.round(maxRight)}px`;
    pop.style.left = "auto";
    pop.style.margin = "0";
  }
  if (typeof pop.togglePopover === "function") {
    pop.togglePopover();
  }
}

export function Header({
  health,
  scenario,
  missingIdRate,
  isRunning,
  isDark,
  onOpenTheme,
  onToggleDark,
  onScenarioChange,
  onMissingIdRateChange,
  onRunAndAnalyze,
  onOpenBenchmark,
  onOpenUploadLogs,
}: HeaderProps) {
  const scenarioBtnRef = useRef<HTMLElement>(null);
  const missingBtnRef = useRef<HTMLElement>(null);

  const currentScenarioLabel =
    SCENARIO_OPTIONS.find((o) => o.value === scenario)?.label ?? "Mixed";
  const currentMissingLabel = `${Math.round(missingIdRate * 100)}% missing`;

  const healthTitle =
    health === "connected"
      ? "API connected"
      : health === "disconnected"
        ? "API offline"
        : "Checking API…";

  return (
    <header className="ht-header">
      <div className="ht-header-inner">
        <div className="ht-brand">
          <ExpressiveShapeBadge
            shape="soft-burst"
            size={38}
            className="ht-brand-shape"
          >
            <md-gb-icon
              className="m3e-icon-filled"
              style={{ "--md-icon-size": "20px" } as React.CSSProperties}
            >
              hub
            </md-gb-icon>
          </ExpressiveShapeBadge>
          <span className="m3e-title-lg ht-brand-name">HopTrace</span>
          <span
            className="ht-live-dot"
            title={healthTitle}
            aria-label={healthTitle}
            data-status={health}
          />
        </div>

        <nav className="ht-header-actions" aria-label="Workspace controls">
          <div className="ht-anchor-wrap">
            <md-gb-button
              ref={scenarioBtnRef}
              color="tonal"
              size="sm"
              disabled={isRunning}
              onClick={() =>
                toggleAnchoredPopover("scenario-menu", scenarioBtnRef.current)
              }
            >
              <md-gb-icon
                style={{ "--md-icon-size": "18px" } as React.CSSProperties}
              >
                tune
              </md-gb-icon>
              <span>{currentScenarioLabel}</span>
              <md-gb-icon
                style={{ "--md-icon-size": "18px" } as React.CSSProperties}
              >
                expand_more
              </md-gb-icon>
            </md-gb-button>
            <md-gb-menu
              id="scenario-menu"
              popover="auto"
              className="ht-pop-menu"
            >
              <md-gb-menu-group>
                {SCENARIO_OPTIONS.map((opt) => (
                  <md-gb-menu-item
                    key={opt.value}
                    checked={opt.value === scenario}
                    onClick={() => {
                      onScenarioChange(opt.value);
                      closePopover("scenario-menu");
                    }}
                  >
                    <span>{opt.label}</span>
                  </md-gb-menu-item>
                ))}
              </md-gb-menu-group>
            </md-gb-menu>
          </div>

          <div className="ht-anchor-wrap">
            <md-gb-button
              ref={missingBtnRef}
              color="tonal"
              size="sm"
              disabled={isRunning}
              onClick={() =>
                toggleAnchoredPopover("missing-menu", missingBtnRef.current)
              }
            >
              <span>{currentMissingLabel}</span>
              <md-gb-icon
                style={{ "--md-icon-size": "18px" } as React.CSSProperties}
              >
                expand_more
              </md-gb-icon>
            </md-gb-button>
            <md-gb-menu
              id="missing-menu"
              popover="auto"
              className="ht-pop-menu"
            >
              <md-gb-menu-group>
                {MISSING_ID_OPTIONS.map((opt) => (
                  <md-gb-menu-item
                    key={opt.value}
                    checked={opt.value === missingIdRate}
                    onClick={() => {
                      onMissingIdRateChange(opt.value);
                      closePopover("missing-menu");
                    }}
                  >
                    <span>{opt.label} missing IDs</span>
                  </md-gb-menu-item>
                ))}
              </md-gb-menu-group>
            </md-gb-menu>
          </div>

          <md-gb-button
            color="tonal"
            size="sm"
            disabled={isRunning}
            onClick={onOpenUploadLogs}
          >
            <Upload size={16} aria-hidden="true" />
            <span>Upload logs</span>
          </md-gb-button>

          <md-gb-button color="tonal" size="sm" onClick={onOpenBenchmark}>
            <md-gb-icon
              className="m3e-icon-filled"
              style={{ "--md-icon-size": "18px" } as React.CSSProperties}
            >
              bar_chart
            </md-gb-icon>
            <span>Benchmark</span>
          </md-gb-button>

          <md-gb-icon-button
            color="tonal"
            size="sm"
            title="Theme & palettes"
            aria-label="Theme and palettes"
            onClick={onOpenTheme}
          >
            <md-gb-icon
              className="m3e-icon-filled"
              style={{ "--md-icon-size": "20px" } as React.CSSProperties}
            >
              palette
            </md-gb-icon>
          </md-gb-icon-button>

          <md-gb-icon-button
            color="tonal"
            size="sm"
            title={isDark ? "Light mode" : "Dark mode"}
            aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
            onClick={onToggleDark}
          >
            <md-gb-icon
              className="m3e-icon-filled"
              style={{ "--md-icon-size": "20px" } as React.CSSProperties}
            >
              {isDark ? "light_mode" : "dark_mode"}
            </md-gb-icon>
          </md-gb-icon-button>

          <md-gb-button
            color="filled"
            size="sm"
            disabled={isRunning}
            onClick={() => {
              if (!isRunning) onRunAndAnalyze();
            }}
          >
            <md-gb-icon
              className="m3e-icon-filled"
              style={{ "--md-icon-size": "18px" } as React.CSSProperties}
            >
              {isRunning ? "hourglass_top" : "play_arrow"}
            </md-gb-icon>
            <span>{isRunning ? "Running…" : "Run"}</span>
          </md-gb-button>
        </nav>
      </div>

      <div className="ht-header-progress">
        {isRunning && (
          <ExpressiveWavyProgress
            indeterminate
            tone="primary"
            height={8}
            label="Running pipeline"
          />
        )}
      </div>
    </header>
  );
}
