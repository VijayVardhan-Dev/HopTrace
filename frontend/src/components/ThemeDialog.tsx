import { useEffect, useMemo, useRef } from "react";
import {
  DEFAULT_THEME_SETTINGS,
  getPalettePreview,
  SCHEME_VARIANTS,
  THEME_PRESETS,
  type ThemeMode,
  type ThemeSettings,
} from "../lib/theme";

interface ThemeDialogProps {
  open: boolean;
  isDark: boolean;
  settings: ThemeSettings;
  onChange: (next: ThemeSettings) => void;
  onClose: () => void;
}

const MODE_OPTIONS: readonly { id: ThemeMode; label: string; icon: string }[] =
  [
    { id: "light", label: "Light", icon: "light_mode" },
    { id: "dark", label: "Dark", icon: "dark_mode" },
    { id: "system", label: "System", icon: "contrast" },
  ];

type MdDialogEl = HTMLElement & { open: boolean };

/**
 * Material 3 Expressive 4-tone dynamic palette swatch (like Pixel Wallpaper & Style):
 * primary (top half), secondary (bottom-left), tertiary (bottom-right), container ring.
 */
function PaletteSwatchCircle({
  primary,
  secondary,
  tertiary,
  container,
  active,
}: {
  primary: string;
  secondary: string;
  tertiary: string;
  container: string;
  active: boolean;
}) {
  return (
    <svg
      viewBox="0 0 48 48"
      className="ht-palette-svg"
      aria-hidden="true"
      style={{
        outlineColor: active ? primary : "transparent",
        backgroundColor: container,
      }}
    >
      <path d="M 0 24 A 24 24 0 0 1 48 24 L 0 24 Z" fill={primary} />
      <path d="M 0 24 L 24 24 L 24 48 A 24 24 0 0 1 0 24 Z" fill={secondary} />
      <path d="M 24 24 L 48 24 A 24 24 0 0 1 24 48 L 24 24 Z" fill={tertiary} />
    </svg>
  );
}

export function ThemeDialog({
  open,
  isDark,
  settings,
  onChange,
  onClose,
}: ThemeDialogProps) {
  const dialogRef = useRef<MdDialogEl>(null);

  useEffect(() => {
    const el = dialogRef.current;
    if (!el) return;
    if (open && !el.open) {
      el.open = true;
    } else if (!open && el.open) {
      el.open = false;
    }
  }, [open]);

  useEffect(() => {
    const el = dialogRef.current;
    if (!el) return;
    const handleClosed = () => onClose();
    el.addEventListener("closed", handleClosed);
    return () => el.removeEventListener("closed", handleClosed);
  }, [onClose]);

  const presetPreviews = useMemo(
    () =>
      THEME_PRESETS.map((preset) => ({
        preset,
        preview: getPalettePreview(preset.hex, isDark, settings.variant),
      })),
    [isDark, settings.variant]
  );

  const activePreview = useMemo(
    () => getPalettePreview(settings.seedHex, isDark, settings.variant),
    [settings.seedHex, isDark, settings.variant]
  );

  const closeDialog = () => {
    if (dialogRef.current) dialogRef.current.open = false;
    else onClose();
  };

  return (
    <md-dialog
      ref={dialogRef}
      className="ht-theme-dialog"
      aria-label="Theme settings"
    >
      <div slot="headline" className="ht-dialog-headline">
        <div>
          <span className="m3e-headline-sm">Theme</span>
          <p className="ht-dialog-subtitle m3e-body-sm">
            Material 3 dynamic multi-tone palettes
          </p>
        </div>
        <md-gb-icon-button
          color="tonal"
          size="sm"
          aria-label="Close theme dialog"
          onClick={closeDialog}
        >
          <md-gb-icon>close</md-gb-icon>
        </md-gb-icon-button>
      </div>

      <div slot="content" className="ht-theme-dialog-body">
        <div className="ht-theme-section">
          <span className="m3e-label-md ht-theme-label">Appearance</span>
          <div className="m3e-connected-group ht-theme-modes">
            {MODE_OPTIONS.map((opt) => {
              const active = settings.mode === opt.id;
              return (
                <md-gb-button
                  key={opt.id}
                  color={active ? "filled" : "tonal"}
                  size="sm"
                  type="toggle"
                  selected={active}
                  data-active={active ? "true" : "false"}
                  onClick={() => onChange({ ...settings, mode: opt.id })}
                >
                  <md-gb-icon
                    className={active ? "m3e-icon-filled" : ""}
                    style={{ "--md-icon-size": "18px" } as React.CSSProperties}
                  >
                    {opt.icon}
                  </md-gb-icon>
                  <span>{opt.label}</span>
                </md-gb-button>
              );
            })}
          </div>
        </div>

        <div className="ht-theme-section">
          <span className="m3e-label-md ht-theme-label">Color palettes</span>
          <div className="ht-palette-grid">
            {presetPreviews.map(({ preset, preview }) => {
              const active =
                settings.seedHex.toLowerCase() === preset.hex.toLowerCase();
              return (
                <button
                  key={preset.id}
                  type="button"
                  className={`ht-palette-tile ${active ? "ht-palette-tile--active" : ""}`}
                  onClick={() =>
                    onChange({
                      ...settings,
                      seedHex: preset.hex,
                      variant: preset.defaultVariant,
                    })
                  }
                  aria-pressed={active}
                  title={preset.name}
                >
                  <div className="ht-palette-ring">
                    <PaletteSwatchCircle
                      primary={preview.primary}
                      secondary={preview.secondary}
                      tertiary={preview.tertiary}
                      container={preview.primaryContainer}
                      active={active}
                    />
                    {active && (
                      <span className="ht-palette-check" aria-hidden="true">
                        <md-gb-icon
                          className="m3e-icon-filled"
                          style={
                            { "--md-icon-size": "16px" } as React.CSSProperties
                          }
                        >
                          check
                        </md-gb-icon>
                      </span>
                    )}
                  </div>
                  <span className="m3e-label-sm">{preset.name}</span>
                </button>
              );
            })}

            <label
              className="ht-palette-tile"
              title="Custom seed color"
              aria-label="Pick custom seed color"
            >
              <input
                type="color"
                value={settings.seedHex}
                onChange={(e) =>
                  onChange({ ...settings, seedHex: e.target.value })
                }
                className="ht-color-input-hidden"
              />
              <div className="ht-palette-ring ht-palette-custom">
                <md-gb-icon>colorize</md-gb-icon>
              </div>
              <span className="m3e-label-sm">Custom</span>
            </label>
          </div>
        </div>

        <div className="ht-theme-section">
          <span className="m3e-label-md ht-theme-label">Scheme style</span>
          <div className="ht-variant-grid">
            {SCHEME_VARIANTS.map((v) => {
              const active = settings.variant === v.id;
              return (
                <md-gb-button
                  key={v.id}
                  color={active ? "filled" : "tonal"}
                  size="xs"
                  type="toggle"
                  selected={active}
                  onClick={() => onChange({ ...settings, variant: v.id })}
                >
                  <span>{v.label}</span>
                </md-gb-button>
              );
            })}
          </div>
        </div>

        <div className="ht-theme-section">
          <span className="m3e-label-md ht-theme-label">Active tones</span>
          <div className="ht-tone-strip">
            <span
              className="ht-tone-pill m3e-label-sm"
              style={{
                backgroundColor: activePreview.primary,
                color: "var(--md-sys-color-on-primary)",
              }}
            >
              Primary
            </span>
            <span
              className="ht-tone-pill m3e-label-sm"
              style={{
                backgroundColor: activePreview.secondary,
                color: "var(--md-sys-color-on-secondary)",
              }}
            >
              Secondary
            </span>
            <span
              className="ht-tone-pill m3e-label-sm"
              style={{
                backgroundColor: activePreview.tertiary,
                color: "var(--md-sys-color-on-tertiary)",
              }}
            >
              Tertiary
            </span>
            <span
              className="ht-tone-pill m3e-label-sm"
              style={{
                backgroundColor: activePreview.primaryContainer,
                color: "var(--md-sys-color-on-primary-container)",
              }}
            >
              Container
            </span>
          </div>
        </div>
      </div>

      <div slot="actions" className="ht-theme-dialog-actions">
        <md-gb-button
          color="text"
          size="sm"
          onClick={() => onChange(DEFAULT_THEME_SETTINGS)}
        >
          <span>Reset</span>
        </md-gb-button>
        <md-gb-button color="filled" size="sm" onClick={closeDialog}>
          <span>Done</span>
        </md-gb-button>
      </div>
    </md-dialog>
  );
}
