export type HopName =
  | "checkout"
  | "payment_gateway"
  | "fraud_engine"
  | "bank_api";

export type EventStatus = "success" | "failed" | "timeout" | "pending";

export type LinkMethod = "exact" | "fuzzy" | "mixed";

export type RootHop = HopName | "uncertain";

export type TrueRootHop = HopName | "none";

export interface CorrelationIds {
  order_id: string | null;
  gateway_txn_id: string | null;
  fraud_ref_id: string | null;
  bank_rrn: string | null;
}

export interface NormalizedEvent {
  event_id: string;
  hop: HopName;
  timestamp_utc: string;
  amount: number;
  currency: string;
  merchant_id: string;
  masked_customer_ref: string;
  correlation_ids: CorrelationIds;
  status: EventStatus;
  error_code: string | null;
  error_message: string | null;
  latency_ms: number;
  raw_log_ref: string;
}

export interface LinkedTrace {
  trace_id: string;
  events: NormalizedEvent[];
  link_method: LinkMethod;
  link_confidence: number;
}

export interface FaultVerdict {
  trace_id: string;
  root_hop: RootHop;
  confidence: number;
  reason: string;
  evidence: string[];
  triage_time_ms: number;
}

export interface GroundTruthLabel {
  trace_id: string;
  true_root_hop: TrueRootHop;
  scenario_name: string;
}

export interface HealthResponse {
  status: string;
}

export interface StubResponse {
  status: string;
  message: string;
}

export interface TraceListResponse {
  traces: LinkedTrace[];
  total: number;
}

export interface TraceDetailResponse {
  trace: LinkedTrace;
  verdict: FaultVerdict | null;
  ground_truth: GroundTruthLabel | null;
}
