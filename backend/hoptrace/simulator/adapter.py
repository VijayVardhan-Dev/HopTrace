"""External payment log adapter for HopTrace (Zero FastAPI dependencies).

Parses and adapts:
  - Native HopTrace JSON (array of events or {"events": [...]})
  - Razorpay Webhook JSON (event == "payment.failed" / payload.payment.entity)
  - Stripe Webhook JSON (data.object with object == "payment_intent" / "charge")
  - Flat CSV logs (via built-in csv.DictReader)

Also supports mixed JSON arrays combining native events and webhook objects.
"""

from __future__ import annotations

import csv
import io
import json
from datetime import datetime, timezone
from typing import Any, Literal

from hoptrace.config import CORRELATION_ID_KEYS, HOP_ORDER

LogFormat = Literal["auto", "json", "csv"]

_VALID_HOPS = frozenset(HOP_ORDER)
_STATUS_ALIASES: dict[str, str] = {
    "success": "success",
    "succeeded": "success",
    "ok": "success",
    "captured": "success",
    "authorized": "success",
    "completed": "success",
    "failed": "failed",
    "failure": "failed",
    "error": "failed",
    "declined": "failed",
    "requires_payment_method": "failed",
    "canceled": "failed",
    "cancelled": "failed",
    "timeout": "timeout",
    "timed_out": "timeout",
    "gateway_timeout": "timeout",
    "pending": "pending",
    "processing": "pending",
    "created": "pending",
}

_REQUIRED_CSV_COLUMNS = frozenset({"hop", "amount", "currency", "status"})


def _unix_to_iso_utc(raw: Any) -> str:
    if raw is None or raw == "":
        return datetime.now(timezone.utc).isoformat()
    if isinstance(raw, (int, float)):
        return datetime.fromtimestamp(float(raw), tz=timezone.utc).isoformat()
    text = str(raw).strip()
    try:
        return datetime.fromtimestamp(float(text), tz=timezone.utc).isoformat()
    except ValueError:
        return text


def _normalize_status(raw: Any, default: str = "failed") -> str:
    text = str(raw or "").strip().lower()
    if not text:
        return default
    return _STATUS_ALIASES.get(text, text)


def _is_razorpay_webhook(obj: dict[str, Any]) -> bool:
    event = str(obj.get("event") or "").strip().lower()
    if event.startswith("payment.") and isinstance(obj.get("payload"), dict):
        return True
    payload = obj.get("payload")
    if isinstance(payload, dict):
        payment = payload.get("payment")
        if isinstance(payment, dict) and isinstance(payment.get("entity"), dict):
            return True
    return False


def _is_stripe_webhook(obj: dict[str, Any]) -> bool:
    data = obj.get("data")
    if not isinstance(data, dict):
        return False
    inner = data.get("object")
    if not isinstance(inner, dict):
        return False
    obj_type = str(inner.get("object") or "").strip().lower()
    return obj_type in ("payment_intent", "charge")


def _adapt_razorpay_webhook(obj: dict[str, Any], index: int) -> dict[str, Any]:
    payload = obj.get("payload") if isinstance(obj.get("payload"), dict) else {}
    payment = payload.get("payment") if isinstance(payload.get("payment"), dict) else {}
    entity = payment.get("entity") if isinstance(payment.get("entity"), dict) else {}
    if not entity:
        raise ValueError(
            f"Record #{index} looks like a Razorpay webhook, but is missing payload.payment.entity."
        )

    event_name = str(obj.get("event") or "").strip().lower()
    raw_amount = entity.get("amount")
    if raw_amount is None:
        raise ValueError(f"Razorpay webhook record #{index} is missing payment amount.")
    try:
        amount = round(float(raw_amount) / 100.0, 2)
    except (TypeError, ValueError) as exc:
        raise ValueError(
            f"Razorpay webhook record #{index} has invalid amount: {raw_amount!r}."
        ) from exc

    acquirer = entity.get("acquirer_data")
    bank_rrn = None
    if isinstance(acquirer, dict):
        rrn_val = acquirer.get("rrn") or acquirer.get("bank_transaction_id")
        if rrn_val is not None and str(rrn_val).strip():
            bank_rrn = str(rrn_val).strip()

    notes = entity.get("notes") if isinstance(entity.get("notes"), dict) else {}
    merchant_id = (
        str(notes.get("merchant_id") or obj.get("account_id") or "razorpay-merchant").strip()
    )

    err_code = entity.get("error_code")
    err_desc = entity.get("error_description")
    err_reason = entity.get("error_reason")
    error_parts = [
        str(p).strip() for p in (err_desc, err_reason) if p is not None and str(p).strip()
    ]
    error_message = " — ".join(dict.fromkeys(error_parts)) if error_parts else None

    if event_name == "payment.failed" or str(entity.get("status", "")).lower() == "failed":
        status = "failed"
    else:
        status = _normalize_status(entity.get("status"), default="failed")

    if err_code and "TIMEOUT" in str(err_code).upper():
        status = "timeout"

    txn_id = str(entity.get("id") or f"pay_rzp_{index:05d}").strip()
    order_id = (
        str(entity["order_id"]).strip()
        if entity.get("order_id") is not None and str(entity.get("order_id")).strip()
        else None
    )

    return {
        "event_id": str(entity.get("event_id") or f"rzp-{txn_id}"),
        "hop": "payment_gateway",
        "timestamp_utc": _unix_to_iso_utc(entity.get("created_at") or obj.get("created_at")),
        "amount": amount,
        "currency": str(entity.get("currency") or "INR").strip().upper(),
        "merchant_id": merchant_id,
        "customer_email": entity.get("email"),
        "phone": entity.get("contact"),
        "card_number": notes.get("card_number"),
        "order_id": order_id,
        "gateway_txn_id": txn_id,
        "fraud_ref_id": notes.get("fraud_ref_id"),
        "bank_rrn": bank_rrn,
        "status": status,
        "error_code": str(err_code).strip() if err_code else None,
        "error_message": error_message,
        "latency_ms": int(notes.get("latency_ms") or entity.get("latency_ms") or 0),
        "raw_log_ref": f"razorpay:{event_name or 'webhook'}:{txn_id}",
    }


def _adapt_stripe_webhook(obj: dict[str, Any], index: int) -> dict[str, Any]:
    data = obj.get("data") if isinstance(obj.get("data"), dict) else {}
    inner = data.get("object") if isinstance(data.get("object"), dict) else {}
    if not inner:
        raise ValueError(
            f"Record #{index} looks like a Stripe webhook, but is missing data.object."
        )

    raw_amount = inner.get("amount")
    if raw_amount is None:
        raise ValueError(f"Stripe webhook record #{index} is missing data.object.amount.")
    try:
        amount = round(float(raw_amount) / 100.0, 2)
    except (TypeError, ValueError) as exc:
        raise ValueError(
            f"Stripe webhook record #{index} has invalid amount: {raw_amount!r}."
        ) from exc

    metadata = inner.get("metadata") if isinstance(inner.get("metadata"), dict) else {}
    billing = (
        inner.get("billing_details")
        if isinstance(inner.get("billing_details"), dict)
        else {}
    )
    last_err = (
        inner.get("last_payment_error")
        if isinstance(inner.get("last_payment_error"), dict)
        else {}
    )

    err_code = last_err.get("code") or inner.get("failure_code")
    err_msg = last_err.get("message") or inner.get("failure_message")
    event_type = str(obj.get("type") or inner.get("object") or "webhook").strip()

    raw_status = inner.get("status")
    if event_type.endswith(".payment_failed") or event_type == "charge.failed":
        status = "failed"
    elif last_err:
        status = "failed"
    else:
        status = _normalize_status(raw_status, default="failed")

    if err_code and "timeout" in str(err_code).lower():
        status = "timeout"

    txn_id = str(inner.get("id") or f"pi_stripe_{index:05d}").strip()
    order_id = (
        str(metadata["order_id"]).strip()
        if metadata.get("order_id") is not None and str(metadata.get("order_id")).strip()
        else None
    )
    merchant_id = str(
        metadata.get("merchant_id") or obj.get("account") or "stripe-merchant"
    ).strip()

    return {
        "event_id": str(obj.get("id") or f"stripe-{txn_id}"),
        "hop": "payment_gateway",
        "timestamp_utc": _unix_to_iso_utc(inner.get("created") or obj.get("created")),
        "amount": amount,
        "currency": str(inner.get("currency") or "USD").strip().upper(),
        "merchant_id": merchant_id,
        "customer_email": inner.get("receipt_email") or billing.get("email"),
        "phone": billing.get("phone"),
        "card_number": metadata.get("card_number"),
        "order_id": order_id,
        "gateway_txn_id": txn_id,
        "fraud_ref_id": metadata.get("fraud_ref_id"),
        "bank_rrn": metadata.get("bank_rrn"),
        "status": status,
        "error_code": str(err_code).strip() if err_code else None,
        "error_message": str(err_msg).strip() if err_msg else None,
        "latency_ms": int(metadata.get("latency_ms") or 0),
        "raw_log_ref": f"stripe:{event_type}:{txn_id}",
    }


def _adapt_native_event(obj: dict[str, Any], index: int) -> dict[str, Any]:
    hop = str(obj.get("hop") or obj.get("service") or "").strip().lower()
    if hop not in _VALID_HOPS:
        raise ValueError(
            f"Record #{index} has invalid or missing 'hop' ({hop!r}). "
            f"Expected one of: {', '.join(HOP_ORDER)}."
        )

    raw_ts = obj.get("timestamp_utc") or obj.get("timestamp") or obj.get("ts")
    if raw_ts is None or str(raw_ts).strip() == "":
        raise ValueError(
            f"Record #{index} ({hop}) is missing a timestamp ('timestamp_utc' or 'timestamp')."
        )

    if obj.get("amount") is None or str(obj.get("amount")).strip() == "":
        raise ValueError(f"Record #{index} ({hop}) is missing 'amount'.")
    try:
        amount = float(obj["amount"])
    except (TypeError, ValueError) as exc:
        raise ValueError(
            f"Record #{index} ({hop}) has invalid amount: {obj.get('amount')!r}."
        ) from exc

    currency = str(obj.get("currency") or "").strip().upper()
    if len(currency) != 3:
        raise ValueError(
            f"Record #{index} ({hop}) needs a 3-letter currency code (got {currency!r})."
        )

    status = _normalize_status(obj.get("status"), default="")
    if status not in ("success", "failed", "timeout", "pending"):
        raise ValueError(
            f"Record #{index} ({hop}) has invalid status {obj.get('status')!r}. "
            "Use success, failed, timeout, or pending."
        )

    merchant_id = str(obj.get("merchant_id") or "unknown-merchant").strip()
    latency_raw = obj.get("latency_ms")
    try:
        latency_ms = max(0, int(float(latency_raw))) if latency_raw not in (None, "") else 0
    except (TypeError, ValueError):
        latency_ms = 0

    nested_ids = obj.get("correlation_ids") if isinstance(obj.get("correlation_ids"), dict) else {}
    merged_ids: dict[str, str | None] = {}
    for key in CORRELATION_ID_KEYS:
        val = nested_ids.get(key)
        if val is None or str(val).strip() == "":
            val = obj.get(key)
        merged_ids[key] = str(val).strip() if val is not None and str(val).strip() else None

    adapted: dict[str, Any] = {
        "event_id": str(obj.get("event_id") or f"evt-ing-{index:05d}").strip(),
        "hop": hop,
        "timestamp_utc": str(raw_ts).strip(),
        "amount": amount,
        "currency": currency,
        "merchant_id": merchant_id,
        "correlation_ids": merged_ids,
        "status": status,
        "error_code": (
            str(obj["error_code"]).strip()
            if obj.get("error_code") is not None and str(obj.get("error_code")).strip()
            else None
        ),
        "error_message": (
            str(obj["error_message"]).strip()
            if obj.get("error_message") is not None and str(obj.get("error_message")).strip()
            else None
        ),
        "latency_ms": latency_ms,
        "raw_log_ref": str(obj.get("raw_log_ref") or f"upload:{hop}:{index}").strip(),
    }

    for pii_key in ("customer_email", "card_number", "phone", "masked_customer_ref"):
        val = obj.get(pii_key)
        if isinstance(val, str) and val.strip():
            adapted[pii_key] = val.strip()

    # Mirror email/contact convenience aliases if present
    if "customer_email" not in adapted and isinstance(obj.get("email"), str):
        adapted["customer_email"] = obj["email"].strip()
    if "phone" not in adapted and isinstance(obj.get("contact"), str):
        adapted["phone"] = obj["contact"].strip()

    return adapted


def _parse_json_content(content: str) -> tuple[list[dict[str, Any]], list[str]]:
    try:
        parsed = json.loads(content)
    except json.JSONDecodeError as exc:
        raise ValueError(
            f"Invalid JSON at line {exc.lineno}, column {exc.colno}: {exc.msg}."
        ) from exc

    records: list[Any]
    if isinstance(parsed, list):
        records = parsed
    elif isinstance(parsed, dict):
        if isinstance(parsed.get("events"), list):
            records = parsed["events"]
        elif _is_razorpay_webhook(parsed) or _is_stripe_webhook(parsed) or "hop" in parsed:
            records = [parsed]
        else:
            raise ValueError(
                "Unrecognized JSON structure. Provide an array of HopTrace events, "
                '{"events": [...]}, or a Razorpay/Stripe webhook payload.'
            )
    else:
        raise ValueError("JSON root must be an array of events or a webhook object.")

    if not records:
        raise ValueError("No log events were found in the JSON input.")

    adapted: list[dict[str, Any]] = []
    formats_seen: list[str] = []

    def mark_format(name: str) -> None:
        if name not in formats_seen:
            formats_seen.append(name)

    for idx, item in enumerate(records, start=1):
        if not isinstance(item, dict):
            raise ValueError(f"Record #{idx} must be a JSON object.")
        if _is_razorpay_webhook(item):
            adapted.append(_adapt_razorpay_webhook(item, idx))
            mark_format("razorpay_webhook")
        elif _is_stripe_webhook(item):
            adapted.append(_adapt_stripe_webhook(item, idx))
            mark_format("stripe_webhook")
        else:
            adapted.append(_adapt_native_event(item, idx))
            mark_format("hoptrace_json")

    return adapted, formats_seen


def _parse_csv_content(content: str) -> tuple[list[dict[str, Any]], list[str]]:
    reader = csv.DictReader(io.StringIO(content))
    if not reader.fieldnames:
        raise ValueError("CSV input is missing a header row.")

    normalized_headers = {h.strip().lower() for h in reader.fieldnames if h}
    missing = sorted(_REQUIRED_CSV_COLUMNS - normalized_headers)
    if missing:
        raise ValueError(
            f"CSV is missing required column(s): {', '.join(missing)}."
        )
    if not ({"timestamp_utc", "timestamp", "ts"} & normalized_headers):
        raise ValueError(
            "CSV must include a 'timestamp_utc' or 'timestamp' column."
        )

    adapted: list[dict[str, Any]] = []
    for idx, raw_row in enumerate(reader, start=1):
        row = {
            (k.strip().lower() if k else ""): (v.strip() if isinstance(v, str) else v)
            for k, v in raw_row.items()
        }
        if not any(v for v in row.values()):
            continue
        adapted.append(_adapt_native_event(row, idx))

    if not adapted:
        raise ValueError("CSV header found, but no event rows were present.")

    return adapted, ["csv"]


def parse_and_adapt_logs(
    content: str,
    fmt: LogFormat = "auto",
) -> tuple[list[dict[str, Any]], list[str]]:
    """Parse raw JSON or CSV payment logs into HopTrace raw event dicts.

    Returns:
      (raw_hop_logs, detected_formats)
    """
    if not isinstance(content, str) or not content.strip():
        raise ValueError("Log content is empty. Upload a .json/.csv file or paste logs.")

    stripped = content.lstrip("\ufeff \t\r\n")
    if fmt not in ("auto", "json", "csv"):
        raise ValueError(f"Unsupported format {fmt!r}. Use 'auto', 'json', or 'csv'.")

    chosen = fmt
    if chosen == "auto":
        chosen = "json" if stripped.startswith(("{", "[")) else "csv"

    if chosen == "json":
        return _parse_json_content(stripped)
    return _parse_csv_content(stripped)
