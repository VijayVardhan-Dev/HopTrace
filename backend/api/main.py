"""Thin FastAPI wrapper exposing HopTrace over HTTP."""

from __future__ import annotations

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, status
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from hoptrace.db import (
    get_fault_verdict,
    get_ground_truth_label,
    get_linked_trace,
    get_linked_traces,
    init_db,
)
from hoptrace.schemas import FaultVerdict, GroundTruthLabel, LinkedTrace


class HealthResponse(BaseModel):
    status: str


class StubResponse(BaseModel):
    status: str
    message: str


class TraceListResponse(BaseModel):
    traces: list[LinkedTrace]
    total: int


class TraceDetailResponse(BaseModel):
    trace: LinkedTrace
    verdict: FaultVerdict | None = None
    ground_truth: GroundTruthLabel | None = None


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    init_db()
    yield


app = FastAPI(
    title="HopTrace API",
    description="Multi-Hop Payment Failure Isolator (Phase 1 Scaffold)",
    version="0.1.0",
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


@app.post(
    "/api/simulate",
    status_code=status.HTTP_501_NOT_IMPLEMENTED,
    response_model=StubResponse,
    tags=["pipeline"],
)
def simulate_payments() -> StubResponse:
    """Stub endpoint for generating synthetic multi-hop payment logs (Phase 2)."""
    raise HTTPException(
        status_code=status.HTTP_501_NOT_IMPLEMENTED,
        detail={
            "status": "not_implemented",
            "message": "Simulation engine will be implemented in Phase 2.",
        },
    )


@app.post(
    "/api/analyze",
    status_code=status.HTTP_501_NOT_IMPLEMENTED,
    response_model=StubResponse,
    tags=["pipeline"],
)
def analyze_traces() -> StubResponse:
    """Stub endpoint for cross-hop trace linking and fault isolation (Phase 2)."""
    raise HTTPException(
        status_code=status.HTTP_501_NOT_IMPLEMENTED,
        detail={
            "status": "not_implemented",
            "message": "Trace linking and fault detection will be implemented in Phase 2.",
        },
    )


@app.get("/api/traces", response_model=TraceListResponse, tags=["traces"])
def list_traces() -> TraceListResponse:
    """List persisted linked traces (empty until Phase 2 populates data)."""
    traces = get_linked_traces()
    return TraceListResponse(traces=traces, total=len(traces))


@app.get("/api/traces/{trace_id}", response_model=TraceDetailResponse, tags=["traces"])
def get_trace_detail(trace_id: str) -> TraceDetailResponse:
    """Return a linked trace with its optional fault verdict and ground-truth label."""
    trace = get_linked_trace(trace_id)
    if trace is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Trace '{trace_id}' not found.",
        )
    return TraceDetailResponse(
        trace=trace,
        verdict=get_fault_verdict(trace_id),
        ground_truth=get_ground_truth_label(trace_id),
    )
