"""Clock-skew-resilient timeline builder for LinkedTrace journeys (Phase 3)."""

from __future__ import annotations

from collections.abc import Sequence

from hoptrace.config import HOP_ORDER
from hoptrace.schemas import LinkedTrace, NormalizedEvent

_HOP_RANK: dict[str, int] = {hop: idx for idx, hop in enumerate(HOP_ORDER)}


def build_timeline(trace: LinkedTrace) -> LinkedTrace:
    """Order events primarily by canonical hop order, using timestamps for retries.

    Canonical order:
      checkout -> payment_gateway -> fraud_engine -> bank_api

    Within the same hop (e.g., bank_api retry attempts), events are sorted by
    `timestamp_utc` ascending (with `event_id` as deterministic tie-breaker).
    """
    ordered_events = sorted(
        trace.events,
        key=lambda event: (
            _HOP_RANK.get(event.hop, len(HOP_ORDER)),
            event.timestamp_utc,
            event.event_id,
        ),
    )
    return trace.model_copy(update={"events": ordered_events})


def detect_clock_skew(events: Sequence[NormalizedEvent]) -> list[str]:
    """Return human-readable notes whenever a downstream hop precedes an upstream hop."""
    if len(events) < 2:
        return []

    ordered = sorted(
        events,
        key=lambda e: (_HOP_RANK.get(e.hop, len(HOP_ORDER)), e.timestamp_utc, e.event_id),
    )

    notes: list[str] = []
    # Compare earliest event per hop against previous observed hop's earliest event
    prev_hop: str | None = None
    prev_ts = None
    seen_hops: set[str] = set()

    for event in ordered:
        if event.hop in seen_hops:
            continue
        seen_hops.add(event.hop)
        if prev_hop is not None and prev_ts is not None:
            delta_s = (event.timestamp_utc - prev_ts).total_seconds()
            if delta_s < 0:
                notes.append(
                    f"clock_skew detected: {event.hop} timestamp precedes {prev_hop} "
                    f"by {abs(delta_s):.2f}s"
                )
        prev_hop = event.hop
        prev_ts = event.timestamp_utc

    return notes
