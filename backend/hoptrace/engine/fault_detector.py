"""V1 rule-based root-cause fault detector for HopTrace (Phase 2)."""

from __future__ import annotations

import time

from hoptrace.config import HOP_ORDER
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


def _select_evidence(
    ordered: list[NormalizedEvent], root_event: NormalizedEvent | None = None
) -> list[str]:
    """Select 2-4 concise evidence bullets (or all events if trace has fewer)."""
    if len(ordered) <= 4:
        return [_format_evidence(e) for e in ordered]

    selected: list[NormalizedEvent] = []
    if root_event is not None:
        selected.append(root_event)
    for event in ordered:
        if len(selected) >= 4:
            break
        if event not in selected:
            selected.append(event)
    return [_format_evidence(e) for e in selected]


def detect_root_hop(trace: LinkedTrace) -> FaultVerdict:
    """Isolate the originating root hop for a LinkedTrace using V1 causal rules."""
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
            confidence=confidence,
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
    failing = [e for e in ordered if e.status in _FAILING_STATUSES]

    if not failing:
        present_hops = {e.hop for e in ordered}
        all_succeeded = all(e.status == "success" for e in ordered)
        if all_succeeded and present_hops == set(HOP_ORDER):
            return finalize(
                root_hop="none",
                confidence=0.98,
                reason="All four payment hops completed successfully with no errors.",
                evidence=_select_evidence(ordered),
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
            evidence=_select_evidence(ordered),
        )

    primary_failures = [e for e in failing if not _is_cascading_failure(e)]

    # Check for contradictory evidence: a non-cascading upstream failure followed
    # by a downstream hop that succeeded without being in the causal failure chain.
    if primary_failures:
        root_event = max(
            primary_failures,
            key=lambda e: (_HOP_RANK.get(e.hop, -1), e.timestamp_utc),
        )
        root_rank = _HOP_RANK.get(root_event.hop, -1)
        downstream_successes = [
            e
            for e in ordered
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
                evidence=_select_evidence(ordered, root_event=root_event),
            )

        cascaded_hops = [
            e.hop
            for e in failing
            if e.event_id != root_event.event_id and _is_cascading_failure(e)
        ]
        code = root_event.error_code or "NONE"
        if cascaded_hops:
            reason = (
                f"{root_event.hop} originated a {root_event.status} ({code}), "
                f"cascading to {', '.join(cascaded_hops)}."
            )
            confidence = 0.95
        else:
            reason = (
                f"{root_event.hop} failed with {root_event.status} ({code}) "
                "and halted downstream payment processing."
            )
            confidence = 0.96

        return finalize(
            root_hop=root_event.hop,
            confidence=confidence,
            reason=reason,
            evidence=_select_evidence(ordered, root_event=root_event),
        )

    # All failing events carried cascading/generic error codes: pick deepest hop.
    deepest = max(failing, key=lambda e: (_HOP_RANK.get(e.hop, -1), e.timestamp_utc))
    return finalize(
        root_hop=deepest.hop,
        confidence=0.72,
        reason=(
            f"Deepest failing hop is {deepest.hop} ({deepest.error_code or 'NONE'}); "
            "all failing hops reported cascading errors."
        ),
        evidence=_select_evidence(ordered, root_event=deepest),
    )
