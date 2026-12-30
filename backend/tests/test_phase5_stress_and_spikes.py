"""Phase 5 tests: spike detection, multi-seed stress checks, collision guardrail."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

import api.main as api_main
import hoptrace.db as db_module
from hoptrace.engine.fault_detector import detect_root_hop
from hoptrace.engine.linker import link_events
from hoptrace.engine.spike_detector import detect_failure_spikes
from hoptrace.engine.timeline import build_timeline
from hoptrace.evaluation.benchmark import run_benchmark
from hoptrace.schemas import NormalizedEvent
from hoptrace.simulator.cleaner import clean_and_normalize
from hoptrace.simulator.generator import generate_realistic_batch


@pytest.mark.parametrize("seed", [101, 202, 303, 404, 505])
def test_multi_seed_meets_all_core_targets(seed: int) -> None:
    report = run_benchmark(
        num_payments=120,
        missing_id_rate=0.20,
        seed=seed,
        scenario="mixed",
    )
    assert report["linking_precision"] >= 0.95, (
        f"seed={seed} precision={report['linking_precision']}"
    )
    assert report["root_hop_accuracy"] >= 0.85, (
        f"seed={seed} accuracy={report['root_hop_accuracy']}"
    )
    assert report["median_triage_time_ms"] < 30_000.0


def test_concurrent_collision_guardrail_refuses_false_merge() -> None:
    """Two nearly identical concurrent payments missing gateway_txn_id must NOT merge."""
    t0 = datetime(2026, 12, 30, 14, 0, 0, tzinfo=timezone.utc)
    ref_a = "email:a***@example.com|card:****-****-****-4242|phone:***-***-1234"
    ref_b = "email:a***@example.com|card:****-****-****-4242|phone:***-***-1235"

    events = [
        # Payment A: checkout + gateway (missing link to bank_a)
        NormalizedEvent(
            event_id="evt-a-chk",
            hop="checkout",
            timestamp_utc=t0,
            amount=149.99,
            currency="USD",
            merchant_id="MCH-900",
            masked_customer_ref=ref_a,
            correlation_ids={"order_id": "ORD-COL-A"},
            status="success",
            latency_ms=30,
            raw_log_ref="checkout.log:1",
        ),
        NormalizedEvent(
            event_id="evt-a-gw",
            hop="payment_gateway",
            timestamp_utc=t0 + timedelta(milliseconds=80),
            amount=149.99,
            currency="USD",
            merchant_id="MCH-900",
            masked_customer_ref=ref_a,
            correlation_ids={"order_id": "ORD-COL-A", "gateway_txn_id": "GTW-COL-A"},
            status="timeout",
            error_code="GW_DOWNSTREAM_TIMEOUT",
            latency_ms=2000,
            raw_log_ref="gw.log:1",
        ),
        # Payment B: checkout + gateway within 0.6s, identical merchant/amount/currency
        NormalizedEvent(
            event_id="evt-b-chk",
            hop="checkout",
            timestamp_utc=t0 + timedelta(milliseconds=550),
            amount=149.99,
            currency="USD",
            merchant_id="MCH-900",
            masked_customer_ref=ref_b,
            correlation_ids={"order_id": "ORD-COL-B"},
            status="success",
            latency_ms=35,
            raw_log_ref="checkout.log:2",
        ),
        NormalizedEvent(
            event_id="evt-b-gw",
            hop="payment_gateway",
            timestamp_utc=t0 + timedelta(milliseconds=620),
            amount=149.99,
            currency="USD",
            merchant_id="MCH-900",
            masked_customer_ref=ref_b,
            correlation_ids={"order_id": "ORD-COL-B", "gateway_txn_id": "GTW-COL-B"},
            status="success",
            latency_ms=90,
            raw_log_ref="gw.log:2",
        ),
        # Orphan bank_api events missing gateway_txn_id — ambiguous which gateway owns them
        NormalizedEvent(
            event_id="evt-a-bank",
            hop="bank_api",
            timestamp_utc=t0 + timedelta(milliseconds=400),
            amount=149.99,
            currency="USD",
            merchant_id="MCH-900",
            masked_customer_ref=ref_a,
            correlation_ids={"bank_rrn": "RRN-COL-A"},
            status="timeout",
            error_code="BANK_ISSUER_TIMEOUT",
            latency_ms=2100,
            raw_log_ref="bank.log:1",
        ),
        NormalizedEvent(
            event_id="evt-b-bank",
            hop="bank_api",
            timestamp_utc=t0 + timedelta(milliseconds=700),
            amount=149.99,
            currency="USD",
            merchant_id="MCH-900",
            masked_customer_ref=ref_b,
            correlation_ids={"bank_rrn": "RRN-COL-B"},
            status="success",
            latency_ms=130,
            raw_log_ref="bank.log:2",
        ),
    ]

    traces = link_events(events)
    # Margin guardrail must refuse ambiguous cross-payment fuzzy merges
    for trace in traces:
        gw_ids = {
            e.correlation_ids["gateway_txn_id"]
            for e in trace.events
            if e.correlation_ids.get("gateway_txn_id")
        }
        bank_ids = {
            e.correlation_ids["bank_rrn"]
            for e in trace.events
            if e.correlation_ids.get("bank_rrn")
        }
        if "GTW-COL-A" in gw_ids:
            assert "RRN-COL-B" not in bank_ids
        if "GTW-COL-B" in gw_ids:
            assert "RRN-COL-A" not in bank_ids
    # Expect all 4 exact/orphan components to remain separate rather than risk false merge
    assert len(traces) == 4


def test_bank_timeout_spike_detection_under_120s() -> None:
    raw, _labels, _truth = generate_realistic_batch(
        num_payments=120,
        missing_id_rate=0.20,
        seed=42,
        scenario="bank_timeout_spike",
    )
    events = clean_and_normalize(raw)
    traces = [build_timeline(t) for t in link_events(events)]
    verdicts = [detect_root_hop(t) for t in traces]

    alerts = detect_failure_spikes(traces, verdicts)
    assert len(alerts) >= 1

    bank_alerts = [a for a in alerts if a.dominant_hop == "bank_api"]
    assert len(bank_alerts) >= 1
    for alert in bank_alerts:
        assert alert.detection_lag_sec < 120.0
        assert alert.failure_count >= 3
        assert len(alert.affected_trace_ids) == alert.failure_count
        assert alert.severity in ("warning", "critical")


def test_api_alerts_endpoint_and_traces_alerts_field(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    temp_db = tmp_path / "phase5_api.db"
    monkeypatch.setattr(db_module, "DEFAULT_DB_PATH", temp_db)

    with TestClient(api_main.app) as client:
        assert (
            client.post(
                "/api/simulate",
                json={
                    "mode": "realistic",
                    "scenario": "bank_timeout_spike",
                    "num_payments": 120,
                    "missing_id_rate": 0.20,
                    "seed": 42,
                    "reset": True,
                },
            ).status_code
            == 200
        )
        assert client.post("/api/analyze").status_code == 200

        alerts_res = client.get("/api/alerts")
        assert alerts_res.status_code == 200
        alerts_data = alerts_res.json()
        assert alerts_data["total"] >= 1
        assert any(
            a["dominant_hop"] == "bank_api" and a["detection_lag_sec"] < 120.0
            for a in alerts_data["alerts"]
        )

        traces_res = client.get("/api/traces")
        assert traces_res.status_code == 200
        traces_data = traces_res.json()
        assert "alerts" in traces_data
        assert len(traces_data["alerts"]) == alerts_data["total"]
