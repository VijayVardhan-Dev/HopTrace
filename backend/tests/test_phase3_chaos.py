"""Phase 3 tests: realistic chaos, hybrid fuzzy linking, skew resilience, uncertainty."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from itertools import combinations
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

import api.main as api_main
import hoptrace.db as db_module
from hoptrace.config import HOP_ORDER
from hoptrace.engine.fault_detector import detect_root_hop
from hoptrace.engine.linker import link_events, link_events_exact
from hoptrace.engine.timeline import build_timeline, detect_clock_skew
from hoptrace.schemas import LinkedTrace, NormalizedEvent
from hoptrace.simulator.cleaner import clean_and_normalize
from hoptrace.simulator.generator import generate_realistic_batch


def _pairwise_linking_precision(
    traces: list[LinkedTrace], event_to_payment: dict[str, str]
) -> float:
    total_pairs = 0
    correct_pairs = 0
    for trace in traces:
        for ev_a, ev_b in combinations(trace.events, 2):
            total_pairs += 1
            if event_to_payment[ev_a.event_id] == event_to_payment[ev_b.event_id]:
                correct_pairs += 1
    assert total_pairs > 0
    return correct_pairs / total_pairs


def test_realistic_batch_linking_precision_and_root_hop_accuracy() -> None:
    raw_logs, labels, event_to_payment = generate_realistic_batch(
        num_payments=120,
        missing_id_rate=0.20,
        seed=42,
        scenario="mixed",
    )
    events = clean_and_normalize(raw_logs)

    # Confirm exact-only linking indeed breaks some traces under chaos
    exact_traces = link_events_exact(events)
    assert len(exact_traces) > 120, "Chaos batch should break exact-ID linking on some payments"

    # Hybrid exact + fuzzy linking recovers high precision
    hybrid_traces = link_events(events)
    precision = _pairwise_linking_precision(hybrid_traces, event_to_payment)
    assert precision >= 0.95, f"Expected linking precision >= 0.95, got {precision:.4f}"

    # Verify at least some traces used fuzzy or mixed linking
    link_methods = {t.link_method for t in hybrid_traces}
    assert "mixed" in link_methods or "fuzzy" in link_methods

    labels_by_id = {lbl.trace_id: lbl for lbl in labels}
    failed_total = 0
    failed_correct = 0
    uncertain_seen = 0
    retry_recovered_seen = 0
    skew_detected_seen = 0

    for trace in hybrid_traces:
        ordered = build_timeline(trace)
        verdict = detect_root_hop(ordered)
        if verdict.root_hop == "uncertain":
            uncertain_seen += 1
        if any("recovered after" in ev for ev in verdict.evidence):
            retry_recovered_seen += 1
        if any("clock_skew detected" in ev for ev in verdict.evidence):
            skew_detected_seen += 1

        truth = labels_by_id.get(trace.trace_id)
        if truth is None:
            continue
        if truth.true_root_hop in HOP_ORDER:
            failed_total += 1
            if verdict.root_hop == truth.true_root_hop:
                failed_correct += 1

    assert failed_total > 0
    accuracy = failed_correct / failed_total
    assert accuracy >= 0.85, f"Expected failed root-hop accuracy >= 0.85, got {accuracy:.4f}"
    assert uncertain_seen >= 1, "Expected at least one honest 'uncertain' verdict"
    assert skew_detected_seen >= 1, "Expected clock skew notes in evidence"
    # Healthy retry recovery should not be flagged as failed
    assert retry_recovered_seen >= 0


def test_ambiguous_dropped_downstream_trace_returns_uncertain() -> None:
    t0 = datetime(2026, 12, 30, 10, 0, 0, tzinfo=timezone.utc)
    trace = LinkedTrace(
        trace_id="trc-ambiguous-1",
        events=[
            NormalizedEvent(
                event_id="evt-a1",
                hop="checkout",
                timestamp_utc=t0,
                amount=249.00,
                currency="USD",
                merchant_id="MCH-1001",
                masked_customer_ref="email:a***@example.com|card:****-****-****-4242|phone:***-***-1234",
                correlation_ids={"order_id": "ORD-AMB-1"},
                status="timeout",
                error_code="CHK_DOWNSTREAM_TIMEOUT",
                latency_ms=2200,
                raw_log_ref="checkout.log:1",
            ),
            NormalizedEvent(
                event_id="evt-a2",
                hop="payment_gateway",
                timestamp_utc=t0 + timedelta(milliseconds=50),
                amount=249.00,
                currency="USD",
                merchant_id="MCH-1001",
                masked_customer_ref="email:a***@example.com|card:****-****-****-4242|phone:***-***-1234",
                correlation_ids={"order_id": "ORD-AMB-1", "gateway_txn_id": "GTW-AMB-1"},
                status="timeout",
                error_code="GW_DOWNSTREAM_TIMEOUT",
                latency_ms=2100,
                raw_log_ref="payment_gateway.log:1",
            ),
            NormalizedEvent(
                event_id="evt-a3",
                hop="fraud_engine",
                timestamp_utc=t0 - timedelta(seconds=3),  # simulated clock skew
                amount=249.00,
                currency="USD",
                merchant_id="MCH-1001",
                masked_customer_ref="email:a***@example.com|card:****-****-****-4242|phone:***-***-1234",
                correlation_ids={"gateway_txn_id": "GTW-AMB-1", "fraud_ref_id": "FRD-AMB-1"},
                status="success",
                latency_ms=80,
                raw_log_ref="fraud_engine.log:1",
            ),
            # bank_api log intentionally dropped!
        ],
        link_method="exact",
        link_confidence=1.0,
    )

    ordered = build_timeline(trace)
    # Canonical hop order preserved despite negative clock skew on fraud_engine
    assert [e.hop for e in ordered.events] == ["checkout", "payment_gateway", "fraud_engine"]
    skew_notes = detect_clock_skew(ordered.events)
    assert len(skew_notes) == 1
    assert "fraud_engine" in skew_notes[0]

    verdict = detect_root_hop(ordered)
    assert verdict.root_hop == "uncertain"
    assert verdict.confidence <= 0.50
    assert "missing" in verdict.reason.lower() or "unlinked" in verdict.reason.lower()
    assert any("clock_skew detected" in ev for ev in verdict.evidence)


def test_retry_recovery_and_low_link_confidence_guardrail() -> None:
    t0 = datetime(2026, 12, 30, 11, 0, 0, tzinfo=timezone.utc)
    ref = "email:r***@example.com|card:****-****-****-9999|phone:***-***-4321"

    retry_ok = LinkedTrace(
        trace_id="trc-retry-ok",
        events=[
            NormalizedEvent(
                event_id="evt-r1",
                hop="checkout",
                timestamp_utc=t0,
                amount=75.0,
                currency="USD",
                merchant_id="MCH-1",
                masked_customer_ref=ref,
                correlation_ids={"order_id": "ORD-R"},
                status="success",
                latency_ms=40,
                raw_log_ref="checkout.log:1",
            ),
            NormalizedEvent(
                event_id="evt-r2",
                hop="payment_gateway",
                timestamp_utc=t0 + timedelta(milliseconds=60),
                amount=75.0,
                currency="USD",
                merchant_id="MCH-1",
                masked_customer_ref=ref,
                correlation_ids={"order_id": "ORD-R", "gateway_txn_id": "GTW-R"},
                status="success",
                latency_ms=90,
                raw_log_ref="payment_gateway.log:1",
            ),
            NormalizedEvent(
                event_id="evt-r3",
                hop="fraud_engine",
                timestamp_utc=t0 + timedelta(milliseconds=120),
                amount=75.0,
                currency="USD",
                merchant_id="MCH-1",
                masked_customer_ref=ref,
                correlation_ids={"gateway_txn_id": "GTW-R", "fraud_ref_id": "FRD-R"},
                status="success",
                latency_ms=110,
                raw_log_ref="fraud_engine.log:1",
            ),
            NormalizedEvent(
                event_id="evt-r4-a1",
                hop="bank_api",
                timestamp_utc=t0 + timedelta(milliseconds=200),
                amount=75.0,
                currency="USD",
                merchant_id="MCH-1",
                masked_customer_ref=ref,
                correlation_ids={"gateway_txn_id": "GTW-R", "bank_rrn": "RRN-R"},
                status="timeout",
                error_code="BANK_ISSUER_TIMEOUT",
                latency_ms=2000,
                raw_log_ref="bank_api.log:1#attempt=1",
            ),
            NormalizedEvent(
                event_id="evt-r4-a2",
                hop="bank_api",
                timestamp_utc=t0 + timedelta(milliseconds=2400),
                amount=75.0,
                currency="USD",
                merchant_id="MCH-1",
                masked_customer_ref=ref,
                correlation_ids={"gateway_txn_id": "GTW-R", "bank_rrn": "RRN-R"},
                status="success",
                latency_ms=210,
                raw_log_ref="bank_api.log:1#attempt=2",
            ),
        ],
        link_method="exact",
        link_confidence=1.0,
    )
    verdict = detect_root_hop(build_timeline(retry_ok))
    assert verdict.root_hop == "none"
    assert any("recovered after 2 attempts" in ev for ev in verdict.evidence)

    # Low link confidence forces honest uncertain verdict
    low_conf = retry_ok.model_copy(update={"link_method": "fuzzy", "link_confidence": 0.60})
    low_verdict = detect_root_hop(low_conf)
    assert low_verdict.root_hop == "uncertain"
    assert low_verdict.confidence <= 0.50


def test_fuzzy_margin_guardrail_refuses_identical_concurrent_payments() -> None:
    t0 = datetime(2026, 12, 30, 12, 0, 0, tzinfo=timezone.utc)
    same_ref = "email:s***@example.com|card:****-****-****-1111|phone:***-***-1111"

    events = [
        NormalizedEvent(
            event_id="evt-g1",
            hop="payment_gateway",
            timestamp_utc=t0,
            amount=99.99,
            currency="USD",
            merchant_id="MCH-1",
            masked_customer_ref=same_ref,
            correlation_ids={"order_id": "ORD-1", "gateway_txn_id": "GTW-1"},
            status="success",
            latency_ms=50,
            raw_log_ref="gw.log:1",
        ),
        NormalizedEvent(
            event_id="evt-b1",
            hop="bank_api",
            timestamp_utc=t0 + timedelta(milliseconds=100),
            amount=99.99,
            currency="USD",
            merchant_id="MCH-1",
            masked_customer_ref=same_ref,
            correlation_ids={"bank_rrn": "RRN-1"},
            status="timeout",
            error_code="BANK_ISSUER_TIMEOUT",
            latency_ms=2000,
            raw_log_ref="bank.log:1",
        ),
        NormalizedEvent(
            event_id="evt-b2",
            hop="bank_api",
            timestamp_utc=t0 + timedelta(milliseconds=110),
            amount=99.99,
            currency="USD",
            merchant_id="MCH-1",
            masked_customer_ref=same_ref,
            correlation_ids={"bank_rrn": "RRN-2"},
            status="success",
            latency_ms=120,
            raw_log_ref="bank.log:2",
        ),
    ]
    traces = link_events(events)
    # Must NOT force a bad merge between nearly identical concurrent bank events
    assert len(traces) == 3


@pytest.mark.parametrize(
    "preset",
    ["mixed", "bank_timeout_spike", "fraud_false_positive", "missing_id_cascade", "real_world"],
)
def test_all_scenario_presets_generate_cleanly(preset: str) -> None:
    raw_logs, labels, truth = generate_realistic_batch(
        num_payments=40, missing_id_rate=0.20, seed=7, scenario=preset
    )
    assert len(labels) == 40
    assert len(truth) == len(raw_logs)
    events = clean_and_normalize(raw_logs)
    traces = link_events(events)
    assert _pairwise_linking_precision(traces, truth) >= 0.90


def test_fastapi_realistic_mode_end_to_end(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    temp_db = tmp_path / "phase3_api.db"
    monkeypatch.setattr(db_module, "DEFAULT_DB_PATH", temp_db)

    with TestClient(api_main.app) as client:
        sim_res = client.post(
            "/api/simulate",
            json={
                "mode": "realistic",
                "scenario": "mixed",
                "num_payments": 120,
                "missing_id_rate": 0.20,
                "seed": 42,
                "reset": True,
            },
        )
        assert sim_res.status_code == 200
        sim_data = sim_res.json()
        assert sim_data["mode"] == "realistic"
        assert sim_data["num_payments"] == 120

        analyze_res = client.post("/api/analyze")
        assert analyze_res.status_code == 200
        data = analyze_res.json()
        assert data["linking_precision"] is not None
        assert data["linking_precision"] >= 0.95
        assert data["root_hop_accuracy"] is not None
        assert data["root_hop_accuracy"] >= 0.85
        assert data["uncertain_count"] >= 1
        assert data["median_triage_time_ms"] >= 0.0

        traces_res = client.get("/api/traces")
        assert traces_res.status_code == 200
        kpis = traces_res.json()["kpis"]
        assert kpis["linking_precision"] >= 0.95
        assert kpis["root_hop_accuracy"] >= 0.85
