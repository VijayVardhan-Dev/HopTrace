import type {
  AlertsResponse,
  AnalyzeResponse,
  BenchmarkReport,
  GuardrailMode,
  HealthResponse,
  IngestRequest,
  IngestResponse,
  ScenarioPreset,
  SimulateRequest,
  SimulateResponse,
  TraceDetailResponse,
  TraceListResponse,
} from "../types/hoptrace";

const API_BASE = "/api";

export class ApiError extends Error {
  readonly status: number;
  readonly detail: unknown;

  constructor(status: number, message: string, detail?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.detail = detail;
  }
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, {
    headers: {
      "Content-Type": "application/json",
      ...init?.headers,
    },
    ...init,
  });

  if (!response.ok) {
    let detail: unknown;
    let message = `API request failed (${response.status}) for ${path}`;
    try {
      const body = (await response.json()) as { detail?: unknown };
      detail = body.detail ?? body;
      if (typeof body.detail === "string" && body.detail.trim()) {
        message = body.detail;
      }
    } catch {
      detail = await response.text().catch(() => undefined);
    }
    throw new ApiError(response.status, message, detail);
  }

  return (await response.json()) as T;
}

export function getHealth(): Promise<HealthResponse> {
  return requestJson<HealthResponse>("/health");
}

export function simulatePayments(
  payload: SimulateRequest = {}
): Promise<SimulateResponse> {
  return requestJson<SimulateResponse>("/simulate", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function analyzeTraces(): Promise<AnalyzeResponse> {
  return requestJson<AnalyzeResponse>("/analyze", { method: "POST" });
}

export function ingestLogs(payload: IngestRequest): Promise<IngestResponse> {
  return requestJson<IngestResponse>("/ingest", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function listTraces(): Promise<TraceListResponse> {
  return requestJson<TraceListResponse>("/traces");
}

export function listAlerts(): Promise<AlertsResponse> {
  return requestJson<AlertsResponse>("/alerts");
}

export function getTraceDetail(traceId: string): Promise<TraceDetailResponse> {
  return requestJson<TraceDetailResponse>(
    `/traces/${encodeURIComponent(traceId)}`
  );
}

export function getBenchmark(params: {
  scenario?: ScenarioPreset;
  num_payments?: number;
  missing_id_rate?: number;
  seed?: number;
  guardrail_mode?: GuardrailMode;
  fuzzy_margin?: number;
  min_confidence?: number;
  auto_merge_enabled?: boolean;
}): Promise<BenchmarkReport> {
  const search = new URLSearchParams();
  if (params.scenario) search.set("scenario", params.scenario);
  if (params.num_payments !== undefined) {
    search.set("num_payments", String(params.num_payments));
  }
  if (params.missing_id_rate !== undefined) {
    search.set("missing_id_rate", String(params.missing_id_rate));
  }
  if (params.seed !== undefined) search.set("seed", String(params.seed));
  if (params.guardrail_mode) search.set("guardrail_mode", params.guardrail_mode);
  if (params.fuzzy_margin !== undefined) {
    search.set("fuzzy_margin", String(params.fuzzy_margin));
  }
  if (params.min_confidence !== undefined) {
    search.set("min_confidence", String(params.min_confidence));
  }
  if (params.auto_merge_enabled !== undefined) {
    search.set("auto_merge_enabled", String(params.auto_merge_enabled));
  }
  const qs = search.toString();
  return requestJson<BenchmarkReport>(`/benchmark${qs ? `?${qs}` : ""}`);
}
