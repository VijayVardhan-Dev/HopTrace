export type HopName =
  | "checkout"
  | "payment_gateway"
  | "fraud_engine"
  | "bank_api";

export type EventStatus = "success" | "failed" | "timeout" | "pending";

export type LinkMethod = "exact" | "fuzzy" | "mixed";

export type RootHop = HopName | "none" | "uncertain";

export type TrueRootHop = HopName | "none" | "uncertain";

export type ScenarioPreset =
  | "real_world"
  | "mixed"
  | "bank_timeout_spike"
  | "fraud_false_positive"
  | "missing_id_cascade";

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
  payment_id?: string | null;
}

export interface HealthResponse {
  status: string;
}

export interface SimulateRequest {
  mode?: "realistic" | "clean";
  scenario?: ScenarioPreset;
  num_payments?: number;
  missing_id_rate?: number;
  seed?: number;
  reset?: boolean;
}

export interface SimulateResponse {
  status: string;
  mode: string;
  scenario: string;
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
  uncertain_count: number;
  uncertain_traces: number;
  resolved_rate: number | null;
  fuzzy_recovered_count: number;
  linking_precision: number | null;
  root_hop_accuracy: number | null;
  accuracy_vs_ground_truth: number | null;
  median_triage_time_ms: number;
}

export interface TraceKPIs {
  total_traces: number;
  failed_traces: number;
  healthy_traces: number;
  uncertain_traces: number;
  resolved_rate: number | null;
  fuzzy_recovered_count: number;
  linking_precision: number | null;
  root_hop_accuracy: number | null;
  accuracy_vs_ground_truth: number | null;
  median_triage_time_ms: number | null;
}

export type AttributionHop = HopName | "uncertain";

export interface HopBreakdownItem {
  hop: AttributionHop;
  count: number;
  share: number;
}

export interface TimelineBucket {
  bucket_label: string;
  timestamp_utc: string;
  failed: number;
  uncertain: number;
  healthy: number;
}

export interface TraceSummaryItem {
  trace_id: string;
  timestamp_utc: string | null;
  merchant_id: string | null;
  amount: number | null;
  currency: string | null;
  link_method: LinkMethod;
  link_confidence: number;
  root_hop: RootHop | null;
  verdict_confidence: number | null;
  triage_time_ms: number | null;
  event_count: number;
  hop_count: number;
  has_clock_skew: boolean;
  hops: HopName[];
  final_status: EventStatus;
  verdict: FaultVerdict | null;
  ground_truth: GroundTruthLabel | null;
  events: NormalizedEvent[];
}

export type SpikeSeverity = "warning" | "critical";

export interface SpikeAlert {
  alert_id: string;
  window_start_utc: string;
  window_end_utc: string;
  dominant_hop: AttributionHop;
  failure_count: number;
  total_in_window: number;
  failure_rate: number;
  detection_lag_sec: number;
  severity: SpikeSeverity;
  summary: string;
  affected_trace_ids: string[];
}

export interface AlertsResponse {
  alerts: SpikeAlert[];
  total: number;
}

export interface TraceListResponse {
  kpis: TraceKPIs;
  hop_breakdown: HopBreakdownItem[];
  timeline_buckets: TimelineBucket[];
  alerts: SpikeAlert[];
  traces: TraceSummaryItem[];
  total: number;
}

export interface TraceDetailResponse {
  trace: LinkedTrace;
  link_method: LinkMethod;
  link_confidence: number;
  events: NormalizedEvent[];
  has_clock_skew: boolean;
  clock_skew_notes: string[];
  verdict: FaultVerdict | null;
  ground_truth: GroundTruthLabel | null;
}

export type GuardrailMode = "strict" | "relaxed";

export interface GuardrailConfig {
  mode: GuardrailMode;
  label: string;
  description: string;
  fuzzyMargin: number;
  minConfidence: number;
  autoMergeEnabled: boolean;
}

export const GUARDRAIL_CONFIGS: Record<GuardrailMode, GuardrailConfig> = {
  strict: {
    mode: "strict",
    label: "Safe / Strict",
    description: "Tight margin & high confidence; blocks ambiguous merges",
    fuzzyMargin: 0.03,
    minConfidence: 0.92,
    autoMergeEnabled: false,
  },
  relaxed: {
    mode: "relaxed",
    label: "Relaxed",
    description: "Loose margin & auto-merge enabled; risks false merges",
    fuzzyMargin: 0.18,
    minConfidence: 0.72,
    autoMergeEnabled: true,
  },
};

export interface BenchmarkReport {
  scenario: string;
  num_payments: number;
  missing_id_rate: number;
  seed: number;
  guardrail_mode?: GuardrailMode;
  failed_payments_evaluated: number;
  hoptrace: {
    measurement_type: string;
    root_hop_accuracy: number;
    overall_accuracy: number;
    linking_precision: number;
    match_rate?: number;
    false_merges?: number;
    total_merges?: number;
    fuzzy_recovered_count: number;
    uncertain_count: number;
    deferred_count?: number;
    resolved_rate: number;
    median_triage_time_ms: number;
    pipeline_ms_per_trace?: number;
  };
  manual_baseline: {
    measurement_type: string;
    label: string;
    manual_baseline_accuracy: number;
    manual_overall_accuracy: number;
    manual_link_recall: number;
    missing_id_breaks: number;
    manual_estimated_triage_sec: number;
  };
  root_hop_accuracy: number;
  linking_precision: number;
  match_rate?: number;
  false_merges?: number;
  total_merges?: number;
  uncertain_count: number;
  deferred_count?: number;
  resolved_rate: number;
  gate_02_passed?: boolean;
  median_triage_time_ms: number;
  pipeline_ms_per_trace?: number;
  manual_baseline_accuracy: number;
  manual_estimated_triage_sec: number;
  speedup_ratio: number;
  end_to_end_speedup_ratio?: number;
  assumptions: string[];
}

export type IngestFormat = "auto" | "json" | "csv";

export interface IngestRequest {
  content: string;
  format?: IngestFormat;
  filename?: string | null;
  reset?: boolean;
}

export interface IngestResponse {
  events_ingested: number;
  traces_created: number;
  failed_traces: number;
  pii_masked_count: number;
  detected_formats: string[];
}
