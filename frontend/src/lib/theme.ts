import {
  argbFromHex,
  Hct,
  hexFromArgb,
  MaterialDynamicColors,
  SchemeExpressive,
  SchemeFruitSalad,
  SchemeMonochrome,
  SchemeTonalSpot,
  SchemeVibrant,
  type DynamicScheme,
} from "@material/material-color-utilities";

export type ThemeMode = "light" | "dark" | "system";
export type ThemeSchemeVariant =
  | "tonal"
  | "expressive"
  | "vibrant"
  | "fruit"
  | "mono";

export interface ThemeSettings {
  mode: ThemeMode;
  seedHex: string;
  variant: ThemeSchemeVariant;
}

export interface ThemePresetSwatch {
  id: string;
  name: string;
  hex: string;
  defaultVariant: ThemeSchemeVariant;
}

export interface PalettePreview {
  primary: string;
  secondary: string;
  tertiary: string;
  primaryContainer: string;
  surfaceContainer: string;
}

/**
 * Curated pleasant Material 3 Expressive pairings grounded in the reference palette
 * (calm tinted neutrals + cohesive primary/secondary/tertiary harmony).
 */
export const THEME_PRESETS: readonly ThemePresetSwatch[] = [
  {
    id: "lavender",
    name: "Lavender",
    hex: "#6750A4",
    defaultVariant: "tonal",
  },
  {
    id: "slate",
    name: "Slate",
    hex: "#4E5D78",
    defaultVariant: "tonal",
  },
  {
    id: "teal",
    name: "Coastal",
    hex: "#2B6A78",
    defaultVariant: "tonal",
  },
  {
    id: "sage",
    name: "Sage",
    hex: "#3D6B52",
    defaultVariant: "tonal",
  },
  {
    id: "plum",
    name: "Plum",
    hex: "#8A4F6A",
    defaultVariant: "tonal",
  },
  {
    id: "terracotta",
    name: "Clay",
    hex: "#94563B",
    defaultVariant: "tonal",
  },
];

export const SCHEME_VARIANTS: readonly {
  id: ThemeSchemeVariant;
  label: string;
}[] = [
  { id: "tonal", label: "Calm Tonal" },
  { id: "expressive", label: "Expressive" },
  { id: "vibrant", label: "Vibrant" },
  { id: "fruit", label: "Playful" },
  { id: "mono", label: "Mono" },
];

const STORAGE_KEY = "hoptrace-m3e-theme-v2";

export const DEFAULT_THEME_SETTINGS: ThemeSettings = {
  mode: "light",
  seedHex: "#6750A4",
  variant: "tonal",
};

export function loadThemeSettings(): ThemeSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_THEME_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<ThemeSettings>;
    const mode: ThemeMode =
      parsed.mode === "light" ||
      parsed.mode === "dark" ||
      parsed.mode === "system"
        ? parsed.mode
        : DEFAULT_THEME_SETTINGS.mode;
    const seedHex =
      typeof parsed.seedHex === "string" &&
      /^#[0-9a-fA-F]{6}$/.test(parsed.seedHex)
        ? parsed.seedHex
        : DEFAULT_THEME_SETTINGS.seedHex;
    const variant: ThemeSchemeVariant =
      parsed.variant === "tonal" ||
      parsed.variant === "expressive" ||
      parsed.variant === "vibrant" ||
      parsed.variant === "fruit" ||
      parsed.variant === "mono"
        ? parsed.variant
        : DEFAULT_THEME_SETTINGS.variant;
    return { mode, seedHex, variant };
  } catch {
    return DEFAULT_THEME_SETTINGS;
  }
}

export function saveThemeSettings(settings: ThemeSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota / privacy errors
  }
}

export function resolveIsDark(mode: ThemeMode): boolean {
  if (mode === "dark") return true;
  if (mode === "light") return false;
  return (
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-color-scheme: dark)").matches
  );
}

function buildScheme(
  seedHex: string,
  isDark: boolean,
  variant: ThemeSchemeVariant
): DynamicScheme {
  const hct = Hct.fromInt(argbFromHex(seedHex));
  if (variant === "vibrant") return new SchemeVibrant(hct, isDark, 0);
  if (variant === "expressive") return new SchemeExpressive(hct, isDark, 0);
  if (variant === "fruit") return new SchemeFruitSalad(hct, isDark, 0);
  if (variant === "mono") return new SchemeMonochrome(hct, isDark, 0);
  return new SchemeTonalSpot(hct, isDark, 0);
}

export function getPalettePreview(
  seedHex: string,
  isDark: boolean,
  variant: ThemeSchemeVariant
): PalettePreview {
  const scheme = buildScheme(seedHex, isDark, variant);
  return {
    primary: hexFromArgb(MaterialDynamicColors.primary.getArgb(scheme)),
    secondary: hexFromArgb(MaterialDynamicColors.secondary.getArgb(scheme)),
    tertiary: hexFromArgb(MaterialDynamicColors.tertiary.getArgb(scheme)),
    primaryContainer: hexFromArgb(
      MaterialDynamicColors.primaryContainer.getArgb(scheme)
    ),
    surfaceContainer: hexFromArgb(
      MaterialDynamicColors.surfaceContainerHigh.getArgb(scheme)
    ),
  };
}

const TOKEN_MAP = [
  ["--md-sys-color-primary", MaterialDynamicColors.primary],
  ["--md-sys-color-on-primary", MaterialDynamicColors.onPrimary],
  ["--md-sys-color-primary-container", MaterialDynamicColors.primaryContainer],
  [
    "--md-sys-color-on-primary-container",
    MaterialDynamicColors.onPrimaryContainer,
  ],
  ["--md-sys-color-secondary", MaterialDynamicColors.secondary],
  ["--md-sys-color-on-secondary", MaterialDynamicColors.onSecondary],
  [
    "--md-sys-color-secondary-container",
    MaterialDynamicColors.secondaryContainer,
  ],
  [
    "--md-sys-color-on-secondary-container",
    MaterialDynamicColors.onSecondaryContainer,
  ],
  ["--md-sys-color-tertiary", MaterialDynamicColors.tertiary],
  ["--md-sys-color-on-tertiary", MaterialDynamicColors.onTertiary],
  [
    "--md-sys-color-tertiary-container",
    MaterialDynamicColors.tertiaryContainer,
  ],
  [
    "--md-sys-color-on-tertiary-container",
    MaterialDynamicColors.onTertiaryContainer,
  ],
  ["--md-sys-color-error", MaterialDynamicColors.error],
  ["--md-sys-color-on-error", MaterialDynamicColors.onError],
  ["--md-sys-color-error-container", MaterialDynamicColors.errorContainer],
  [
    "--md-sys-color-on-error-container",
    MaterialDynamicColors.onErrorContainer,
  ],
  ["--md-sys-color-surface", MaterialDynamicColors.surface],
  ["--md-sys-color-surface-dim", MaterialDynamicColors.surfaceDim],
  ["--md-sys-color-surface-bright", MaterialDynamicColors.surfaceBright],
  [
    "--md-sys-color-surface-container-lowest",
    MaterialDynamicColors.surfaceContainerLowest,
  ],
  [
    "--md-sys-color-surface-container-low",
    MaterialDynamicColors.surfaceContainerLow,
  ],
  ["--md-sys-color-surface-container", MaterialDynamicColors.surfaceContainer],
  [
    "--md-sys-color-surface-container-high",
    MaterialDynamicColors.surfaceContainerHigh,
  ],
  [
    "--md-sys-color-surface-container-highest",
    MaterialDynamicColors.surfaceContainerHighest,
  ],
  ["--md-sys-color-on-surface", MaterialDynamicColors.onSurface],
  [
    "--md-sys-color-on-surface-variant",
    MaterialDynamicColors.onSurfaceVariant,
  ],
  ["--md-sys-color-outline", MaterialDynamicColors.outline],
  ["--md-sys-color-outline-variant", MaterialDynamicColors.outlineVariant],
  ["--md-sys-color-inverse-surface", MaterialDynamicColors.inverseSurface],
  ["--md-sys-color-inverse-on-surface", MaterialDynamicColors.inverseOnSurface],
  ["--md-sys-color-inverse-primary", MaterialDynamicColors.inversePrimary],
] as const;

export function applyM3ETheme(settings: ThemeSettings): boolean {
  const isDark = resolveIsDark(settings.mode);
  const root = document.documentElement;
  root.setAttribute("data-theme", isDark ? "dark" : "light");
  root.style.colorScheme = isDark ? "dark" : "light";

  try {
    const scheme = buildScheme(settings.seedHex, isDark, settings.variant);
    for (const [cssVar, token] of TOKEN_MAP) {
      root.style.setProperty(cssVar, hexFromArgb(token.getArgb(scheme)));
    }
  } catch {
    // Fallback to stylesheet defaults
  }

  // Soft, pleasant harmonized status tones (never neon or clashing)
  if (isDark) {
    root.style.setProperty("--md-sys-color-success", "#8FD9A8");
    root.style.setProperty("--md-sys-color-on-success", "#0D381F");
    root.style.setProperty("--md-sys-color-success-container", "#1F4F32");
    root.style.setProperty("--md-sys-color-on-success-container", "#C9F2D7");
    root.style.setProperty("--md-sys-color-warning", "#F4C26B");
    root.style.setProperty("--md-sys-color-on-warning", "#402B00");
    root.style.setProperty("--md-sys-color-warning-container", "#5B3E05");
    root.style.setProperty("--md-sys-color-on-warning-container", "#FFE6B8");
  } else {
    root.style.setProperty("--md-sys-color-success", "#286C47");
    root.style.setProperty("--md-sys-color-on-success", "#FFFFFF");
    root.style.setProperty("--md-sys-color-success-container", "#D2F2DE");
    root.style.setProperty("--md-sys-color-on-success-container", "#0A331C");
    root.style.setProperty("--md-sys-color-warning", "#8A5B0A");
    root.style.setProperty("--md-sys-color-on-warning", "#FFFFFF");
    root.style.setProperty("--md-sys-color-warning-container", "#FFE8BF");
    root.style.setProperty("--md-sys-color-on-warning-container", "#332000");
  }

  return isDark;
}
