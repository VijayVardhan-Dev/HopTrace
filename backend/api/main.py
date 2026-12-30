"""Thin FastAPI wrapper exposing HopTrace over HTTP."""

from __future__ import annotations

import statistics
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from itertools import combinations
from typing import Literal

from fastapi import FastAPI, HTTPException, status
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
from hoptrace.engine.timeline import build_timeline
from hoptrace.schemas import (
    EventStatus,
    FaultVerdict,
    GroundTruthLabel,
    HopName,
    LinkedTrace,
    LinkMethod,
    NormalizedEvent,
)
from hoptrace.simulator.cleaner import clean_and_normalize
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


class AnalyzeResponse(BaseModel):
    status: str
    total_traces: int
    failed_traces: int
    healthy_traces: int
    uncertain_count: int
    uncertain_traces: int
    linking_precision: float | None = None
    root_hop_accuracy: float | None = None
    accuracy_vs_ground_truth: float | None = None
    median_triage_time_ms: float


class TraceKPIs(BaseModel):
    total_traces: int
    failed_traces: int
    healthy_traces: int
    uncertain_traces: int
    linking_precision: float | None = None
    root_hop_accuracy: float | None = None
    accuracy_vs_ground_truth: float | None = None
    median_triage_time_ms: float | None = None


class TraceSummaryItem(BaseModel):
    trace_id: str
    link_method: LinkMethod
    link_confidence: float
    hop_count: int
    hops: list[HopName]
    final_status: EventStatus
    verdict: FaultVerdict | None = None
    ground_truth: GroundTruthLabel | None = None
    events: list[NormalizedEvent]


class TraceListResponse(BaseModel):
    kpis: TraceKPIs
    traces: list[TraceSummaryItem]
    total: int


class TraceDetailResponse(BaseModel):
    trace: LinkedTrace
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
        linking_precision=linking_precision,
        root_hop_accuracy=accuracy,
        accuracy_vs_ground_truth=accuracy,
        median_triage_time_ms=median_triage,
    )


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    init_db()
    yield


app = FastAPI(
    title="HopTrace API",
    description="Multi-Hop Payment Failure Isolator (Phase 3 Chaos & Hybrid Linking)",
    version="0.3.0",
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
        linking_precision=kpis.linking_precision,
        root_hop_accuracy=kpis.root_hop_accuracy,
        accuracy_vs_ground_truth=kpis.accuracy_vs_ground_truth,
        median_triage_time_ms=kpis.median_triage_time_ms or 0.0,
    )


@app.get("/api/traces", response_model=TraceListResponse, tags=["traces"])
def list_traces() -> TraceListResponse:
    """Return summary KPIs and linked traces joined with verdicts and labels."""
    traces = [build_timeline(t) for t in get_linked_traces()]
    verdicts = get_fault_verdicts()
    verdicts_by_id = {v.trace_id: v for v in verdicts}
    labels_by_id = {lbl.trace_id: lbl for lbl in get_ground_truth_labels()}
    event_truth = get_event_ground_truth()

    items = [
        TraceSummaryItem(
            trace_id=trace.trace_id,
            link_method=trace.link_method,
            link_confidence=trace.link_confidence,
            hop_count=len(trace.events),
            hops=[e.hop for e in trace.events],
            final_status=_derive_final_status(trace.events),
            verdict=verdicts_by_id.get(trace.trace_id),
            ground_truth=labels_by_id.get(trace.trace_id),
            events=trace.events,
        )
        for trace in traces
    ]
    kpis = _compute_kpis(traces, verdicts, labels_by_id, event_truth)
    return TraceListResponse(kpis=kpis, traces=items, total=len(items))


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
    return TraceDetailResponse(
        trace=ordered_trace,
        verdict=get_fault_verdict(trace_id),
        ground_truth=get_ground_truth_label(trace_id),
    )
