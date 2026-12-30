"""Tests for external log ingestion: native JSON, Razorpay, Stripe, CSV, PII masking."""

from __future__ import annotations

import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

import api.main as api_main
import hoptrace.db as db_module

SAMPLE_PATH = Path(__file__).resolve().parent.parent / "samples" / "judge_test_logs.json"


def test_ingest_judge_sample_masks_pii_and_isolates_bank_api(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    temp_db = tmp_path / "ingest_sample.db"
    monkeypatch.setattr(db_module, "DEFAULT_DB_PATH", temp_db)

    raw_text = SAMPLE_PATH.read_text(encoding="utf-8")

    with TestClient(api_main.app) as client:
        res = client.post(
            "/api/ingest",
            json={
                "content": raw_text,
                "format": "auto",
                "filename": "judge_test_logs.json",
                "reset": True,
            },
        )
        assert res.status_code == 200, res.text
        data = res.json()
        assert data["events_ingested"] == 4
        assert data["traces_created"] == 1
        assert data["failed_traces"] == 1
        assert data["pii_masked_count"] >= 4
        assert "razorpay_webhook" in data["detected_formats"]
        assert "hoptrace_json" in data["detected_formats"]

        traces_res = client.get("/api/traces")
        assert traces_res.status_code == 200
        payload = traces_res.json()
        assert payload["total"] == 1
        trace = payload["traces"][0]
        assert trace["link_method"] == "mixed"
        assert trace["root_hop"] == "bank_api"
        assert trace["has_clock_skew"] is True
        assert payload["kpis"]["root_hop_accuracy"] is None

        # Verify raw PII never leaked into stored events
        blob = json.dumps(trace["events"])
        assert "priya.nair@shopdemo.in" not in blob
        assert "4532-8891-4420-9012" not in blob
        assert "+91-98201-55432" not in blob


def test_ingest_razorpay_webhook_converts_paise_and_masks_pii(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    temp_db = tmp_path / "ingest_rzp.db"
    monkeypatch.setattr(db_module, "DEFAULT_DB_PATH", temp_db)

    webhook = {
        "event": "payment.failed",
        "created_at": 1798625701,
        "payload": {
            "payment": {
                "entity": {
                    "id": "pay_RzpSingle01",
                    "amount": 159950,
                    "currency": "INR",
                    "status": "failed",
                    "order_id": "order_Rzp01",
                    "email": "arjun@example.com",
                    "contact": "+919876543210",
                    "error_code": "BAD_REQUEST_ERROR",
                    "error_description": "Card declined by issuing bank",
                    "error_reason": "insufficient_funds",
                    "acquirer_data": {"rrn": "123456789012"},
                    "created_at": 1798625701,
                }
            }
        },
    }

    with TestClient(api_main.app) as client:
        res = client.post(
            "/api/ingest",
            json={"content": json.dumps(webhook), "format": "auto", "reset": True},
        )
        assert res.status_code == 200, res.text
        data = res.json()
        assert data["events_ingested"] == 1
        assert data["traces_created"] == 1
        assert data["pii_masked_count"] >= 2
        assert data["detected_formats"] == ["razorpay_webhook"]

        trace = client.get("/api/traces").json()["traces"][0]
        assert trace["amount"] == pytest.approx(1599.50)
        assert trace["currency"] == "INR"
        ev = trace["events"][0]
        assert ev["hop"] == "payment_gateway"
        assert ev["correlation_ids"]["gateway_txn_id"] == "pay_RzpSingle01"
        assert ev["correlation_ids"]["order_id"] == "order_Rzp01"
        assert ev["correlation_ids"]["bank_rrn"] == "123456789012"
        assert "arjun@example.com" not in ev["masked_customer_ref"]
        assert "9876543210" not in ev["masked_customer_ref"]


def test_ingest_stripe_webhook_adapts_cleanly(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    temp_db = tmp_path / "ingest_stripe.db"
    monkeypatch.setattr(db_module, "DEFAULT_DB_PATH", temp_db)

    stripe_event = {
        "id": "evt_stripe_1",
        "type": "payment_intent.payment_failed",
        "data": {
            "object": {
                "id": "pi_3QxTest01",
                "object": "payment_intent",
                "amount": 4999,
                "currency": "usd",
                "status": "requires_payment_method",
                "created": 1798625701,
                "receipt_email": "maya@stripe-test.org",
                "last_payment_error": {
                    "code": "card_declined",
                    "message": "Your card has insufficient funds.",
                },
            }
        },
    }

    with TestClient(api_main.app) as client:
        res = client.post(
            "/api/ingest",
            json={"content": json.dumps(stripe_event), "format": "auto", "reset": True},
        )
        assert res.status_code == 200, res.text
        data = res.json()
        assert data["detected_formats"] == ["stripe_webhook"]
        assert data["pii_masked_count"] >= 1
        trace = client.get("/api/traces").json()["traces"][0]
        assert trace["amount"] == pytest.approx(49.99)
        assert trace["currency"] == "USD"
        assert trace["events"][0]["correlation_ids"]["gateway_txn_id"] == "pi_3QxTest01"


def test_ingest_csv_end_to_end(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    temp_db = tmp_path / "ingest_csv.db"
    monkeypatch.setattr(db_module, "DEFAULT_DB_PATH", temp_db)

    csv_text = "\n".join(
        [
            "hop,timestamp_utc,amount,currency,merchant_id,status,error_code,error_message,latency_ms,order_id,gateway_txn_id,fraud_ref_id,bank_rrn,customer_email,phone,card_number",
            "checkout,2026-12-30T11:00:00Z,120.50,USD,MCH-CSV-1,failed,CHK_DOWNSTREAM_TIMEOUT,Waiting on gateway,2100,ORD-CSV-1,,,,rohan@csv.io,+1-415-555-0199,4111-2222-3333-4444",
            "payment_gateway,2026-12-30T11:00:01Z,120.50,USD,MCH-CSV-1,timeout,GW_DOWNSTREAM_TIMEOUT,Bank did not reply,2000,ORD-CSV-1,GTW-CSV-1,,,rohan@csv.io,+1-415-555-0199,4111-2222-3333-4444",
            "bank_api,2026-12-30T11:00:02Z,120.50,USD,MCH-CSV-1,timeout,BANK_ISSUER_TIMEOUT,Timeout at issuer,1950,,GTW-CSV-1,,RRN-CSV-1,rohan@csv.io,+1-415-555-0199,4111-2222-3333-4444",
        ]
    )

    with TestClient(api_main.app) as client:
        res = client.post(
            "/api/ingest",
            json={"content": csv_text, "format": "csv", "reset": True},
        )
        assert res.status_code == 200, res.text
        data = res.json()
        assert data["events_ingested"] == 3
        assert data["traces_created"] == 1
        assert data["failed_traces"] == 1
        assert data["detected_formats"] == ["csv"]
        assert data["pii_masked_count"] >= 9
        trace = client.get("/api/traces").json()["traces"][0]
        assert trace["root_hop"] == "bank_api"


def test_ingest_malformed_json_returns_400_without_wiping_db(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    temp_db = tmp_path / "ingest_bad.db"
    monkeypatch.setattr(db_module, "DEFAULT_DB_PATH", temp_db)

    with TestClient(api_main.app) as client:
        seed = client.post(
            "/api/simulate",
            json={
                "mode": "realistic",
                "scenario": "mixed",
                "num_payments": 10,
                "missing_id_rate": 0.2,
                "seed": 42,
                "reset": True,
            },
        )
        assert seed.status_code == 200
        assert client.post("/api/analyze").status_code == 200

        bad = client.post(
            "/api/ingest",
            json={"content": "{not valid json", "format": "auto", "reset": True},
        )
        assert bad.status_code == 400
        assert "Invalid JSON" in bad.json()["detail"]

        # Existing DB data must remain completely intact
        after = client.get("/api/traces").json()
        assert after["total"] >= 10
