"""Deterministic log normalizer and PII masker for HopTrace (Phase 2)."""

from __future__ import annotations

import re
from datetime import datetime, timezone
from typing import Any

from hoptrace.config import CORRELATION_ID_KEYS
from hoptrace.schemas import NormalizedEvent

_EMAIL_RE = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
_CARD_RE = re.compile(r"(?<!\d)(?:\d[ -]?){13,18}\d(?!\d)")
_PHONE_RE = re.compile(
    r"(?<!\w)(?:\+\d{1,3}[\s.-]?)?(?:\(?\d{3}\)?[\s.-]?)\d{3}[\s.-]?\d{4}(?!\w)"
)


def mask_card_number(card: str) -> str:
    """Mask a payment card PAN, preserving only the last 4 digits."""
    digits = re.sub(r"\D", "", card)
    if len(digits) < 4:
        return "****-****-****-****"
    return f"****-****-****-{digits[-4:]}"


def mask_email(email: str) -> str:
    """Mask an email address as `f***@domain`."""
    cleaned = email.strip()
    if "@" not in cleaned:
        return "***"
    local, domain = cleaned.split("@", 1)
    prefix = local[0] if local else "*"
    return f"{prefix}***@{domain}"


def mask_phone(phone: str) -> str:
    """Mask a phone number, preserving only the last 4 digits."""
    digits = re.sub(r"\D", "", phone)
    if len(digits) < 4:
        return "***-***-****"
    return f"***-***-{digits[-4:]}"


def _count_pii_matches(text: str | None) -> int:
    if not text:
        return 0
    return (
        len(_EMAIL_RE.findall(text))
        + len(_CARD_RE.findall(text))
        + len(_PHONE_RE.findall(text))
    )


def _scrub_pii_text_with_count(text: str | None) -> tuple[str | None, int]:
    if text is None:
        return None, 0
    count = 0

    def _sub_email(m: re.Match[str]) -> str:
        nonlocal count
        count += 1
        return mask_email(m.group(0))

    def _sub_card(m: re.Match[str]) -> str:
        nonlocal count
        count += 1
        return mask_card_number(m.group(0))

    def _sub_phone(m: re.Match[str]) -> str:
        nonlocal count
        count += 1
        return mask_phone(m.group(0))

    scrubbed = _EMAIL_RE.sub(_sub_email, text)
    scrubbed = _CARD_RE.sub(_sub_card, scrubbed)
    scrubbed = _PHONE_RE.sub(_sub_phone, scrubbed)
    return scrubbed, count


def scrub_pii_text(text: str | None) -> str | None:
    """Deterministically mask emails, card numbers, and phone numbers in text."""
    scrubbed, _ = _scrub_pii_text_with_count(text)
    return scrubbed


def _normalize_timestamp_utc(raw_ts: Any) -> str:
    """Convert a timestamp string or datetime into an ISO-8601 UTC string."""
    if isinstance(raw_ts, datetime):
        dt = raw_ts
    elif isinstance(raw_ts, str):
        dt = datetime.fromisoformat(raw_ts.replace("Z", "+00:00"))
    else:
        raise ValueError(f"Unsupported timestamp value: {raw_ts!r}")

    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    else:
        dt = dt.astimezone(timezone.utc)
    return dt.isoformat()


def _build_masked_customer_ref_with_count(raw_log: dict[str, Any]) -> tuple[str, int]:
    """Build a deterministic PII-safe customer reference and count redacted fields."""
    parts: list[str] = []
    masked = 0

    raw_email = raw_log.get("customer_email")
    if isinstance(raw_email, str) and raw_email.strip():
        parts.append(f"email:{mask_email(raw_email)}")
        masked += 1

    raw_card = raw_log.get("card_number")
    if isinstance(raw_card, str) and raw_card.strip():
        parts.append(f"card:{mask_card_number(raw_card)}")
        masked += 1

    raw_phone = raw_log.get("phone")
    if isinstance(raw_phone, str) and raw_phone.strip():
        parts.append(f"phone:{mask_phone(raw_phone)}")
        masked += 1

    if parts:
        return "|".join(parts), masked

    existing = raw_log.get("masked_customer_ref")
    if isinstance(existing, str) and existing.strip():
        scrubbed, extra = _scrub_pii_text_with_count(existing.strip())
        return scrubbed or "cust_unknown", extra

    return "cust_unknown", 0


def _build_masked_customer_ref(raw_log: dict[str, Any]) -> str:
    """Build a deterministic PII-safe customer reference from raw PII fields."""
    ref, _ = _build_masked_customer_ref_with_count(raw_log)
    return ref


def _extract_correlation_ids(raw_log: dict[str, Any]) -> dict[str, str | None]:
    nested = raw_log.get("correlation_ids")
    source: dict[str, Any] = nested if isinstance(nested, dict) else {}
    return {
        key: (
            str(source[key]).strip()
            if key in source and source[key] is not None and str(source[key]).strip()
            else (
                str(raw_log[key]).strip()
                if key in raw_log and raw_log[key] is not None and str(raw_log[key]).strip()
                else None
            )
        )
        for key in CORRELATION_ID_KEYS
    }


def clean_and_normalize_with_stats(
    raw_logs: list[dict[str, Any]],
) -> tuple[list[NormalizedEvent], int]:
    """Normalize heterogeneous raw logs and count total raw PII values masked."""
    normalized: list[NormalizedEvent] = []
    pii_masked_count = 0

    for index, raw in enumerate(raw_logs, start=1):
        hop = str(raw.get("hop") or raw.get("service") or "").strip().lower()
        raw_ts = raw.get("timestamp_utc") or raw.get("timestamp") or raw.get("ts")
        timestamp_utc = _normalize_timestamp_utc(raw_ts)

        raw_error_code = raw.get("error_code")
        if raw_error_code is not None and str(raw_error_code).strip():
            error_code, c_err = _scrub_pii_text_with_count(str(raw_error_code).strip())
            pii_masked_count += c_err
        else:
            error_code = None

        raw_error_msg = raw.get("error_message")
        if raw_error_msg is not None and str(raw_error_msg).strip():
            error_message, c_msg = _scrub_pii_text_with_count(str(raw_error_msg).strip())
            pii_masked_count += c_msg
        else:
            error_message = None

        status = str(raw.get("status", "")).strip().lower()
        event_id = str(raw.get("event_id") or f"evt-{index:06d}")
        raw_log_ref, c_ref = _scrub_pii_text_with_count(
            str(raw.get("raw_log_ref") or f"{hop}.log:{index}")
        )
        pii_masked_count += c_ref

        masked_customer_ref, c_cust = _build_masked_customer_ref_with_count(raw)
        pii_masked_count += c_cust

        event = NormalizedEvent(
            event_id=event_id,
            hop=hop,  # type: ignore[arg-type]
            timestamp_utc=timestamp_utc,  # type: ignore[arg-type]
            amount=float(raw["amount"]),
            currency=str(raw["currency"]).strip().upper(),
            merchant_id=str(raw["merchant_id"]).strip(),
            masked_customer_ref=masked_customer_ref,
            correlation_ids=_extract_correlation_ids(raw),
            status=status,  # type: ignore[arg-type]
            error_code=error_code,
            error_message=error_message,
            latency_ms=int(raw.get("latency_ms", 0)),
            raw_log_ref=raw_log_ref or f"{hop}.log:{index}",
        )
        normalized.append(event)

    return normalized, pii_masked_count


def clean_and_normalize(raw_logs: list[dict[str, Any]]) -> list[NormalizedEvent]:
    """Normalize heterogeneous raw hop logs into PII-masked NormalizedEvent models."""
    normalized, _ = clean_and_normalize_with_stats(raw_logs)
    return normalized
