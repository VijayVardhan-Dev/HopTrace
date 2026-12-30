"""Pydantic v2 domain models for HopTrace."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from hoptrace.config import CORRELATION_ID_KEYS

HopName = Literal["checkout", "payment_gateway", "fraud_engine", "bank_api"]
EventStatus = Literal["success", "failed", "timeout", "pending"]
LinkMethod = Literal["exact", "fuzzy", "mixed"]
RootHop = Literal[
    "checkout", "payment_gateway", "fraud_engine", "bank_api", "none", "uncertain"
]
TrueRootHop = Literal[
    "checkout", "payment_gateway", "fraud_engine", "bank_api", "none", "uncertain"
]


def _default_correlation_ids() -> dict[str, str | None]:
    return {key: None for key in CORRELATION_ID_KEYS}


class NormalizedEvent(BaseModel):
    """Canonical representation of a single payment hop log event."""

    model_config = ConfigDict(extra="forbid")

    event_id: str = Field(min_length=1)
    hop: HopName
    timestamp_utc: datetime
    amount: float = Field(ge=0.0)
    currency: str = Field(min_length=3, max_length=3)
    merchant_id: str = Field(min_length=1)
    masked_customer_ref: str = Field(min_length=1)
    correlation_ids: dict[str, str | None] = Field(
        default_factory=_default_correlation_ids
    )
    status: EventStatus
    error_code: str | None = None
    error_message: str | None = None
    latency_ms: int = Field(ge=0)
    raw_log_ref: str = Field(min_length=1)

    @field_validator("timestamp_utc")
    @classmethod
    def ensure_utc_timestamp(cls, value: datetime) -> datetime:
        if value.tzinfo is None:
            return value.replace(tzinfo=timezone.utc)
        return value.astimezone(timezone.utc)

    @field_validator("currency")
    @classmethod
    def normalize_currency(cls, value: str) -> str:
        return value.upper()

    @field_validator("correlation_ids")
    @classmethod
    def normalize_correlation_ids(
        cls, value: dict[str, str | None]
    ) -> dict[str, str | None]:
        unknown_keys = set(value.keys()) - set(CORRELATION_ID_KEYS)
        if unknown_keys:
            raise ValueError(
                f"Unexpected correlation_ids keys: {sorted(unknown_keys)}. "
                f"Allowed keys: {list(CORRELATION_ID_KEYS)}"
            )
        normalized: dict[str, str | None] = {}
        for key in CORRELATION_ID_KEYS:
            raw = value.get(key)
            if raw is None or (isinstance(raw, str) and raw.strip() == ""):
                normalized[key] = None
            else:
                normalized[key] = raw.strip()
        return normalized


class LinkedTrace(BaseModel):
    """A stitched multi-hop payment journey linked across hop logs."""

    model_config = ConfigDict(extra="forbid")

    trace_id: str = Field(min_length=1)
    events: list[NormalizedEvent] = Field(default_factory=list)
    link_method: LinkMethod
    link_confidence: float = Field(ge=0.0, le=1.0)


class FaultVerdict(BaseModel):
    """Root-cause isolation output produced for a linked trace."""

    model_config = ConfigDict(extra="forbid")

    trace_id: str = Field(min_length=1)
    root_hop: RootHop
    confidence: float = Field(ge=0.0, le=1.0)
    reason: str = Field(min_length=1)
    evidence: list[str] = Field(default_factory=list)
    triage_time_ms: float = Field(ge=0.0)


class GroundTruthLabel(BaseModel):
    """Ground-truth failure label attached to simulated traces for evaluation."""

    model_config = ConfigDict(extra="forbid")

    trace_id: str = Field(min_length=1)
    true_root_hop: TrueRootHop
    scenario_name: str = Field(min_length=1)
    payment_id: str | None = None


SpikeHop = Literal[
    "checkout", "payment_gateway", "fraud_engine", "bank_api", "uncertain"
]
SpikeSeverity = Literal["warning", "critical"]


class SpikeAlert(BaseModel):
    """Time-windowed failure spike alert raised from analyzed traces."""

    model_config = ConfigDict(extra="forbid")

    alert_id: str = Field(min_length=1)
    window_start_utc: str = Field(min_length=1)
    window_end_utc: str = Field(min_length=1)
    dominant_hop: SpikeHop
    failure_count: int = Field(ge=1)
    total_in_window: int = Field(ge=1)
    failure_rate: float = Field(ge=0.0, le=1.0)
    detection_lag_sec: float = Field(ge=0.0)
    severity: SpikeSeverity
    summary: str = Field(min_length=1)
    affected_trace_ids: list[str] = Field(default_factory=list)
