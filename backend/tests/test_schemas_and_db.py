"""Tests for HopTrace Pydantic v2 schemas and SQLite persistence."""

from __future__ import annotations

import ast
import sqlite3
from datetime import datetime, timezone
from pathlib import Path

import pandas as pd
import pytest
from pydantic import ValidationError

from hoptrace.config import CORRELATION_ID_KEYS, HOPTRACE_PKG_DIR
from hoptrace.db import (
    clear_all_tables,
    get_events,
    get_events_df,
    get_fault_verdict,
    get_fault_verdicts_df,
    get_ground_truth_label,
    get_ground_truth_labels_df,
    get_linked_trace,
    get_linked_traces,
    get_linked_traces_df,
    init_db,
    insert_events,
    insert_fault_verdict,
    insert_ground_truth_label,
    insert_linked_trace,
)
from hoptrace.schemas import (
    FaultVerdict,
    GroundTruthLabel,
    LinkedTrace,
    NormalizedEvent,
)


def _sample_events() -> list[NormalizedEvent]:
    return [
        NormalizedEvent(
            event_id="evt-001",
            hop="checkout",
            timestamp_utc=datetime(2026, 12, 29, 12, 0, 0, tzinfo=timezone.utc),
            amount=149.50,
            currency="usd",
            merchant_id="MCH-42",
            masked_customer_ref="cust_***98a",
            # Partial correlation IDs: omitted keys must default to None
            correlation_ids={"order_id": "ORD-1001"},
            status="success",
            latency_ms=48,
            raw_log_ref="checkout.log:10",
        ),
        NormalizedEvent(
            event_id="evt-002",
            hop="bank_api",
            timestamp_utc="2026-12-29T12:00:02.250000+00:00",
            amount=149.50,
            currency="USD",
            merchant_id="MCH-42",
            masked_customer_ref="cust_***98a",
            # Missing correlation IDs expressed explicitly as None / blank
            correlation_ids={
                "order_id": None,
                "gateway_txn_id": "GTW-8821",
                "fraud_ref_id": "  ",
                "bank_rrn": "RRN9910023",
            },
            status="timeout",
            error_code="BANK_TIMEOUT",
            error_message="Issuer gateway did not respond within 2000ms",
            latency_ms=2010,
            raw_log_ref="bank_api.log:44",
        ),
    ]


def test_init_db_creates_expected_tables(tmp_path: Path) -> None:
    db_file = tmp_path / "nested" / "hoptrace_test.db"
    resolved = init_db(db_file)
    assert resolved == db_file
    assert db_file.exists()

    with sqlite3.connect(db_file) as conn:
        tables = {
            row[0]
            for row in conn.execute(
                "SELECT name FROM sqlite_master WHERE type='table'"
            ).fetchall()
        }

    assert {
        "normalized_events",
        "linked_traces",
        "fault_verdicts",
        "ground_truth_labels",
    }.issubset(tables)


def test_events_round_trip_and_missing_correlation_ids(tmp_path: Path) -> None:
    db_file = tmp_path / "events.db"
    init_db(db_file)

    events = _sample_events()
    assert insert_events(events, db_path=db_file) == 2

    loaded = get_events(db_path=db_file)
    assert len(loaded) == 2

    first, second = loaded
    assert first.event_id == "evt-001"
    assert first.currency == "USD"
    assert set(first.correlation_ids.keys()) == set(CORRELATION_ID_KEYS)
    assert first.correlation_ids["order_id"] == "ORD-1001"
    assert first.correlation_ids["gateway_txn_id"] is None
    assert first.correlation_ids["fraud_ref_id"] is None
    assert first.correlation_ids["bank_rrn"] is None
    assert first.error_code is None
    assert first.error_message is None

    assert second.event_id == "evt-002"
    assert second.correlation_ids["order_id"] is None
    assert second.correlation_ids["gateway_txn_id"] == "GTW-8821"
    assert second.correlation_ids["fraud_ref_id"] is None
    assert second.correlation_ids["bank_rrn"] == "RRN9910023"
    assert second.error_code == "BANK_TIMEOUT"

    # Hop filter and pandas DataFrame export
    bank_only = get_events(db_path=db_file, hop="bank_api")
    assert [e.event_id for e in bank_only] == ["evt-002"]

    df = get_events_df(db_path=db_file)
    assert isinstance(df, pd.DataFrame)
    assert len(df) == 2
    assert pd.isna(df.loc[df["event_id"] == "evt-001", "bank_rrn"]).all()


def test_linked_trace_verdict_and_ground_truth_round_trip(tmp_path: Path) -> None:
    db_file = tmp_path / "traces.db"
    init_db(db_file)

    events = _sample_events()
    trace = LinkedTrace(
        trace_id="trc-1001",
        events=events,
        link_method="mixed",
        link_confidence=0.87,
    )
    verdict = FaultVerdict(
        trace_id="trc-1001",
        root_hop="bank_api",
        confidence=0.92,
        reason="bank_api timed out after upstream hops succeeded.",
        evidence=["evt-001 checkout=success", "evt-002 bank_api=timeout"],
        triage_time_ms=14.3,
    )
    label = GroundTruthLabel(
        trace_id="trc-1001",
        true_root_hop="bank_api",
        scenario_name="issuer_timeout",
    )

    insert_linked_trace(trace, db_path=db_file)
    insert_fault_verdict(verdict, db_path=db_file)
    insert_ground_truth_label(label, db_path=db_file)

    loaded_trace = get_linked_trace("trc-1001", db_path=db_file)
    assert loaded_trace == trace
    assert len(get_linked_traces(db_path=db_file)) == 1

    loaded_verdict = get_fault_verdict("trc-1001", db_path=db_file)
    assert loaded_verdict == verdict

    loaded_label = get_ground_truth_label("trc-1001", db_path=db_file)
    assert loaded_label == label

    # Missing lookups return None
    assert get_linked_trace("does-not-exist", db_path=db_file) is None
    assert get_fault_verdict("does-not-exist", db_path=db_file) is None
    assert get_ground_truth_label("does-not-exist", db_path=db_file) is None

    # DataFrame exports
    assert len(get_linked_traces_df(db_path=db_file)) == 1
    assert len(get_fault_verdicts_df(db_path=db_file)) == 1
    assert len(get_ground_truth_labels_df(db_path=db_file)) == 1

    clear_all_tables(db_path=db_file)
    assert get_events(db_path=db_file) == []
    assert get_linked_traces(db_path=db_file) == []


def test_schema_validation_rejects_invalid_values() -> None:
    with pytest.raises(ValidationError):
        NormalizedEvent(
            event_id="evt-bad",
            hop="unknown_hop",  # type: ignore[arg-type]
            timestamp_utc=datetime.now(timezone.utc),
            amount=10.0,
            currency="USD",
            merchant_id="M1",
            masked_customer_ref="c***1",
            status="success",
            latency_ms=10,
            raw_log_ref="x.log:1",
        )

    with pytest.raises(ValidationError):
        FaultVerdict(
            trace_id="trc-bad",
            root_hop="bank_api",
            confidence=1.25,
            reason="Invalid confidence above 1.0",
            evidence=[],
            triage_time_ms=1.0,
        )

    with pytest.raises(ValidationError):
        NormalizedEvent(
            event_id="evt-bad-key",
            hop="checkout",
            timestamp_utc=datetime.now(timezone.utc),
            amount=10.0,
            currency="USD",
            merchant_id="M1",
            masked_customer_ref="c***1",
            correlation_ids={"unexpected_id": "123"},
            status="success",
            latency_ms=10,
            raw_log_ref="x.log:1",
        )


def test_core_package_has_no_fastapi_imports() -> None:
    """Enforce architecture rule: core hoptrace package must not import FastAPI."""
    for py_file in HOPTRACE_PKG_DIR.rglob("*.py"):
        tree = ast.parse(py_file.read_text(encoding="utf-8"), filename=str(py_file))
        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                for alias in node.names:
                    assert not alias.name.startswith("fastapi"), (
                        f"Forbidden fastapi import in {py_file}"
                    )
            elif isinstance(node, ast.ImportFrom):
                module = node.module or ""
                assert not module.startswith("fastapi"), (
                    f"Forbidden fastapi import in {py_file}"
                )
