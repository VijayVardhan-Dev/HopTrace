export type HopName =
  | "checkout"
  | "payment_gateway"
  | "fraud_engine"
  | "bank_api";

export type EventStatus = "success" | "failed" | "timeout" | "pending";

export type LinkMethod = "exact" | "fuzzy" | "mixed";

export type RootHop = HopName | "none" | "uncertain";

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

export interface SimulateRequest {
  num_payments?: number;
  seed?: number;
  reset?: boolean;
}

export interface SimulateResponse {
  status: string;
  num_payments: number;
  raw_logs_count: number;
  events_persisted: number;
  ground_truth_count: number;
  seed: number;
}

export interface AnalyzeResponse {
  status: string;
  total_traces: number;
  failed_traces: number;
  healthy_traces: number;
  uncertain_traces: number;
  accuracy_vs_ground_truth: number | null;
  median_triage_time_ms: number;
}

export interface TraceKPIs {
  total_traces: number;
  failed_traces: number;
  healthy_traces: number;
  uncertain_traces: number;
  accuracy_vs_ground_truth: number | null;
  median_triage_time_ms: number | null;
}

export interface TraceSummaryItem {
  trace_id: string;
  link_method: LinkMethod;
  link_confidence: number;
  hop_count: number;
  hops: HopName[];
  final_status: EventStatus;
  verdict: FaultVerdict | null;
  ground_truth: GroundTruthLabel | null;
  events: NormalizedEvent[];
}

export interface TraceListResponse {
  kpis: TraceKPIs;
  traces: TraceSummaryItem[];
  total: number;
}

export interface TraceDetailResponse {
  trace: LinkedTrace;
  verdict: FaultVerdict | null;
  ground_truth: GroundTruthLabel | null;
}
