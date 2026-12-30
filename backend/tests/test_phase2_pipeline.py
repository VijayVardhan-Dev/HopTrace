"""Comprehensive Phase 2 end-to-end tests for HopTrace happy-path pipeline."""

from __future__ import annotations

import json
import re
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

import hoptrace.db as db_module
import api.main as api_main
from hoptrace.config import HOP_ORDER
from hoptrace.engine.fault_detector import detect_root_hop
from hoptrace.engine.linker import link_events_exact
from hoptrace.engine.timeline import build_timeline
from hoptrace.schemas import LinkedTrace, NormalizedEvent
from hoptrace.simulator.cleaner import (
    clean_and_normalize,
    mask_card_number,
    mask_email,
    mask_phone,
)
from hoptrace.simulator.generator import generate_clean_batch

_EMAIL_LEAK_RE = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
_RAW_CARD_LEAK_RE = re.compile(r"(?<!\d)(?:\d[ -]?){13,18}\d(?!\d)")
_RAW_PHONE_LEAK_RE = re.compile(r"\+1-\d{3}-\d{3}-\d{4}")


def test_generator_is_deterministic_and_balanced() -> None:
    logs_a, labels_a = generate_clean_batch(num_payments=50, seed=42)
    logs_b, labels_b = generate_clean_batch(num_payments=50, seed=42)

    assert logs_a == logs_b
    assert labels_a == labels_b
    assert len(labels_a) == 50

    counts = Counter(label.true_root_hop for label in labels_a)
    assert counts["none"] == 20  # 40%
    assert counts["checkout"] >= 7
    assert counts["payment_gateway"] >= 7
    assert counts["fraud_engine"] >= 7
    assert counts["bank_api"] >= 7
    assert sum(counts.values()) == 50


def test_pii_masker_strips_raw_emails_cards_and_phones() -> None:
    assert mask_card_number("4111-1111-1111-4242") == "****-****-****-4242"
    assert mask_email("john.doe@example.com") == "j***@example.com"
    assert mask_phone("+1-415-555-8910") == "***-***-8910"

    raw_logs, _ = generate_clean_batch(num_payments=50, seed=42)
    raw_emails = {log["customer_email"] for log in raw_logs}
    raw_cards = {log["card_number"] for log in raw_logs}
    raw_phones = {log["phone"] for log in raw_logs}

    events = clean_and_normalize(raw_logs)
    assert len(events) == len(raw_logs)

    for event in events:
        serialized = json.dumps(event.model_dump(mode="json"))

        # No original raw PII literal may appear anywhere in any normalized field
        for email in raw_emails:
            assert email not in serialized
        for card in raw_cards:
            assert card not in serialized
        for phone in raw_phones:
            assert phone not in serialized

        # Regex sanity checks across error_message and masked_customer_ref
        msg = event.error_message or ""
        assert _RAW_CARD_LEAK_RE.search(msg) is None
        assert _RAW_PHONE_LEAK_RE.search(msg) is None
        for match in _EMAIL_LEAK_RE.findall(msg):
            assert "***@" in match
        for match in _EMAIL_LEAK_RE.findall(event.masked_customer_ref):
            assert "***@" in match
        assert "****-****-****-" in event.masked_customer_ref
        assert "***-***-" in event.masked_customer_ref
        assert event.timestamp_utc.tzinfo == timezone.utc


def test_timeline_tie_breaker_uses_canonical_hop_order() -> None:
    same_ts = datetime(2026, 12, 30, 12, 0, 0, tzinfo=timezone.utc)
    scrambled = [
        NormalizedEvent(
            event_id=f"evt-{hop}",
            hop=hop,  # type: ignore[arg-type]
            timestamp_utc=same_ts,
            amount=50.0,
            currency="USD",
            merchant_id="MCH-1",
            masked_customer_ref="cust_***1",
            correlation_ids={"order_id": "ORD-1"},
            status="success",
            latency_ms=10,
            raw_log_ref=f"{hop}.log:1",
        )
        for hop in reversed(HOP_ORDER)
    ]
    trace = LinkedTrace(
        trace_id="trc-ord-1",
        events=scrambled,
        link_method="exact",
        link_confidence=1.0,
    )
    ordered = build_timeline(trace)
    assert tuple(e.hop for e in ordered.events) == HOP_ORDER


def test_end_to_end_clean_batch_100_percent_precision_and_accuracy() -> None:
    raw_logs, labels = generate_clean_batch(num_payments=50, seed=42)
    events = clean_and_normalize(raw_logs)

    # Exact linking precision: 50 components, exact 1:1 hop sets with zero cross-linking
    traces = link_events_exact(events)
    assert len(traces) == 50
    assert all(t.link_method == "exact" for t in traces)
    assert all(t.link_confidence == 1.0 for t in traces)

    # Every event belongs to exactly one trace and matches its payment prefix
    seen_event_ids: set[str] = set()
    for trace in traces:
        prefixes = {"-".join(e.event_id.split("-")[:2]) for e in trace.events}
        assert len(prefixes) == 1, f"Cross-payment link detected in {trace.trace_id}"
        for event in trace.events:
            assert event.event_id not in seen_event_ids
            seen_event_ids.add(event.event_id)
    assert len(seen_event_ids) == len(events)

    labels_by_id = {lbl.trace_id: lbl for lbl in labels}
    assert set(t.trace_id for t in traces) == set(labels_by_id.keys())

    # Timeline ordering + fault detection achieves 100% accuracy vs ground truth
    bank_cascade_checked = False
    fraud_cascade_checked = False

    for trace in traces:
        ordered = build_timeline(trace)
        timestamps = [e.timestamp_utc for e in ordered.events]
        assert timestamps == sorted(timestamps)

        verdict = detect_root_hop(ordered)
        truth = labels_by_id[trace.trace_id]

        assert verdict.root_hop == truth.true_root_hop, (
            f"Mismatch for {trace.trace_id} ({truth.scenario_name}): "
            f"got {verdict.root_hop}, expected {truth.true_root_hop} | {verdict.reason}"
        )
        assert verdict.triage_time_ms >= 0.0
        assert verdict.reason
        assert 1 <= len(verdict.evidence) <= 4

        if truth.true_root_hop == "bank_api":
            bank_cascade_checked = True
            assert len(ordered.events) == 4
            assert verdict.confidence >= 0.90
            assert "bank_api" in verdict.reason
        elif truth.true_root_hop == "fraud_engine":
            fraud_cascade_checked = True
            assert len(ordered.events) == 3
            assert verdict.confidence >= 0.90
            assert "fraud_engine" in verdict.reason

    assert bank_cascade_checked
    assert fraud_cascade_checked


def test_fault_detector_returns_uncertain_for_incomplete_or_contradictory_trace() -> None:
    now = datetime(2026, 12, 30, 12, 0, 0, tzinfo=timezone.utc)
    incomplete = LinkedTrace(
        trace_id="trc-inc",
        events=[
            NormalizedEvent(
                event_id="evt-1",
                hop="checkout",
                timestamp_utc=now,
                amount=20.0,
                currency="USD",
                merchant_id="MCH-1",
                masked_customer_ref="cust_***",
                correlation_ids={"order_id": "ORD-INC"},
                status="success",
                latency_ms=30,
                raw_log_ref="checkout.log:1",
            )
        ],
        link_method="exact",
        link_confidence=1.0,
    )
    verdict_inc = detect_root_hop(incomplete)
    assert verdict_inc.root_hop == "uncertain"
    assert verdict_inc.confidence <= 0.50

    contradictory = LinkedTrace(
        trace_id="trc-contra",
        events=[
            NormalizedEvent(
                event_id="evt-c1",
                hop="payment_gateway",
                timestamp_utc=now,
                amount=20.0,
                currency="USD",
                merchant_id="MCH-1",
                masked_customer_ref="cust_***",
                correlation_ids={"order_id": "ORD-C", "gateway_txn_id": "GTW-C"},
                status="failed",
                error_code="GW_ROUTE_UNAVAILABLE",
                latency_ms=40,
                raw_log_ref="gw.log:1",
            ),
            NormalizedEvent(
                event_id="evt-c2",
                hop="bank_api",
                timestamp_utc=now,
                amount=20.0,
                currency="USD",
                merchant_id="MCH-1",
                masked_customer_ref="cust_***",
                correlation_ids={"gateway_txn_id": "GTW-C", "bank_rrn": "RRN-C"},
                status="success",
                latency_ms=120,
                raw_log_ref="bank.log:1",
            ),
        ],
        link_method="exact",
        link_confidence=1.0,
    )
    verdict_contra = detect_root_hop(contradictory)
    assert verdict_contra.root_hop == "uncertain"
    assert verdict_contra.confidence <= 0.50


def test_fastapi_end_to_end_pipeline(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    temp_db = tmp_path / "phase2_api.db"
    monkeypatch.setattr(db_module, "DEFAULT_DB_PATH", temp_db)

    with TestClient(api_main.app) as client:
        # Calling analyze before simulate returns 400
        empty_res = client.post("/api/analyze")
        assert empty_res.status_code == 400

        # Simulate 50 clean payments
        sim_res = client.post(
            "/api/simulate",
            json={"mode": "clean", "num_payments": 50, "seed": 42, "reset": True},
        )
        assert sim_res.status_code == 200
        sim_data = sim_res.json()
        assert sim_data["status"] == "ok"
        assert sim_data["num_payments"] == 50
        assert sim_data["events_persisted"] == sim_data["raw_logs_count"]
        assert sim_data["ground_truth_count"] == 50

        # Analyze events
        analyze_res = client.post("/api/analyze")
        assert analyze_res.status_code == 200
        analyze_data = analyze_res.json()
        assert analyze_data["total_traces"] == 50
        assert analyze_data["failed_traces"] == 30
        assert analyze_data["healthy_traces"] == 20
        assert analyze_data["uncertain_traces"] == 0
        assert analyze_data["accuracy_vs_ground_truth"] == 1.0
        assert analyze_data["median_triage_time_ms"] >= 0.0

        # List traces + KPIs
        list_res = client.get("/api/traces")
        assert list_res.status_code == 200
        list_data = list_res.json()
        assert list_data["total"] == 50
        assert len(list_data["traces"]) == 50
        assert list_data["kpis"]["accuracy_vs_ground_truth"] == 1.0
        assert list_data["kpis"]["failed_traces"] == 30

        # Fetch a bank_api failure trace detail
        bank_item = next(
            item
            for item in list_data["traces"]
            if item["verdict"]["root_hop"] == "bank_api"
        )
        detail_res = client.get(f"/api/traces/{bank_item['trace_id']}")
        assert detail_res.status_code == 200
        detail_data = detail_res.json()
        assert detail_data["trace"]["trace_id"] == bank_item["trace_id"]
        assert [e["hop"] for e in detail_data["trace"]["events"]] == list(HOP_ORDER)
        assert detail_data["verdict"]["root_hop"] == "bank_api"
        assert detail_data["ground_truth"]["true_root_hop"] == "bank_api"

        # Missing trace returns 404
        assert client.get("/api/traces/trc-nonexistent").status_code == 404
