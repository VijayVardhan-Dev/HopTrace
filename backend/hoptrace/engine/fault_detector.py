"""Calibrated V2 rule-based root-cause fault detector for HopTrace (Phase 3)."""

from __future__ import annotations

import time
from collections import defaultdict

from hoptrace.config import HOP_ORDER, MIN_LINK_CONFIDENCE_FOR_VERDICT
from hoptrace.engine.timeline import detect_clock_skew
from hoptrace.schemas import FaultVerdict, LinkedTrace, NormalizedEvent

_HOP_RANK: dict[str, int] = {hop: idx for idx, hop in enumerate(HOP_ORDER)}
_FAILING_STATUSES = frozenset({"failed", "timeout"})
_CASCADING_CODE_MARKERS = ("DOWNSTREAM", "UPSTREAM")


def _is_cascading_failure(event: NormalizedEvent) -> bool:
    code = (event.error_code or "").upper()
    return any(marker in code for marker in _CASCADING_CODE_MARKERS)


def _format_evidence(event: NormalizedEvent) -> str:
    code = event.error_code if event.error_code is not None else "NONE"
    return (
        f"{event.hop} status={event.status} "
        f"error_code={code} latency_ms={event.latency_ms}"
    )


def _build_evidence(
    trace: LinkedTrace,
    ordered: list[NormalizedEvent],
    root_event: NormalizedEvent | None = None,
    extra_notes: list[str] | None = None,
) -> list[str]:
    selected: list[NormalizedEvent] = []
    if root_event is not None:
        selected.append(root_event)
    for event in ordered:
        if len(selected) >= 4:
            break
        if event not in selected:
            selected.append(event)

    evidence = [_format_evidence(e) for e in selected]
    if trace.link_method in ("fuzzy", "mixed"):
        evidence.append(
            f"link_method={trace.link_method} link_confidence={trace.link_confidence:.2f}"
        )
    if extra_notes:
        evidence.extend(extra_notes)
    return evidence


def _group_by_hop(ordered: list[NormalizedEvent]) -> dict[str, list[NormalizedEvent]]:
    grouped: dict[str, list[NormalizedEvent]] = defaultdict(list)
    for event in ordered:
        grouped[event.hop].append(event)
    return grouped


def detect_root_hop(trace: LinkedTrace) -> FaultVerdict:
    """Isolate the originating root hop using V2 causal, retry, and uncertainty rules."""
    started = time.perf_counter()

    def finalize(
        root_hop: str,
        confidence: float,
        reason: str,
        evidence: list[str],
    ) -> FaultVerdict:
        elapsed_ms = (time.perf_counter() - started) * 1000.0
        return FaultVerdict(
            trace_id=trace.trace_id,
            root_hop=root_hop,  # type: ignore[arg-type]
            confidence=round(max(0.0, min(1.0, confidence)), 4),
            reason=reason,
            evidence=evidence,
            triage_time_ms=elapsed_ms,
        )

    if not trace.events:
        return finalize(
            root_hop="uncertain",
            confidence=0.0,
            reason="Trace contains no events to evaluate.",
            evidence=[],
        )

    ordered = sorted(
        trace.events,
        key=lambda e: (_HOP_RANK.get(e.hop, len(HOP_ORDER)), e.timestamp_utc, e.event_id),
    )
    skew_notes = detect_clock_skew(ordered)

    # Guardrail 1: Refuse to blame a hop when trace linkage confidence is too low
    if trace.link_confidence < MIN_LINK_CONFIDENCE_FOR_VERDICT:
        return finalize(
            root_hop="uncertain",
            confidence=min(0.48, trace.link_confidence * 0.6),
            reason=(
                f"Trace link confidence ({trace.link_confidence:.2f}) is below "
                f"threshold ({MIN_LINK_CONFIDENCE_FOR_VERDICT:.2f}); refusing to blame a specific hop."
            ),
            evidence=_build_evidence(trace, ordered, extra_notes=skew_notes),
        )

    # Retry-aware per-hop effective state (last chronological attempt wins)
    by_hop = _group_by_hop(ordered)
    effective_by_hop: dict[str, NormalizedEvent] = {}
    retry_notes: list[str] = []
    recovered_hops: set[str] = set()

    for hop in HOP_ORDER:
        attempts = by_hop.get(hop)
        if not attempts:
            continue
        final_event = attempts[-1]
        effective_by_hop[hop] = final_event
        if len(attempts) > 1:
            had_earlier_fail = any(a.status in _FAILING_STATUSES for a in attempts[:-1])
            if had_earlier_fail and final_event.status == "success":
                recovered_hops.add(hop)
                retry_notes.append(
                    f"{hop} recovered after {len(attempts)} attempts "
                    f"(attempt 1={attempts[0].status}, final=success)"
                )
            elif final_event.status in _FAILING_STATUSES:
                retry_notes.append(
                    f"{hop} failed after {len(attempts)} attempts "
                    f"(final error_code={final_event.error_code or 'NONE'})"
                )

    extra_notes = retry_notes + skew_notes
    effective_events = [effective_by_hop[h] for h in HOP_ORDER if h in effective_by_hop]
    failing = [e for e in effective_events if e.status in _FAILING_STATUSES]

    if not failing:
        present_hops = set(effective_by_hop.keys())
        all_succeeded = all(e.status == "success" for e in effective_events)
        if all_succeeded and present_hops == set(HOP_ORDER):
            reason = (
                "All four payment hops completed successfully after retry recovery."
                if recovered_hops
                else "All four payment hops completed successfully with no errors."
            )
            return finalize(
                root_hop="none",
                confidence=0.98 * trace.link_confidence,
                reason=reason,
                evidence=_build_evidence(trace, ordered, extra_notes=extra_notes),
            )
        missing = [hop for hop in HOP_ORDER if hop not in present_hops]
        reason = (
            f"Incomplete trace with no failing hop recorded (missing: {', '.join(missing)})."
            if missing
            else "No failing hop recorded, but at least one hop remains pending."
        )
        return finalize(
            root_hop="uncertain",
            confidence=0.35,
            reason=reason,
            evidence=_build_evidence(trace, ordered, extra_notes=extra_notes),
        )

    primary_failures = [e for e in failing if not _is_cascading_failure(e)]

    # If a primary (non-cascading) failure exists, attribute the deepest primary hop
    if primary_failures:
        root_event = max(
            primary_failures,
            key=lambda e: (_HOP_RANK.get(e.hop, -1), e.timestamp_utc),
        )
        root_rank = _HOP_RANK.get(root_event.hop, -1)
        downstream_successes = [
            e
            for e in effective_events
            if _HOP_RANK.get(e.hop, -1) > root_rank and e.status == "success"
        ]
        if downstream_successes:
            return finalize(
                root_hop="uncertain",
                confidence=0.40,
                reason=(
                    f"Contradictory signals: {root_event.hop} failed "
                    f"({root_event.error_code or 'NONE'}) while downstream hop "
                    f"{downstream_successes[0].hop} succeeded."
                ),
                evidence=_build_evidence(
                    trace, ordered, root_event=root_event, extra_notes=extra_notes
                ),
            )

        cascaded_hops = [
            e.hop
            for e in failing
            if e.event_id != root_event.event_id and _is_cascading_failure(e)
        ]
        code = root_event.error_code or "NONE"
        attempts_count = len(by_hop.get(root_event.hop, [root_event]))
        retry_clause = (
            f" after {attempts_count} attempts" if attempts_count > 1 else ""
        )
        if cascaded_hops:
            reason = (
                f"{root_event.hop} originated a {root_event.status} ({code})"
                f"{retry_clause}, cascading to {', '.join(cascaded_hops)}."
            )
            base_conf = 0.95
        else:
            reason = (
                f"{root_event.hop} failed with {root_event.status} ({code})"
                f"{retry_clause} and halted downstream payment processing."
            )
            base_conf = 0.96

        return finalize(
            root_hop=root_event.hop,
            confidence=base_conf * trace.link_confidence,
            reason=reason,
            evidence=_build_evidence(
                trace, ordered, root_event=root_event, extra_notes=extra_notes
            ),
        )

    # Guardrail 2: All failing events carried generic cascading/downstream error codes.
    # If downstream hops are missing/unlinked, refuse to blame an upstream hop honestly.
    deepest_failing = max(
        failing, key=lambda e: (_HOP_RANK.get(e.hop, -1), e.timestamp_utc)
    )
    deepest_fail_rank = _HOP_RANK.get(deepest_failing.hop, -1)
    max_present_rank = max(_HOP_RANK.get(e.hop, -1) for e in effective_events)
    if max_present_rank < len(HOP_ORDER) - 1:
        missing_downstream = [
            h for h in HOP_ORDER if _HOP_RANK[h] > max(deepest_fail_rank, max_present_rank)
        ]
        return finalize(
            root_hop="uncertain",
            confidence=0.45,
            reason=(
                f"{deepest_failing.hop} logged a generic cascading error "
                f"({deepest_failing.error_code or 'NONE'}), but downstream hop log(s) "
                f"({', '.join(missing_downstream)}) are missing or unlinked."
            ),
            evidence=_build_evidence(
                trace, ordered, root_event=deepest_failing, extra_notes=extra_notes
            ),
        )

    return finalize(
        root_hop=deepest_failing.hop,
        confidence=0.72 * trace.link_confidence,
        reason=(
            f"Deepest failing hop is {deepest_failing.hop} "
            f"({deepest_failing.error_code or 'NONE'}); all failing hops reported cascading errors."
        ),
        evidence=_build_evidence(
            trace, ordered, root_event=deepest_failing, extra_notes=extra_notes
        ),
    )
