import type {
  EventStatus,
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
  payment_gateway: "Payment Gateway",
  fraud_engine: "Fraud Engine",
  bank_api: "Bank API",
  none: "Healthy",
  uncertain: "Uncertain",
};

export const SCENARIO_OPTIONS: readonly {
  value: ScenarioPreset;
  label: string;
}[] = [
  { value: "mixed", label: "Mixed Chaos" },
  { value: "bank_timeout_spike", label: "Bank Timeout Spike" },
  { value: "fraud_false_positive", label: "Fraud False Positive" },
  { value: "missing_id_cascade", label: "Missing-ID Cascade" },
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

export function rootHopBadgeClass(hop: RootHop | null | undefined): string {
  if (hop === "none") return "bg-[#EBF7EE] text-[#1D7A3A]";
  if (hop === "uncertain" || !hop) return "bg-[#FFF6DF] text-[#9A6700]";
  return "bg-[#FDECEC] text-[#C92A2A]";
}

export function statusBadgeClass(status: EventStatus): string {
  if (status === "success") return "bg-[#EBF7EE] text-[#1D7A3A]";
  if (status === "pending") return "bg-[#FFF6DF] text-[#9A6700]";
  return "bg-[#FDECEC] text-[#C92A2A]";
}

export function linkMethodBadgeClass(method: LinkMethod): string {
  if (method === "fuzzy" || method === "mixed") {
    return "bg-[#EBF3FE] text-[#0071E3]";
  }
  return "bg-[#F5F5F7] text-[#6E6E73]";
}
