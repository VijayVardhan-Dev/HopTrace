import { useEffect, useRef, useState } from "react";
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
  onOpenAbout: () => void;
  onOpenGuide: () => void;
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

type MdDialogEl = HTMLElement & { open: boolean };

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
  onOpenAbout,
  onOpenGuide,
}: HeaderProps) {
  const scenarioBtnRef = useRef<HTMLElement>(null);
  const missingBtnRef = useRef<HTMLElement>(null);
  const controlsSheetRef = useRef<MdDialogEl>(null);
  const [controlsOpen, setControlsOpen] = useState(false);

  useEffect(() => {
    const el = controlsSheetRef.current;
    if (!el) return;
    if (controlsOpen && !el.open) el.open = true;
    else if (!controlsOpen && el.open) el.open = false;

    if (controlsOpen) {
      document.body.classList.add("ht-sheet-open");
      return () => {
        document.body.classList.remove("ht-sheet-open");
      };
    }
  }, [controlsOpen]);

  useEffect(() => {
    const el = controlsSheetRef.current;
    if (!el) return;
    const handleClosed = () => setControlsOpen(false);
    el.addEventListener("closed", handleClosed);
    return () => el.removeEventListener("closed", handleClosed);
  }, []);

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
    <>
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
            <div className="ht-brand-text">
              <span className="m3e-title-lg ht-brand-name">HopTrace</span>
              <span className="ht-mobile-sub m3e-label-sm">
                {currentScenarioLabel} · {Math.round(missingIdRate * 100)}%
              </span>
            </div>
            <span
              className="ht-live-dot"
              title={healthTitle}
              aria-label={healthTitle}
              data-status={health}
            />
          </div>

          {/* Desktop / Tablet Full Material 3 Top App Bar Controls */}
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
              title="How HopTrace works"
              aria-label="How HopTrace works"
              onClick={onOpenGuide}
            >
              <md-gb-icon
                style={{ "--md-icon-size": "20px" } as React.CSSProperties}
              >
                help
              </md-gb-icon>
            </md-gb-icon-button>

            <md-gb-icon-button
              color="tonal"
              size="sm"
              title="About developers"
              aria-label="About developers"
              onClick={onOpenAbout}
            >
              <md-gb-icon
                className="m3e-icon-filled"
                style={{ "--md-icon-size": "20px" } as React.CSSProperties}
              >
                groups
              </md-gb-icon>
            </md-gb-icon-button>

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

          {/* Compact Mobile Top App Bar Actions */}
          <div className="ht-mobile-top-actions">
            <md-gb-icon-button
              color="tonal"
              size="sm"
              title="How HopTrace works"
              aria-label="How HopTrace works"
              onClick={onOpenGuide}
            >
              <md-gb-icon
                style={{ "--md-icon-size": "20px" } as React.CSSProperties}
              >
                help
              </md-gb-icon>
            </md-gb-icon-button>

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

            <md-gb-icon-button
              color="tonal"
              size="sm"
              title="Simulation settings"
              aria-label="Simulation settings"
              disabled={isRunning}
              onClick={() => setControlsOpen(true)}
            >
              <md-gb-icon
                style={{ "--md-icon-size": "20px" } as React.CSSProperties}
              >
                tune
              </md-gb-icon>
            </md-gb-icon-button>
          </div>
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

      {/* Mobile Floating Material 3 Bottom Toolbar */}
      <nav
        className="ht-mobile-dock"
        aria-label="Mobile quick actions"
      >
        <button
          type="button"
          className="ht-dock-item m3e-label-sm"
          disabled={isRunning}
          onClick={() => setControlsOpen(true)}
        >
          <md-gb-icon
            style={{ "--md-icon-size": "20px" } as React.CSSProperties}
          >
            tune
          </md-gb-icon>
          <span>Mode</span>
        </button>

        <button
          type="button"
          className="ht-dock-item m3e-label-sm"
          disabled={isRunning}
          onClick={onOpenUploadLogs}
        >
          <Upload size={19} aria-hidden="true" />
          <span>Upload</span>
        </button>

        <button
          type="button"
          className="ht-dock-item m3e-label-sm"
          onClick={onOpenBenchmark}
        >
          <md-gb-icon
            className="m3e-icon-filled"
            style={{ "--md-icon-size": "20px" } as React.CSSProperties}
          >
            bar_chart
          </md-gb-icon>
          <span>Bench</span>
        </button>

        <button
          type="button"
          className="ht-dock-item m3e-label-sm"
          onClick={onOpenAbout}
        >
          <md-gb-icon
            className="m3e-icon-filled"
            style={{ "--md-icon-size": "20px" } as React.CSSProperties}
          >
            groups
          </md-gb-icon>
          <span>About</span>
        </button>

        <md-gb-button
          color="filled"
          size="sm"
          className="ht-dock-run"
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
          <span>{isRunning ? "Running" : "Run"}</span>
        </md-gb-button>
      </nav>

      {/* Mobile Material 3 Bottom Sheet for Mode & Missing ID Rate */}
      <md-dialog
        ref={controlsSheetRef}
        className="ht-dialog ht-mobile-sheet"
        aria-label="Simulation settings"
      >
        <div slot="headline" className="ht-dialog-headline">
          <div>
            <span className="m3e-title-lg">Simulation settings</span>
            <p className="ht-dialog-subtitle m3e-body-sm">
              Choose traffic mode and missing ID rate
            </p>
          </div>
          <md-gb-icon-button
            color="tonal"
            size="sm"
            aria-label="Close settings"
            onClick={() => setControlsOpen(false)}
          >
            <md-gb-icon>close</md-gb-icon>
          </md-gb-icon-button>
        </div>

        <div slot="content" className="ht-dialog-content">
          <div className="ht-sheet-section">
            <span className="m3e-label-lg ht-cell-muted">Mode</span>
            <div className="ht-sheet-chip-grid" role="group" aria-label="Traffic mode">
              {SCENARIO_OPTIONS.map((opt) => {
                const selected = opt.value === scenario;
                return (
                  <md-gb-button
                    key={opt.value}
                    color={selected ? "filled" : "tonal"}
                    size="sm"
                    type="toggle"
                    selected={selected}
                    aria-pressed={selected}
                    onClick={() => onScenarioChange(opt.value)}
                  >
                    {selected && (
                      <md-gb-icon
                        className="m3e-icon-filled"
                        style={{ "--md-icon-size": "16px" } as React.CSSProperties}
                      >
                        check
                      </md-gb-icon>
                    )}
                    <span>{opt.label}</span>
                  </md-gb-button>
                );
              })}
            </div>
          </div>

          <div className="ht-sheet-section">
            <span className="m3e-label-lg ht-cell-muted">Missing IDs</span>
            <div
              className="m3e-connected-group ht-sheet-missing-group"
              role="group"
              aria-label="Missing ID rate"
            >
              {MISSING_ID_OPTIONS.map((opt) => {
                const selected = opt.value === missingIdRate;
                return (
                  <md-gb-button
                    key={opt.value}
                    color={selected ? "filled" : "tonal"}
                    size="sm"
                    type="toggle"
                    selected={selected}
                    data-active={selected ? "true" : "false"}
                    aria-pressed={selected}
                    onClick={() => onMissingIdRateChange(opt.value)}
                  >
                    <span>{opt.label}</span>
                  </md-gb-button>
                );
              })}
            </div>
          </div>
        </div>

        <div slot="actions" className="ht-upload-actions">
          <md-gb-button
            color="tonal"
            size="sm"
            onClick={() => setControlsOpen(false)}
          >
            <span>Done</span>
          </md-gb-button>
          <md-gb-button
            color="filled"
            size="sm"
            disabled={isRunning}
            onClick={() => {
              setControlsOpen(false);
              onRunAndAnalyze();
            }}
          >
            <md-gb-icon
              className="m3e-icon-filled"
              style={{ "--md-icon-size": "18px" } as React.CSSProperties}
            >
              play_arrow
            </md-gb-icon>
            <span>Run batch</span>
          </md-gb-button>
        </div>
      </md-dialog>
    </>
  );
}
