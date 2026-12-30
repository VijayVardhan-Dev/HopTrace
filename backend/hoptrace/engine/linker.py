"""Exact-ID and hybrid exact+fuzzy graph linker using networkx and rapidfuzz."""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Sequence

import networkx as nx
from rapidfuzz import fuzz
from rapidfuzz.utils import default_process

from hoptrace.config import (
    CORRELATION_ID_KEYS,
    EXACT_LINK_CONFIDENCE,
    FUZZY_AMOUNT_TOLERANCE,
    FUZZY_MATCH_MIN_MARGIN,
    FUZZY_MATCH_THRESHOLD,
    FUZZY_TIME_WINDOW_SECONDS,
)
from hoptrace.schemas import LinkedTrace, LinkMethod, NormalizedEvent


def _derive_trace_id(events: Sequence[NormalizedEvent], used_ids: set[str]) -> str:
    """Derive a unique, deterministic trace_id from the component's canonical IDs."""
    base: str | None = None
    for key in CORRELATION_ID_KEYS:
        values = sorted(
            {
                val
                for event in events
                if (val := event.correlation_ids.get(key)) is not None
            }
        )
        if values:
            base = f"trc-{values[0].lower()}"
            break
    if base is None:
        fallback_id = min(event.event_id for event in events)
        base = f"trc-{fallback_id.lower()}"

    candidate = base
    suffix = 2
    while candidate in used_ids:
        candidate = f"{base}-{suffix}"
        suffix += 1
    used_ids.add(candidate)
    return candidate


def _build_exact_graph(events: list[NormalizedEvent]) -> nx.Graph[str]:
    """Build an undirected graph linking events sharing non-null exact correlation IDs."""
    graph: nx.Graph[str] = nx.Graph()
    buckets: dict[tuple[str, str], list[str]] = defaultdict(list)

    for event in events:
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
            graph.add_edge(anchor, other, weight=EXACT_LINK_CONFIDENCE, method="exact")

    return graph


def link_events_exact(events: list[NormalizedEvent]) -> list[LinkedTrace]:
    """Stitch events into LinkedTrace graphs via shared non-null correlation IDs.

    Kept intact for Phase 2 regression tests and baseline comparison.
    """
    if not events:
        return []

    events_by_id = {event.event_id: event for event in events}
    graph = _build_exact_graph(events)
    used_ids: set[str] = set()

    traces: list[LinkedTrace] = []
    for component in nx.connected_components(graph):
        component_events = [events_by_id[eid] for eid in sorted(component)]
        traces.append(
            LinkedTrace(
                trace_id=_derive_trace_id(component_events, used_ids),
                events=component_events,
                link_method="exact",
                link_confidence=EXACT_LINK_CONFIDENCE,
            )
        )

    traces.sort(key=lambda trace: trace.trace_id)
    return traces


def _partial_id_similarity(a: NormalizedEvent, b: NormalizedEvent) -> float | None:
    """Compare non-null correlation IDs across events for mangled/truncated matches.

    Returns the best similarity in [0.0, 1.0] if a meaningful partial match is
    detected (>= 0.70 on normalized tokens of length >= 4), otherwise None.
    """
    best = 0.0
    found = False
    for key in CORRELATION_ID_KEYS:
        val_a = a.correlation_ids.get(key)
        val_b = b.correlation_ids.get(key)
        if not val_a or not val_b:
            continue
        norm_a = default_process(val_a)
        norm_b = default_process(val_b)
        if min(len(norm_a), len(norm_b)) < 4:
            continue
        # Compare compact alphanumeric forms so stripping hyphens/prefixes scores high
        compact_a = norm_a.replace(" ", "").replace("-", "")
        compact_b = norm_b.replace(" ", "").replace("-", "")
        score = fuzz.partial_ratio(compact_a, compact_b, processor=default_process) / 100.0
        if score >= 0.70:
            found = True
            if score > best:
                best = score
    return best if found else None


def _score_fuzzy_pair(
    a: NormalizedEvent,
    b: NormalizedEvent,
    *,
    time_window_seconds: float = FUZZY_TIME_WINDOW_SECONDS,
    amount_tolerance: float = FUZZY_AMOUNT_TOLERANCE,
    allow_same_hop: bool = False,
) -> float | None:
    """Compute composite fuzzy similarity in [0.0, 1.0], or None if blocked by guardrails."""
    # Hard guardrails
    if not allow_same_hop and a.hop == b.hop:
        return None
    if a.currency != b.currency:
        return None
    if abs(a.amount - b.amount) > amount_tolerance:
        return None
    time_diff_s = abs((a.timestamp_utc - b.timestamp_utc).total_seconds())
    if time_diff_s > time_window_seconds:
        return None

    merchant_sim = 1.0 if a.merchant_id == b.merchant_id else 0.0
    customer_sim = (
        fuzz.ratio(
            a.masked_customer_ref,
            b.masked_customer_ref,
            processor=default_process,
        )
        / 100.0
    )
    # Gentle decay across clock-skew tolerance window
    time_sim = max(0.0, 1.0 - (time_diff_s / (time_window_seconds * 1.5)))
    id_sim = _partial_id_similarity(a, b)

    if id_sim is not None:
        return (
            0.20 * merchant_sim
            + 0.30 * customer_sim
            + 0.30 * id_sim
            + 0.20 * time_sim
        )
    return 0.25 * merchant_sim + 0.50 * customer_sim + 0.25 * time_sim


def _classify_component(graph: nx.Graph[str], nodes: set[str]) -> tuple[LinkMethod, float]:
    """Determine link_method and conservative link_confidence from component edges."""
    if len(nodes) <= 1:
        return "exact", EXACT_LINK_CONFIDENCE

    subgraph = graph.subgraph(nodes)
    methods: set[str] = set()
    weights: list[float] = []
    for _u, _v, data in subgraph.edges(data=True):
        methods.add(str(data.get("method", "exact")))
        weights.append(float(data.get("weight", EXACT_LINK_CONFIDENCE)))

    if not weights:
        return "exact", EXACT_LINK_CONFIDENCE

    confidence = round(min(weights), 4)
    if methods == {"exact"}:
        return "exact", EXACT_LINK_CONFIDENCE
    if methods == {"fuzzy"}:
        return "fuzzy", confidence
    return "mixed", confidence


def link_events(
    events: list[NormalizedEvent],
    *,
    fuzzy_threshold: float = FUZZY_MATCH_THRESHOLD,
    fuzzy_margin: float = FUZZY_MATCH_MIN_MARGIN,
    auto_merge_ambiguous: bool = False,
) -> list[LinkedTrace]:
    """Two-stage hybrid linker: exact correlation IDs followed by guarded fuzzy stitching.

    Stage 1 (Exact): connects events sharing non-null exact correlation IDs (weight 1.0).
    Stage 2 (Fuzzy): stitches eligible components when their composite score meets
    ``fuzzy_threshold``. By default, ambiguous candidates must also beat competing
    candidates by ``fuzzy_margin`` and may not merge duplicate hops. Relaxed
    auto-merge mode bypasses those ambiguity guardrails.
    """
    if not events:
        return []

    events_by_id = {event.event_id: event for event in events}
    graph = _build_exact_graph(events)

    # Snapshot initial exact components
    initial_components: list[set[str]] = [
        set(comp) for comp in nx.connected_components(graph)
    ]
    comp_hops: list[set[str]] = [
        {events_by_id[eid].hop for eid in comp} for comp in initial_components
    ]

    # Precompute best event pair score between every eligible disjoint component pair
    comp_candidates: dict[int, list[tuple[float, int, str, str]]] = defaultdict(list)
    pair_best: dict[tuple[int, int], tuple[float, str, str]] = {}

    num_comps = len(initial_components)
    for i in range(num_comps):
        if not auto_merge_ambiguous and len(comp_hops[i]) == 4:
            continue
        for j in range(i + 1, num_comps):
            if not auto_merge_ambiguous and len(comp_hops[j]) == 4:
                continue
            if not auto_merge_ambiguous and not comp_hops[i].isdisjoint(comp_hops[j]):
                continue

            best_score = -1.0
            best_pair: tuple[str, str] | None = None
            for eid_a in initial_components[i]:
                ev_a = events_by_id[eid_a]
                for eid_b in initial_components[j]:
                    ev_b = events_by_id[eid_b]
                    score = _score_fuzzy_pair(
                        ev_a, ev_b, allow_same_hop=auto_merge_ambiguous
                    )
                    if score is not None and score > best_score:
                        best_score = score
                        best_pair = (eid_a, eid_b)

            if best_pair is not None and best_score >= fuzzy_threshold:
                pair_best[(i, j)] = (best_score, best_pair[0], best_pair[1])
                comp_candidates[i].append((best_score, j, best_pair[0], best_pair[1]))
                comp_candidates[j].append((best_score, i, best_pair[1], best_pair[0]))

    # Enforce margin guardrail on both endpoints before approving a fuzzy edge
    approved_edges: list[tuple[float, int, int, str, str]] = []
    for (i, j), (score, eid_a, eid_b) in pair_best.items():
        if not auto_merge_ambiguous:
            cands_i = sorted(comp_candidates[i], key=lambda item: item[0], reverse=True)
            cands_j = sorted(comp_candidates[j], key=lambda item: item[0], reverse=True)

            # Must be top candidate for both components and beat runner-up by margin
            if cands_i[0][1] != j or cands_j[0][1] != i:
                continue
            if len(cands_i) > 1 and (score - cands_i[1][0]) < fuzzy_margin:
                continue
            if len(cands_j) > 1 and (score - cands_j[1][0]) < fuzzy_margin:
                continue

        approved_edges.append((score, i, j, eid_a, eid_b))

    # Apply approved fuzzy merges highest-score-first while keeping hop sets disjoint
    approved_edges.sort(key=lambda item: item[0], reverse=True)
    parent = list(range(num_comps))
    merged_hops = [set(h) for h in comp_hops]

    def find(x: int) -> int:
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    for score, i, j, eid_a, eid_b in approved_edges:
        ri, rj = find(i), find(j)
        if ri == rj:
            continue
        if not auto_merge_ambiguous and not merged_hops[ri].isdisjoint(merged_hops[rj]):
            continue
        graph.add_edge(eid_a, eid_b, weight=round(score, 4), method="fuzzy")
        parent[rj] = ri
        merged_hops[ri].update(merged_hops[rj])

    used_ids: set[str] = set()
    traces: list[LinkedTrace] = []
    for component in nx.connected_components(graph):
        comp_set = set(component)
        comp_events = [events_by_id[eid] for eid in sorted(comp_set)]
        link_method, link_confidence = _classify_component(graph, comp_set)
        traces.append(
            LinkedTrace(
                trace_id=_derive_trace_id(comp_events, used_ids),
                events=comp_events,
                link_method=link_method,
                link_confidence=link_confidence,
            )
        )

    traces.sort(key=lambda trace: trace.trace_id)
    return traces
