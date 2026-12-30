"""Exact-ID graph linker using networkx connected components (Phase 2)."""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Sequence

import networkx as nx

from hoptrace.config import CORRELATION_ID_KEYS, EXACT_LINK_CONFIDENCE
from hoptrace.schemas import LinkedTrace, NormalizedEvent


def _derive_trace_id(events: Sequence[NormalizedEvent]) -> str:
    """Derive a deterministic trace_id from the component's canonical IDs."""
    for key in CORRELATION_ID_KEYS:
        values = sorted(
            {
                val
                for event in events
                if (val := event.correlation_ids.get(key)) is not None
            }
        )
        if values:
            return f"trc-{values[0].lower()}"
    fallback_id = min(event.event_id for event in events)
    return f"trc-{fallback_id.lower()}"


def link_events_exact(events: list[NormalizedEvent]) -> list[LinkedTrace]:
    """Stitch events into LinkedTrace graphs via shared non-null correlation IDs.

    Each NormalizedEvent is a node in an undirected networkx.Graph. Two events
    are connected when they share the same non-null value for any correlation ID
    key (`order_id`, `gateway_txn_id`, `fraud_ref_id`, `bank_rrn`). Connected
    components become LinkedTrace objects with link_method="exact" and
    link_confidence=1.0.
    """
    if not events:
        return []

    graph: nx.Graph[str] = nx.Graph()
    events_by_id: dict[str, NormalizedEvent] = {}
    buckets: dict[tuple[str, str], list[str]] = defaultdict(list)

    for event in events:
        events_by_id[event.event_id] = event
        graph.add_node(event.event_id)
        for key in CORRELATION_ID_KEYS:
            value = event.correlation_ids.get(key)
            if value is not None:
                buckets[(key, value)].append(event.event_id)

    for node_ids in buckets.values():
        if len(node_ids) < 2:
            continue
        anchor = node_ids[0]
        for other in node_ids[1:]:
            graph.add_edge(anchor, other)

    traces: list[LinkedTrace] = []
    for component in nx.connected_components(graph):
        component_events = [events_by_id[eid] for eid in sorted(component)]
        traces.append(
            LinkedTrace(
                trace_id=_derive_trace_id(component_events),
                events=component_events,
                link_method="exact",
                link_confidence=EXACT_LINK_CONFIDENCE,
            )
        )

    traces.sort(key=lambda trace: trace.trace_id)
    return traces
