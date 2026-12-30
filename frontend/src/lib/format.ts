import type {
  HopName,
  LinkMethod,
  RootHop,
  ScenarioPreset,
} from "../types/hoptrace";

export const HOP_ORDER: readonly HopName[] = [
  "checkout",
  "payment_gateway",
  "fraud_engine",
  "bank_api",
];

export const HOP_LABELS: Record<RootHop, string> = {
  checkout: "Checkout",
  payment_gateway: "Gateway",
  fraud_engine: "Fraud Check",
  bank_api: "Bank",
  none: "Healthy",
  uncertain: "Unsure",
};

export const HOP_SHORT_LABELS: Record<HopName, string> = {
  checkout: "Checkout",
  payment_gateway: "Gateway",
  fraud_engine: "Fraud",
  bank_api: "Bank",
};

export const LINK_LABELS: Record<LinkMethod, string> = {
  exact: "Exact ID",
  fuzzy: "Auto-matched",
  mixed: "Hybrid",
};

export const SCENARIO_OPTIONS: readonly {
  value: ScenarioPreset;
  label: string;
}[] = [
  { value: "real_world", label: "Real World" },
  { value: "mixed", label: "Mixed Traffic" },
  { value: "bank_timeout_spike", label: "Bank Outage" },
  { value: "fraud_false_positive", label: "Fraud Blocks" },
  { value: "missing_id_cascade", label: "Missing IDs" },
];

export function formatPercent(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return "—";
  }
  return `${(value * 100).toFixed(digits)}%`;
}

export function formatMs(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return "—";
  }
  if (value < 0.1) return `${value.toFixed(3)} ms`;
  if (value < 10) return `${value.toFixed(2)} ms`;
  return `${value.toFixed(1)} ms`;
}

export function formatCurrency(
  amount: number | null | undefined,
  currency: string | null | undefined
): string {
  if (amount === null || amount === undefined) return "—";
  const code = currency ?? "USD";
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: code,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `${code} ${amount.toFixed(2)}`;
  }
}

export function formatTimestamp(iso: string | null | undefined): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toISOString().slice(11, 23) + " UTC";
}

