"""Thin FastAPI wrapper exposing HopTrace over HTTP."""

from __future__ import annotations

import statistics
from collections import Counter
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from itertools import combinations
from typing import Any, Literal

from fastapi import FastAPI, HTTPException, Query, status
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from hoptrace.config import HOP_ORDER
from hoptrace.db import (
    clear_all_tables,
    get_event_ground_truth,
    get_events,
    get_fault_verdict,
    get_fault_verdicts,
    get_ground_truth_label,
    get_ground_truth_labels,
    get_linked_trace,
    get_linked_traces,
    init_db,
    insert_event_ground_truth,
    insert_events,
    insert_fault_verdicts,
    insert_ground_truth_labels,
    insert_linked_traces,
)
from hoptrace.engine.fault_detector import detect_root_hop
from hoptrace.engine.linker import link_events
from hoptrace.engine.spike_detector import detect_failure_spikes
from hoptrace.engine.timeline import build_timeline, detect_clock_skew
from hoptrace.evaluation.benchmark import run_benchmark
from hoptrace.schemas import (
    EventStatus,
    FaultVerdict,
    GroundTruthLabel,
    HopName,
    LinkedTrace,
    LinkMethod,
    NormalizedEvent,
    RootHop,
    SpikeAlert,
)
from hoptrace.simulator.adapter import LogFormat, parse_and_adapt_logs
from hoptrace.simulator.cleaner import (
    clean_and_normalize,
    clean_and_normalize_with_stats,
)
from hoptrace.simulator.generator import (
    ScenarioPreset,
    generate_clean_batch,
    generate_realistic_batch,
)


class HealthResponse(BaseModel):
    status: str


class SimulateRequest(BaseModel):
    mode: Literal["realistic", "clean"] = "realistic"
    scenario: ScenarioPreset = "mixed"
    num_payments: int = Field(default=120, ge=1, le=5000)
    missing_id_rate: float = Field(default=0.20, ge=0.0, le=1.0)
    seed: int = Field(default=42)
    reset: bool = Field(default=True)


class SimulateResponse(BaseModel):
    status: str
    mode: str
    scenario: str
    num_payments: int
    raw_logs_count: int
    events_persisted: int
    ground_truth_count: int
    seed: int


class IngestRequest(BaseModel):
    content: str
    format: LogFormat = "auto"
    filename: str | None = None
    reset: bool = Field(default=True)


class IngestResponse(BaseModel):
    events_ingested: int
    traces_created: int
    failed_traces: int
    pii_masked_count: int
    detected_formats: list[str]


class AnalyzeResponse(BaseModel):
    status: str
    total_traces: int
    failed_traces: int
    healthy_traces: int
    uncertain_count: int
    uncertain_traces: int
    resolved_rate: float | None = None
    fuzzy_recovered_count: int
    linking_precision: float | None = None
    root_hop_accuracy: float | None = None
    accuracy_vs_ground_truth: float | None = None
    median_triage_time_ms: float


class TraceKPIs(BaseModel):
    total_traces: int
    failed_traces: int
    healthy_traces: int
    uncertain_traces: int
    resolved_rate: float | None = None
    fuzzy_recovered_count: int
    linking_precision: float | None = None
    root_hop_accuracy: float | None = None
    accuracy_vs_ground_truth: float | None = None
    median_triage_time_ms: float | None = None


class HopBreakdownItem(BaseModel):
    hop: Literal["checkout", "payment_gateway", "fraud_engine", "bank_api", "uncertain"]
    count: int
    share: float


class TimelineBucket(BaseModel):
    bucket_label: str
    timestamp_utc: str
    failed: int
    uncertain: int
    healthy: int


class TraceSummaryItem(BaseModel):
    trace_id: str
    timestamp_utc: str | None = None
    merchant_id: str | None = None
    amount: float | None = None
    currency: str | None = None
    link_method: LinkMethod
    link_confidence: float
    root_hop: RootHop | None = None
    verdict_confidence: float | None = None
    triage_time_ms: float | None = None
    event_count: int
    hop_count: int
    has_clock_skew: bool
    hops: list[HopName]
    final_status: EventStatus
    verdict: FaultVerdict | None = None
    ground_truth: GroundTruthLabel | None = None
    events: list[NormalizedEvent]


class TraceListResponse(BaseModel):
    kpis: TraceKPIs
    hop_breakdown: list[HopBreakdownItem]
    timeline_buckets: list[TimelineBucket]
    alerts: list[SpikeAlert]
    traces: list[TraceSummaryItem]
    total: int


class AlertsResponse(BaseModel):
    alerts: list[SpikeAlert]
    total: int


class TraceDetailResponse(BaseModel):
    trace: LinkedTrace
    link_method: LinkMethod
    link_confidence: float
    events: list[NormalizedEvent]
    has_clock_skew: bool
    clock_skew_notes: list[str]
    verdict: FaultVerdict | None = None
    ground_truth: GroundTruthLabel | None = None


def _compute_accuracy(
    verdicts: list[FaultVerdict],
    labels_by_id: dict[str, GroundTruthLabel],
) -> float | None:
    compared = [
        (v.root_hop, labels_by_id[v.trace_id].true_root_hop)
        for v in verdicts
        if v.trace_id in labels_by_id
    ]
    if not compared:
        return None
    matches = sum(1 for predicted, truth in compared if predicted == truth)
    return round(matches / len(compared), 4)


def _compute_linking_precision(
    traces: list[LinkedTrace],
    event_truth: dict[str, str],
) -> float | None:
    if not event_truth:
        return None
    total_pairs = 0
    correct_pairs = 0
    for trace in traces:
        if len(trace.events) < 2:
            continue
        for ev_a, ev_b in combinations(trace.events, 2):
            pay_a = event_truth.get(ev_a.event_id)
            pay_b = event_truth.get(ev_b.event_id)
            if pay_a is None or pay_b is None:
                continue
            total_pairs += 1
            if pay_a == pay_b:
                correct_pairs += 1
    if total_pairs == 0:
        return None
    return round(correct_pairs / total_pairs, 4)


def _derive_final_status(events: list[NormalizedEvent]) -> EventStatus:
    if any(e.status == "timeout" for e in events):
        return "timeout"
    if any(e.status == "failed" for e in events):
        return "failed"
    if any(e.status == "pending" for e in events):
        return "pending"
    return "success"


def _compute_kpis(
    traces: list[LinkedTrace],
    verdicts: list[FaultVerdict],
    labels_by_id: dict[str, GroundTruthLabel],
    event_truth: dict[str, str],
) -> TraceKPIs:
    failed_traces = sum(1 for v in verdicts if v.root_hop in HOP_ORDER)
    healthy_traces = sum(1 for v in verdicts if v.root_hop == "none")
    uncertain_traces = sum(1 for v in verdicts if v.root_hop == "uncertain")
    non_healthy_total = failed_traces + uncertain_traces
    resolved_rate = (
        round(failed_traces / non_healthy_total, 4)
        if non_healthy_total > 0
        else (1.0 if len(verdicts) > 0 else None)
    )
    fuzzy_recovered_count = sum(
        1 for t in traces if t.link_method in ("fuzzy", "mixed")
    )
    accuracy = _compute_accuracy(verdicts, labels_by_id)
    linking_precision = _compute_linking_precision(traces, event_truth)
    median_triage = (
        round(statistics.median(v.triage_time_ms for v in verdicts), 4)
        if verdicts
        else None
    )
    return TraceKPIs(
        total_traces=len(traces),
        failed_traces=failed_traces,
        healthy_traces=healthy_traces,
        uncertain_traces=uncertain_traces,
        resolved_rate=resolved_rate,
        fuzzy_recovered_count=fuzzy_recovered_count,
        linking_precision=linking_precision,
        root_hop_accuracy=accuracy,
        accuracy_vs_ground_truth=accuracy,
        median_triage_time_ms=median_triage,
    )


def _build_hop_breakdown(verdicts: list[FaultVerdict]) -> list[HopBreakdownItem]:
    order: tuple[
        Literal["checkout", "payment_gateway", "fraud_engine", "bank_api", "uncertain"],
        ...,
    ] = ("checkout", "payment_gateway", "fraud_engine", "bank_api", "uncertain")
    counts = Counter(v.root_hop for v in verdicts if v.root_hop in order)
    total = sum(counts.values())
    return [
        HopBreakdownItem(
            hop=hop,
            count=counts[hop],
            share=round(counts[hop] / total, 4) if total > 0 else 0.0,
        )
        for hop in order
    ]


def _build_timeline_buckets(
    items: list[TraceSummaryItem],
    bucket_seconds: int = 120,
) -> list[TimelineBucket]:
    dated = [item for item in items if item.timestamp_utc is not None]
    if not dated:
        return []

    parsed: list[tuple[datetime, TraceSummaryItem]] = []
    for item in dated:
        dt = datetime.fromisoformat(item.timestamp_utc or "")
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        parsed.append((dt.astimezone(timezone.utc), item))

    min_ts = min(dt for dt, _ in parsed)
    max_ts = max(dt for dt, _ in parsed)
    span_s = (max_ts - min_ts).total_seconds()
    # Target ~8-12 clean chart buckets regardless of batch size
    if span_s > 0:
        bucket_seconds = max(60, int((span_s // 10) // 60 + 1) * 60)

    buckets: dict[int, dict[str, Any]] = {}
    origin_epoch = int(min_ts.timestamp())
    for dt, item in parsed:
        offset = int(dt.timestamp()) - origin_epoch
        idx = offset // bucket_seconds
        bucket_dt = datetime.fromtimestamp(
            origin_epoch + idx * bucket_seconds, tz=timezone.utc
        )
        if idx not in buckets:
            buckets[idx] = {
                "bucket_label": bucket_dt.strftime("%H:%M"),
                "timestamp_utc": bucket_dt.isoformat(),
                "failed": 0,
                "uncertain": 0,
                "healthy": 0,
            }
        if item.root_hop in HOP_ORDER:
            buckets[idx]["failed"] += 1
        elif item.root_hop == "uncertain":
            buckets[idx]["uncertain"] += 1
        else:
            buckets[idx]["healthy"] += 1

    return [TimelineBucket(**buckets[idx]) for idx in sorted(buckets)]


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    init_db()
    yield


app = FastAPI(
    title="HopTrace API",
    description="Multi-Hop Payment Failure Isolator (Phase 4 Benchmark & Dashboard API)",
    version="0.4.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/health", response_model=HealthResponse, tags=["system"])
def health_check() -> HealthResponse:
    """Return service liveness status."""
    return HealthResponse(status="ok")


@app.get("/api/benchmark", tags=["evaluation"])
def get_benchmark(
    scenario: ScenarioPreset = Query(default="mixed"),
    num_payments: int = Query(default=120, ge=10, le=2000),
    missing_id_rate: float = Query(default=0.20, ge=0.0, le=1.0),
    seed: int = Query(default=42),
    guardrail_mode: Literal["strict", "relaxed"] = Query(default="strict"),
    fuzzy_margin: float | None = Query(default=None, ge=0.0, le=1.0),
    min_confidence: float | None = Query(default=None, ge=0.0, le=1.0),
    auto_merge_enabled: bool | None = Query(default=None),
) -> dict[str, Any]:
    """Run HopTrace vs. Manual Log Search baseline benchmark on identical chaos data."""
    return run_benchmark(
        num_payments=num_payments,
        missing_id_rate=missing_id_rate,
        seed=seed,
        scenario=scenario,
        guardrail_mode=guardrail_mode,
        fuzzy_margin=fuzzy_margin,
        min_confidence=min_confidence,
        auto_merge_enabled=auto_merge_enabled,
    )


@app.post("/api/simulate", response_model=SimulateResponse, tags=["pipeline"])
def simulate_payments(payload: SimulateRequest | None = None) -> SimulateResponse:
    """Generate multi-hop logs (realistic chaos or clean), mask PII, and persist."""
    request = payload or SimulateRequest()
    if request.reset:
        clear_all_tables()

    if request.mode == "clean":
        raw_logs, labels = generate_clean_batch(
            num_payments=request.num_payments,
            seed=request.seed,
        )
        event_truth: dict[str, str] = {}
        scenario_used = "clean"
    else:
        raw_logs, labels, event_truth = generate_realistic_batch(
            num_payments=request.num_payments,
            missing_id_rate=request.missing_id_rate,
            seed=request.seed,
            scenario=request.scenario,
        )
        scenario_used = request.scenario

    events = clean_and_normalize(raw_logs)

    events_persisted = insert_events(events)
    labels_persisted = insert_ground_truth_labels(labels)
    if event_truth:
        insert_event_ground_truth(event_truth)

    return SimulateResponse(
        status="ok",
        mode=request.mode,
        scenario=scenario_used,
        num_payments=request.num_payments,
        raw_logs_count=len(raw_logs),
        events_persisted=events_persisted,
        ground_truth_count=labels_persisted,
        seed=request.seed,
    )


@app.post("/api/ingest", response_model=IngestResponse, tags=["pipeline"])
def ingest_external_logs(payload: IngestRequest) -> IngestResponse:
    """Parse, mask PII, store, link, and diagnose user-uploaded JSON/CSV logs."""
    try:
        raw_logs, detected_formats = parse_and_adapt_logs(
            content=payload.content,
            fmt=payload.format,
        )
        events, pii_masked_count = clean_and_normalize_with_stats(raw_logs)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc

    if payload.reset:
        clear_all_tables()

    insert_events(events)
    if not payload.reset:
        events = get_events()

    linked = link_events(events)
    timelines = [build_timeline(trace) for trace in linked]
    verdicts = [detect_root_hop(trace) for trace in timelines]

    insert_linked_traces(timelines)
    insert_fault_verdicts(verdicts)

    failed_traces = sum(1 for v in verdicts if v.root_hop in HOP_ORDER)
    return IngestResponse(
        events_ingested=len(raw_logs),
        traces_created=len(timelines),
        failed_traces=failed_traces,
        pii_masked_count=pii_masked_count,
        detected_formats=detected_formats,
    )


@app.post("/api/analyze", response_model=AnalyzeResponse, tags=["pipeline"])
def analyze_traces() -> AnalyzeResponse:
    """Run hybrid exact+fuzzy linking, skew-resilient timelines, and V2 fault detection."""
    events = get_events()
    if not events:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No normalized events found. Run POST /api/simulate first.",
        )

    linked = link_events(events)
    timelines = [build_timeline(trace) for trace in linked]
    verdicts = [detect_root_hop(trace) for trace in timelines]

    insert_linked_traces(timelines)
    insert_fault_verdicts(verdicts)

    labels_by_id = {lbl.trace_id: lbl for lbl in get_ground_truth_labels()}
    event_truth = get_event_ground_truth()
    kpis = _compute_kpis(timelines, verdicts, labels_by_id, event_truth)

    return AnalyzeResponse(
        status="ok",
        total_traces=kpis.total_traces,
        failed_traces=kpis.failed_traces,
        healthy_traces=kpis.healthy_traces,
        uncertain_count=kpis.uncertain_traces,
        uncertain_traces=kpis.uncertain_traces,
        resolved_rate=kpis.resolved_rate,
        fuzzy_recovered_count=kpis.fuzzy_recovered_count,
        linking_precision=kpis.linking_precision,
        root_hop_accuracy=kpis.root_hop_accuracy,
        accuracy_vs_ground_truth=kpis.accuracy_vs_ground_truth,
        median_triage_time_ms=kpis.median_triage_time_ms or 0.0,
    )


@app.get("/api/alerts", response_model=AlertsResponse, tags=["evaluation"])
def list_alerts() -> AlertsResponse:
    """Return active failure spike alerts computed from analyzed traces."""
    traces = [build_timeline(t) for t in get_linked_traces()]
    verdicts = get_fault_verdicts()
    alerts = detect_failure_spikes(traces, verdicts)
    return AlertsResponse(alerts=alerts, total=len(alerts))


@app.get("/api/traces", response_model=TraceListResponse, tags=["traces"])
def list_traces() -> TraceListResponse:
    """Return KPIs, hop breakdown, timeline buckets, alerts, and trace summaries."""
    traces = [build_timeline(t) for t in get_linked_traces()]
    verdicts = get_fault_verdicts()
    verdicts_by_id = {v.trace_id: v for v in verdicts}
    labels_by_id = {lbl.trace_id: lbl for lbl in get_ground_truth_labels()}
    event_truth = get_event_ground_truth()
    alerts = detect_failure_spikes(traces, verdicts)

    items: list[TraceSummaryItem] = []
    for trace in traces:
        first_event = trace.events[0] if trace.events else None
        verdict = verdicts_by_id.get(trace.trace_id)
        skew_notes = detect_clock_skew(trace.events)
        items.append(
            TraceSummaryItem(
                trace_id=trace.trace_id,
                timestamp_utc=(
                    first_event.timestamp_utc.isoformat()
                    if first_event is not None
                    else None
                ),
                merchant_id=first_event.merchant_id if first_event else None,
                amount=first_event.amount if first_event else None,
                currency=first_event.currency if first_event else None,
                link_method=trace.link_method,
                link_confidence=trace.link_confidence,
                root_hop=verdict.root_hop if verdict else None,
                verdict_confidence=verdict.confidence if verdict else None,
                triage_time_ms=verdict.triage_time_ms if verdict else None,
                event_count=len(trace.events),
                hop_count=len(trace.events),
                has_clock_skew=len(skew_notes) > 0,
                hops=[e.hop for e in trace.events],
                final_status=_derive_final_status(trace.events),
                verdict=verdict,
                ground_truth=labels_by_id.get(trace.trace_id),
                events=trace.events,
            )
        )

    kpis = _compute_kpis(traces, verdicts, labels_by_id, event_truth)
    return TraceListResponse(
        kpis=kpis,
        hop_breakdown=_build_hop_breakdown(verdicts),
        timeline_buckets=_build_timeline_buckets(items),
        alerts=alerts,
        traces=items,
        total=len(items),
    )


@app.get("/api/traces/{trace_id}", response_model=TraceDetailResponse, tags=["traces"])
def get_trace_detail(trace_id: str) -> TraceDetailResponse:
    """Return the full ordered LinkedTrace timeline with verdict and ground truth."""
    trace = get_linked_trace(trace_id)
    if trace is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Trace '{trace_id}' not found.",
        )
    ordered_trace = build_timeline(trace)
    skew_notes = detect_clock_skew(ordered_trace.events)
    return TraceDetailResponse(
        trace=ordered_trace,
        link_method=ordered_trace.link_method,
        link_confidence=ordered_trace.link_confidence,
        events=ordered_trace.events,
        has_clock_skew=len(skew_notes) > 0,
        clock_skew_notes=skew_notes,
        verdict=get_fault_verdict(trace_id),
        ground_truth=get_ground_truth_label(trace_id),
    )
