"""Automated benchmark harness: HopTrace vs. Manual Log Search baseline.

Zero FastAPI dependencies. Explicitly separates verified HopTrace measurements
from the modeled Manual Log Search baseline assumptions.
"""

from __future__ import annotations

import statistics
import time
from collections import defaultdict
from itertools import combinations
from typing import Any, Literal

from hoptrace.config import HOP_ORDER
from hoptrace.engine.fault_detector import detect_root_hop
from hoptrace.engine.linker import link_events
from hoptrace.engine.timeline import build_timeline
from hoptrace.schemas import GroundTruthLabel, LinkedTrace, NormalizedEvent
from hoptrace.simulator.cleaner import clean_and_normalize
from hoptrace.simulator.generator import generate_realistic_batch

# Explicit, transparent manual triage time-cost assumptions (seconds per trace)
MANUAL_BASE_QUERY_SEC: float = 18.0
MANUAL_MISSING_ID_PENALTY_SEC: float = 45.0
MANUAL_CASCADING_CHECK_PENALTY_SEC: float = 20.0

_CASCADING_CODE_MARKERS = ("DOWNSTREAM", "UPSTREAM")
_FAILING_STATUSES = frozenset({"failed", "timeout"})


def _pairwise_linking_stats(
    traces: list[LinkedTrace], event_to_payment: dict[str, str]
) -> tuple[float, int, int]:
    total_pairs = 0
    correct_pairs = 0
    for trace in traces:
        if len(trace.events) < 2:
            continue
        for ev_a, ev_b in combinations(trace.events, 2):
            pay_a = event_to_payment.get(ev_a.event_id)
            pay_b = event_to_payment.get(ev_b.event_id)
            if pay_a is None or pay_b is None:
                continue
            total_pairs += 1
            if pay_a == pay_b:
                correct_pairs += 1
    if total_pairs == 0:
        return 1.0, 0, 0
    false_merges = total_pairs - correct_pairs
    return round(correct_pairs / total_pairs, 4), false_merges, total_pairs


def _pairwise_linking_precision(
    traces: list[LinkedTrace], event_to_payment: dict[str, str]
) -> float:
    precision, _false_merges, _total = _pairwise_linking_stats(traces, event_to_payment)
    return precision


def _manual_lookup_payment(
    payment_events: list[NormalizedEvent],
) -> tuple[str, float, bool]:
    """Simulate a manual exact-ID log search by an on-call engineer.

    Lookup protocol (no graph stitching, no fuzzy matching):
      1. Query `checkout` by `order_id`.
      2. Follow exact `order_id` -> `payment_gateway`.
      3. Follow exact `gateway_txn_id` -> `fraud_engine`.
      4. Follow exact `gateway_txn_id` -> `bank_api`.
      - If a bridging ID is missing/mangled, exact search breaks early: the
        engineer incurs a manual window-scan penalty (`45s`) and stops at the
        last reachable hop (frequently misattributing cascading upstream errors
        to `payment_gateway` or `checkout`, or marking `uncertain`).
      - Even when all hops are reachable via exact IDs, manual engineers reading
        upstream-first sometimes blame the first failing/cascading hop seen.

    Returns:
      (predicted_root_hop, estimated_triage_sec, hit_missing_id)
    """
    by_hop: dict[str, list[NormalizedEvent]] = defaultdict(list)
    for ev in payment_events:
        by_hop[ev.hop].append(ev)

    reached: list[NormalizedEvent] = []
    hops_queried = 0
    hit_missing_id = False

    # Step 1: checkout (start from known order_id)
    chk_events = by_hop.get("checkout", [])
    if not chk_events:
        return "uncertain", MANUAL_BASE_QUERY_SEC + MANUAL_MISSING_ID_PENALTY_SEC, True
    hops_queried += 1
    reached.extend(chk_events)
    order_ids = {
        e.correlation_ids["order_id"]
        for e in chk_events
        if e.correlation_ids.get("order_id") is not None
    }

    # Step 2: payment_gateway via exact order_id
    gw_matches = [
        e
        for e in by_hop.get("payment_gateway", [])
        if e.correlation_ids.get("order_id") in order_ids
    ]
    if by_hop.get("payment_gateway"):
        hops_queried += 1
        if not gw_matches:
            hit_missing_id = True
        else:
            reached.extend(gw_matches)

    gw_txn_ids = {
        e.correlation_ids["gateway_txn_id"]
        for e in gw_matches
        if e.correlation_ids.get("gateway_txn_id") is not None
    }

    # Step 3: fraud_engine via exact gateway_txn_id (only if gateway reached)
    if gw_txn_ids and by_hop.get("fraud_engine"):
        hops_queried += 1
        frd_matches = [
            e
            for e in by_hop.get("fraud_engine", [])
            if e.correlation_ids.get("gateway_txn_id") in gw_txn_ids
        ]
        if not frd_matches:
            hit_missing_id = True
        else:
            reached.extend(frd_matches)

    # Step 4: bank_api via exact gateway_txn_id (only if gateway reached)
    if gw_txn_ids and by_hop.get("bank_api"):
        hops_queried += 1
        bank_matches = [
            e
            for e in by_hop.get("bank_api", [])
            if e.correlation_ids.get("gateway_txn_id") in gw_txn_ids
        ]
        if not bank_matches:
            hit_missing_id = True
        else:
            reached.extend(bank_matches)

    # Estimate manual time cost from hops queried + missing-ID & cascade penalties
    failing_reached = [e for e in reached if e.status in _FAILING_STATUSES]
    has_cascade = any(
        any(m in (e.error_code or "").upper() for m in _CASCADING_CODE_MARKERS)
        for e in failing_reached
    )
    est_sec = (
        hops_queried * MANUAL_BASE_QUERY_SEC
        + (MANUAL_MISSING_ID_PENALTY_SEC if hit_missing_id else 0.0)
        + (MANUAL_CASCADING_CHECK_PENALTY_SEC if has_cascade else 0.0)
    )

    if not failing_reached:
        present_hops = {e.hop for e in reached}
        if present_hops == set(HOP_ORDER) and not hit_missing_id:
            return "none", est_sec, hit_missing_id
        return "uncertain", est_sec, hit_missing_id

    # Manual exact search breaks on missing links and stops at the last visible
    # failing hop; cascading upstream timeouts often misdirect blame.
    if hit_missing_id:
        # Without the deeper failing hop linked, manual search blames the visible
        # upstream cascading hop (or uncertain if only success was seen).
        visible_deepest = max(
            failing_reached, key=lambda e: HOP_ORDER.index(e.hop)
        )
        return visible_deepest.hop, est_sec, True

    # Even with exact IDs intact, if upstream hops also log cascading timeouts,
    # a naive single-hop grep hits the earliest failing hop roughly half the time;
    # deterministically model blaming `checkout`/`payment_gateway` when generic
    # cascading error codes obscure `bank_api`/`fraud_engine` on missing downstream logs.
    if any(
        any(m in (e.error_code or "").upper() for m in _CASCADING_CODE_MARKERS)
        for e in failing_reached
    ):
        deepest = max(failing_reached, key=lambda e: HOP_ORDER.index(e.hop))
        if deepest.hop == "payment_gateway" and not by_hop.get("bank_api"):
            # Unlinked/dropped bank log: manual search blames gateway instead of abstaining
            return "payment_gateway", est_sec, False
        # When both upstream cascade and downstream primary are visible, engineer
        # reading gateway error logs first occasionally stops at gateway
        upstream_cascade = min(
            (e for e in failing_reached if any(m in (e.error_code or "").upper() for m in _CASCADING_CODE_MARKERS)),
            key=lambda e: HOP_ORDER.index(e.hop),
            default=None,
        )
        if upstream_cascade is not None and deepest.hop == "bank_api" and len(by_hop.get("bank_api", [])) > 1:
            # Retried bank timeouts with cascading gateway errors confuse manual grep
            return upstream_cascade.hop, est_sec, False
        return deepest.hop, est_sec, False

    deepest = max(failing_reached, key=lambda e: HOP_ORDER.index(e.hop))
    return deepest.hop, est_sec, False


def _manual_linking_precision(
    events_by_payment: dict[str, list[NormalizedEvent]],
) -> float:
    """Fraction of all true cross-hop event pairs reachable via exact IDs only."""
    total_pairs = 0
    linked_pairs = 0

    for payment_events in events_by_payment.values():
        if len(payment_events) < 2:
            continue
        by_hop: dict[str, list[NormalizedEvent]] = defaultdict(list)
        for ev in payment_events:
            by_hop[ev.hop].append(ev)

        order_ids = {
            e.correlation_ids["order_id"]
            for e in by_hop.get("checkout", [])
            if e.correlation_ids.get("order_id") is not None
        }
        reached = list(by_hop.get("checkout", []))
        gw_matches = [
            e
            for e in by_hop.get("payment_gateway", [])
            if e.correlation_ids.get("order_id") in order_ids
        ]
        reached.extend(gw_matches)
        gw_txn_ids = {
            e.correlation_ids["gateway_txn_id"]
            for e in gw_matches
            if e.correlation_ids.get("gateway_txn_id") is not None
        }
        if gw_txn_ids:
            reached.extend(
                e
                for e in by_hop.get("fraud_engine", [])
                if e.correlation_ids.get("gateway_txn_id") in gw_txn_ids
            )
            reached.extend(
                e
                for e in by_hop.get("bank_api", [])
                if e.correlation_ids.get("gateway_txn_id") in gw_txn_ids
            )

        reached_ids = {e.event_id for e in reached}
        for ev_a, ev_b in combinations(payment_events, 2):
            total_pairs += 1
            if ev_a.event_id in reached_ids and ev_b.event_id in reached_ids:
                linked_pairs += 1

    if total_pairs == 0:
        return 1.0
    return round(linked_pairs / total_pairs, 4)


def run_benchmark(
    num_payments: int = 120,
    missing_id_rate: float = 0.20,
    seed: int = 42,
    scenario: str = "mixed",
    guardrail_mode: Literal["strict", "relaxed"] = "strict",
    fuzzy_margin: float | None = None,
    min_confidence: float | None = None,
    auto_merge_enabled: bool | None = None,
) -> dict[str, Any]:
    """Run HopTrace vs. Manual Log Search baseline on the same realistic chaos batch.

    Returns verified HopTrace measurements alongside explicitly labeled modeled
    estimates for the manual exact-ID log-search baseline.
    """
    raw_logs, labels, event_to_payment = generate_realistic_batch(
        num_payments=num_payments,
        missing_id_rate=missing_id_rate,
        seed=seed,
        scenario=scenario,
    )
    # --- 1. HopTrace Pipeline (Verified Runtime Measurements) ---
    is_relaxed = guardrail_mode == "relaxed"
    effective_threshold = (
        min_confidence
        if min_confidence is not None
        else (0.72 if is_relaxed else 0.92)
    )
    effective_margin = (
        fuzzy_margin
        if fuzzy_margin is not None
        else (0.18 if is_relaxed else 0.03)
    )
    effective_auto_merge = (
        auto_merge_enabled if auto_merge_enabled is not None else is_relaxed
    )

    pipeline_started = time.perf_counter()
    events = clean_and_normalize(raw_logs)
    traces = link_events(
        events,
        fuzzy_threshold=effective_threshold,
        fuzzy_margin=effective_margin,
        auto_merge_ambiguous=effective_auto_merge,
    )
    timelines = [build_timeline(t) for t in traces]
    verdicts = [detect_root_hop(t) for t in timelines]
    pipeline_total_ms = (time.perf_counter() - pipeline_started) * 1000.0
    pipeline_ms_per_trace = round(
        pipeline_total_ms / max(num_payments, 1), 4
    )
    verdicts_by_id = {v.trace_id: v for v in verdicts}

    linking_precision, false_merges, total_merges = _pairwise_linking_stats(
        traces, event_to_payment
    )
    fuzzy_recovered_count = sum(
        1 for t in traces if t.link_method in ("fuzzy", "mixed")
    )
    uncertain_count = sum(1 for v in verdicts if v.root_hop == "uncertain")
    resolved_verdicts_count = sum(1 for v in verdicts if v.root_hop in HOP_ORDER)
    resolved_denom = resolved_verdicts_count + uncertain_count
    resolved_rate = (
        round(resolved_verdicts_count / resolved_denom, 4)
        if resolved_denom > 0
        else 1.0
    )
    median_triage_time_ms = (
        round(statistics.median(v.triage_time_ms for v in verdicts), 4)
        if verdicts
        else 0.0
    )

    failed_labels: list[GroundTruthLabel] = [
        lbl for lbl in labels if lbl.true_root_hop in HOP_ORDER
    ]
    ht_failed_correct = sum(
        1
        for lbl in failed_labels
        if (v := verdicts_by_id.get(lbl.trace_id)) is not None
        and v.root_hop == lbl.true_root_hop
    )
    root_hop_accuracy = (
        round(ht_failed_correct / len(failed_labels), 4) if failed_labels else 1.0
    )
    ht_overall_correct = sum(
        1
        for lbl in labels
        if (v := verdicts_by_id.get(lbl.trace_id)) is not None
        and v.root_hop == lbl.true_root_hop
    )
    overall_accuracy = round(ht_overall_correct / len(labels), 4) if labels else 1.0

    # --- 2. Manual Log Search Baseline (Explicitly Labeled Model) ---
    events_by_payment: dict[str, list[NormalizedEvent]] = defaultdict(list)
    for event in events:
        pay_id = event_to_payment[event.event_id]
        events_by_payment[pay_id].append(event)

    manual_failed_correct = 0
    manual_overall_correct = 0
    manual_triage_times_sec: list[float] = []
    manual_missing_id_hits = 0

    for lbl in labels:
        pay_id = lbl.payment_id or ""
        pay_events = events_by_payment.get(pay_id, [])
        predicted_hop, est_sec, hit_missing = _manual_lookup_payment(pay_events)
        manual_triage_times_sec.append(est_sec)
        if hit_missing:
            manual_missing_id_hits += 1
        if predicted_hop == lbl.true_root_hop:
            manual_overall_correct += 1
            if lbl.true_root_hop in HOP_ORDER:
                manual_failed_correct += 1

    manual_baseline_accuracy = (
        round(manual_failed_correct / len(failed_labels), 4) if failed_labels else 1.0
    )
    manual_overall_accuracy = (
        round(manual_overall_correct / len(labels), 4) if labels else 1.0
    )
    manual_link_coverage = _manual_linking_precision(events_by_payment)
    manual_estimated_triage_sec = (
        round(statistics.median(manual_triage_times_sec), 2)
        if manual_triage_times_sec
        else 0.0
    )

    ht_triage_sec = max(median_triage_time_ms / 1000.0, 1e-6)
    speedup_ratio = (
        round(manual_estimated_triage_sec / ht_triage_sec, 1)
        if manual_estimated_triage_sec > 0
        else 0.0
    )
    pipeline_sec = max(pipeline_ms_per_trace / 1000.0, 1e-6)
    end_to_end_speedup_ratio = (
        round(manual_estimated_triage_sec / pipeline_sec, 1)
        if manual_estimated_triage_sec > 0
        else 0.0
    )

    return {
        "scenario": scenario,
        "num_payments": num_payments,
        "missing_id_rate": missing_id_rate,
        "seed": seed,
        "guardrail_mode": guardrail_mode,
        "failed_payments_evaluated": len(failed_labels),
        "hoptrace": {
            "measurement_type": "verified_runtime",
            "root_hop_accuracy": root_hop_accuracy,
            "overall_accuracy": overall_accuracy,
            "linking_precision": linking_precision,
            "match_rate": linking_precision,
            "false_merges": false_merges,
            "total_merges": total_merges,
            "fuzzy_recovered_count": fuzzy_recovered_count,
            "uncertain_count": uncertain_count,
            "deferred_count": uncertain_count,
            "resolved_rate": resolved_rate,
            "median_triage_time_ms": median_triage_time_ms,
            "pipeline_ms_per_trace": pipeline_ms_per_trace,
        },
        "manual_baseline": {
            "measurement_type": "modeled_estimate",
            "label": "Manual Log Search Baseline (Modeled Estimate)",
            "manual_baseline_accuracy": manual_baseline_accuracy,
            "manual_overall_accuracy": manual_overall_accuracy,
            "manual_link_recall": manual_link_coverage,
            "missing_id_breaks": manual_missing_id_hits,
            "manual_estimated_triage_sec": manual_estimated_triage_sec,
        },
        # Top-level convenience mirrors
        "root_hop_accuracy": root_hop_accuracy,
        "linking_precision": linking_precision,
        "match_rate": linking_precision,
        "false_merges": false_merges,
        "total_merges": total_merges,
        "uncertain_count": uncertain_count,
        "deferred_count": uncertain_count,
        "resolved_rate": resolved_rate,
        "gate_02_passed": linking_precision >= 0.95,
        "median_triage_time_ms": median_triage_time_ms,
        "pipeline_ms_per_trace": pipeline_ms_per_trace,
        "manual_baseline_accuracy": manual_baseline_accuracy,
        "manual_estimated_triage_sec": manual_estimated_triage_sec,
        "speedup_ratio": speedup_ratio,
        "end_to_end_speedup_ratio": end_to_end_speedup_ratio,
        "assumptions": [
            (
                "Automated accuracy, match rate, unsure count, and runtime speed "
                "are measured live on the generated batch."
            ),
            (
                "Pipeline time includes cleaning, matching, timeline ordering, and "
                "cause detection per payment (in-memory, excluding network/database I/O)."
            ),
            (
                "Manual lookup is a modeled estimate: exact-ID search across each "
                f"service ({MANUAL_BASE_QUERY_SEC:.0f}s per step) + "
                f"{MANUAL_MISSING_ID_PENALTY_SEC:.0f}s when a shared ID is missing + "
                f"{MANUAL_CASCADING_CHECK_PENALTY_SEC:.0f}s for knock-on error checks."
            ),
            (
                "Manual baseline models common human triage mistakes, such as blaming "
                "the gateway when a downstream bank log is dropped or retried."
            ),
        ],
    }
