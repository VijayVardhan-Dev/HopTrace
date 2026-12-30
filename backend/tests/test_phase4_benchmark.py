"""Phase 4 tests: HopTrace vs. Manual Log Search benchmark and enriched API."""

from __future__ import annotations

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

import api.main as api_main
import hoptrace.db as db_module
from hoptrace.evaluation.benchmark import run_benchmark


def test_run_benchmark_outperforms_manual_baseline_with_assumptions() -> None:
    report = run_benchmark(
        num_payments=120,
        missing_id_rate=0.20,
        seed=42,
        scenario="mixed",
    )

    required_keys = {
        "scenario",
        "num_payments",
        "missing_id_rate",
        "seed",
        "hoptrace",
        "manual_baseline",
        "root_hop_accuracy",
        "linking_precision",
        "uncertain_count",
        "resolved_rate",
        "median_triage_time_ms",
        "manual_baseline_accuracy",
        "manual_estimated_triage_sec",
        "speedup_ratio",
        "assumptions",
    }
    assert required_keys.issubset(report.keys())
    assert report["hoptrace"]["measurement_type"] == "verified_runtime"
    assert report["manual_baseline"]["measurement_type"] == "modeled_estimate"

    # HopTrace beats manual baseline on both accuracy and triage speed (< 30s)
    assert report["root_hop_accuracy"] > report["manual_baseline_accuracy"]
    assert report["linking_precision"] >= 0.95
    assert 0.0 < report["resolved_rate"] <= 1.0
    assert (report["median_triage_time_ms"] / 1000.0) < 30.0
    assert report["manual_estimated_triage_sec"] > 10.0
    assert report["speedup_ratio"] > 100.0

    # Transparently documented assumptions
    assert isinstance(report["assumptions"], list)
    assert len(report["assumptions"]) >= 3
    assert any("modeled estimate" in note.lower() for note in report["assumptions"])


def test_relaxed_guardrail_exposes_gate_02_tradeoff() -> None:
    common = {
        "num_payments": 120,
        "missing_id_rate": 0.20,
        "seed": 42,
        "scenario": "real_world",
    }
    strict = run_benchmark(
        **common,
        guardrail_mode="strict",
        fuzzy_margin=0.03,
        min_confidence=0.92,
        auto_merge_enabled=False,
    )
    relaxed = run_benchmark(
        **common,
        guardrail_mode="relaxed",
        fuzzy_margin=0.18,
        min_confidence=0.72,
        auto_merge_enabled=True,
    )

    assert relaxed["resolved_rate"] > strict["resolved_rate"]
    assert relaxed["match_rate"] < 0.95
    assert relaxed["false_merges"] > 0
    assert relaxed["gate_02_passed"] is False


def test_benchmark_and_enriched_traces_endpoints(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    temp_db = tmp_path / "phase4_api.db"
    monkeypatch.setattr(db_module, "DEFAULT_DB_PATH", temp_db)

    with TestClient(api_main.app) as client:
        bench_res = client.get(
            "/api/benchmark",
            params={
                "scenario": "missing_id_cascade",
                "num_payments": 80,
                "missing_id_rate": 0.35,
                "seed": 42,
            },
        )
        assert bench_res.status_code == 200
        bench = bench_res.json()
        assert bench["scenario"] == "missing_id_cascade"
        assert bench["root_hop_accuracy"] > bench["manual_baseline_accuracy"]
        assert len(bench["assumptions"]) >= 3

        # Run simulate + analyze and verify enriched GET /api/traces
        assert (
            client.post(
                "/api/simulate",
                json={
                    "mode": "realistic",
                    "scenario": "mixed",
                    "num_payments": 60,
                    "missing_id_rate": 0.20,
                    "seed": 42,
                    "reset": True,
                },
            ).status_code
            == 200
        )
        assert client.post("/api/analyze").status_code == 200

        traces_res = client.get("/api/traces")
        assert traces_res.status_code == 200
        payload = traces_res.json()

        assert "kpis" in payload
        assert "hop_breakdown" in payload
        assert "timeline_buckets" in payload
        assert payload["total"] == 60
        assert "fuzzy_recovered_count" in payload["kpis"]
        assert "resolved_rate" in payload["kpis"]
        assert 0.0 < payload["kpis"]["resolved_rate"] <= 1.0
        assert len(payload["hop_breakdown"]) == 5
        assert len(payload["timeline_buckets"]) >= 1

        sample = payload["traces"][0]
        for field in (
            "trace_id",
            "timestamp_utc",
            "merchant_id",
            "amount",
            "currency",
            "link_method",
            "link_confidence",
            "root_hop",
            "verdict_confidence",
            "triage_time_ms",
            "event_count",
            "has_clock_skew",
        ):
            assert field in sample

        detail_res = client.get(f"/api/traces/{sample['trace_id']}")
        assert detail_res.status_code == 200
        detail = detail_res.json()
        assert "events" in detail
        assert "link_method" in detail
        assert "link_confidence" in detail
        assert "verdict" in detail
        assert "has_clock_skew" in detail
