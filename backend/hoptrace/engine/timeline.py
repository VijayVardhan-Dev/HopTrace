"""Chronological timeline builder for LinkedTrace journeys (Phase 2)."""

from __future__ import annotations

from hoptrace.config import HOP_ORDER
from hoptrace.schemas import LinkedTrace

_HOP_RANK: dict[str, int] = {hop: idx for idx, hop in enumerate(HOP_ORDER)}


def build_timeline(trace: LinkedTrace) -> LinkedTrace:
    """Sort a trace's events chronologically with canonical hop order as tie-breaker.

    Canonical tie-breaker order:
      checkout -> payment_gateway -> fraud_engine -> bank_api
    """
    ordered_events = sorted(
        trace.events,
        key=lambda event: (
            event.timestamp_utc,
            _HOP_RANK.get(event.hop, len(HOP_ORDER)),
            event.event_id,
        ),
    )
    return trace.model_copy(update={"events": ordered_events})
