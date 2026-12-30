"""Deterministic synthetic payment log generator for HopTrace (Phase 2 happy path)."""

from __future__ import annotations

import random
from datetime import datetime, timedelta, timezone
from typing import Any

from hoptrace.schemas import GroundTruthLabel, TrueRootHop

_BASE_TIMESTAMP = datetime(2026, 12, 30, 9, 0, 0, tzinfo=timezone.utc)

_MERCHANTS: tuple[str, ...] = (
    "MCH-1001",
    "MCH-1042",
    "MCH-2009",
    "MCH-3077",
    "MCH-4120",
)

_CURRENCIES: tuple[str, ...] = ("USD", "EUR", "GBP", "INR")

_FIRST_NAMES: tuple[str, ...] = (
    "alice",
    "rohan",
    "maya",
    "lucas",
    "priya",
    "david",
    "nina",
    "omar",
    "elena",
    "sanjay",
)

_LAST_NAMES: tuple[str, ...] = (
    "sharma",
    "patel",
    "chen",
    "garcia",
    "kim",
    "miller",
    "singh",
    "brown",
    "davis",
    "wilson",
)

_EMAIL_DOMAINS: tuple[str, ...] = (
    "example.com",
    "shopmail.test",
    "payuser.org",
    "finbox.io",
)

_CARD_BINS: tuple[str, ...] = ("4111", "4532", "5105", "5500")


def _build_scenario_plan(num_payments: int, rng: random.Random) -> list[TrueRootHop]:
    """Build a balanced, deterministic outcome plan summing to num_payments.

    Target distribution:
      ~40% healthy ("none")
      ~15% each for checkout, payment_gateway, fraud_engine, bank_api
    """
    if num_payments < 0:
        raise ValueError("num_payments must be non-negative.")
    if num_payments == 0:
        return []

    healthy_count = round(num_payments * 0.40)
    remaining = num_payments - healthy_count
    base_fail, extra = divmod(remaining, 4)

    failure_hops: tuple[TrueRootHop, ...] = (
        "checkout",
        "payment_gateway",
        "fraud_engine",
        "bank_api",
    )
    plan: list[TrueRootHop] = ["none"] * healthy_count
    for idx, hop in enumerate(failure_hops):
        plan.extend([hop] * (base_fail + (1 if idx < extra else 0)))

    rng.shuffle(plan)
    return plan


def _fake_email(rng: random.Random) -> str:
    first = rng.choice(_FIRST_NAMES)
    last = rng.choice(_LAST_NAMES)
    domain = rng.choice(_EMAIL_DOMAINS)
    tag = rng.randint(10, 99)
    return f"{first}.{last}{tag}@{domain}"


def _fake_card_number(rng: random.Random) -> str:
    prefix = rng.choice(_CARD_BINS)
    g2 = f"{rng.randint(1000, 9999)}"
    g3 = f"{rng.randint(1000, 9999)}"
    g4 = f"{rng.randint(1000, 9999)}"
    return f"{prefix}-{g2}-{g3}-{g4}"


def _fake_phone(rng: random.Random) -> str:
    area = rng.randint(201, 989)
    mid = rng.randint(200, 999)
    last = rng.randint(1000, 9999)
    return f"+1-{area}-{mid}-{last}"


def generate_clean_batch(
    num_payments: int = 50,
    seed: int = 42,
) -> tuple[list[dict[str, Any]], list[GroundTruthLabel]]:
    """Generate deterministic multi-hop raw payment logs and ground-truth labels.

    Correlation IDs are cleanly bridged across adjacent hops so exact-ID graph
    linking can stitch every executed hop of a payment together:
      - checkout:        order_id
      - payment_gateway: order_id + gateway_txn_id
      - fraud_engine:    gateway_txn_id + fraud_ref_id
      - bank_api:        gateway_txn_id + bank_rrn

    Raw logs intentionally contain unmasked PII (`customer_email`, `card_number`,
    `phone`, and occasional PII inside `error_message`) for `cleaner.py` to mask.
    """
    rng = random.Random(seed)
    plan = _build_scenario_plan(num_payments, rng)

    raw_logs: list[dict[str, Any]] = []
    labels: list[GroundTruthLabel] = []

    for idx, outcome in enumerate(plan, start=1):
        order_id = f"ORD-{idx:05d}"
        trace_id = f"trc-{order_id.lower()}"
        gateway_txn_id = f"GTW-{idx:05d}"
        fraud_ref_id = f"FRD-{idx:05d}"
        bank_rrn = f"RRN{100000000000 + idx}"

        merchant_id = rng.choice(_MERCHANTS)
        currency = rng.choice(_CURRENCIES)
        amount = round(rng.uniform(12.50, 1499.99), 2)

        email = _fake_email(rng)
        card = _fake_card_number(rng)
        phone = _fake_phone(rng)

        t_checkout = _BASE_TIMESTAMP + timedelta(seconds=idx * 10)
        chk_latency = rng.randint(25, 95)
        t_gateway = t_checkout + timedelta(milliseconds=chk_latency + rng.randint(15, 60))
        gw_latency = rng.randint(45, 180)
        t_fraud = t_gateway + timedelta(milliseconds=gw_latency + rng.randint(15, 55))
        frd_latency = rng.randint(60, 260)
        t_bank = t_fraud + timedelta(milliseconds=frd_latency + rng.randint(20, 80))
        bank_latency = rng.randint(90, 420)

        def make_log(
            hop: str,
            ts: datetime,
            status: str,
            latency_ms: int,
            error_code: str | None = None,
            error_message: str | None = None,
            corr_order_id: str | None = None,
            corr_gateway_txn_id: str | None = None,
            corr_fraud_ref_id: str | None = None,
            corr_bank_rrn: str | None = None,
        ) -> dict[str, Any]:
            return {
                "event_id": f"evt-{idx:05d}-{hop}",
                "hop": hop,
                "timestamp": ts.isoformat(),
                "amount": amount,
                "currency": currency,
                "merchant_id": merchant_id,
                "customer_email": email,
                "card_number": card,
                "phone": phone,
                "order_id": corr_order_id,
                "gateway_txn_id": corr_gateway_txn_id,
                "fraud_ref_id": corr_fraud_ref_id,
                "bank_rrn": corr_bank_rrn,
                "status": status,
                "error_code": error_code,
                "error_message": error_message,
                "latency_ms": latency_ms,
                "raw_log_ref": f"{hop}.log:{idx}",
            }

        if outcome == "none":
            scenario_name = "healthy_payment"
            raw_logs.extend(
                [
                    make_log(
                        "checkout",
                        t_checkout,
                        "success",
                        chk_latency,
                        corr_order_id=order_id,
                    ),
                    make_log(
                        "payment_gateway",
                        t_gateway,
                        "success",
                        gw_latency,
                        corr_order_id=order_id,
                        corr_gateway_txn_id=gateway_txn_id,
                    ),
                    make_log(
                        "fraud_engine",
                        t_fraud,
                        "success",
                        frd_latency,
                        corr_gateway_txn_id=gateway_txn_id,
                        corr_fraud_ref_id=fraud_ref_id,
                    ),
                    make_log(
                        "bank_api",
                        t_bank,
                        "success",
                        bank_latency,
                        corr_gateway_txn_id=gateway_txn_id,
                        corr_bank_rrn=bank_rrn,
                    ),
                ]
            )

        elif outcome == "checkout":
            scenario_name = "checkout_validation_error"
            raw_logs.append(
                make_log(
                    "checkout",
                    t_checkout,
                    "failed",
                    chk_latency,
                    error_code="CHK_VALIDATION_ERR",
                    error_message=(
                        f"Payload validation failed for {email} using card {card}"
                    ),
                    corr_order_id=order_id,
                )
            )

        elif outcome == "payment_gateway":
            scenario_name = "gateway_route_unavailable"
            raw_logs.extend(
                [
                    make_log(
                        "checkout",
                        t_checkout,
                        "success",
                        chk_latency,
                        corr_order_id=order_id,
                    ),
                    make_log(
                        "payment_gateway",
                        t_gateway,
                        "failed",
                        gw_latency,
                        error_code="GW_ROUTE_UNAVAILABLE",
                        error_message=(
                            f"No healthy acquirer route for merchant {merchant_id} "
                            f"(contact {phone})"
                        ),
                        corr_order_id=order_id,
                        corr_gateway_txn_id=gateway_txn_id,
                    ),
                ]
            )

        elif outcome == "fraud_engine":
            scenario_name = "fraud_high_risk_block"
            raw_logs.extend(
                [
                    make_log(
                        "checkout",
                        t_checkout,
                        "success",
                        chk_latency,
                        corr_order_id=order_id,
                    ),
                    make_log(
                        "payment_gateway",
                        t_gateway,
                        "failed",
                        gw_latency + frd_latency,
                        error_code="GW_DOWNSTREAM_DECLINED",
                        error_message="Downstream risk evaluation rejected transaction",
                        corr_order_id=order_id,
                        corr_gateway_txn_id=gateway_txn_id,
                    ),
                    make_log(
                        "fraud_engine",
                        t_fraud,
                        "failed",
                        frd_latency,
                        error_code="FRD_HIGH_RISK_BLOCK",
                        error_message=(
                            f"Velocity rule triggered for {email}, card {card}, phone {phone}"
                        ),
                        corr_gateway_txn_id=gateway_txn_id,
                        corr_fraud_ref_id=fraud_ref_id,
                    ),
                ]
            )

        else:  # bank_api
            is_timeout = (idx % 2 == 0)
            if is_timeout:
                scenario_name = "bank_issuer_timeout"
                bank_status = "timeout"
                bank_code = "BANK_ISSUER_TIMEOUT"
                bank_msg = f"Issuer did not respond for card {card}"
                cascade_status = "timeout"
                gw_code = "GW_DOWNSTREAM_TIMEOUT"
                chk_code = "CHK_DOWNSTREAM_TIMEOUT"
                bank_latency = rng.randint(2000, 3500)
            else:
                scenario_name = "bank_insufficient_funds"
                bank_status = "failed"
                bank_code = "BANK_INSUFFICIENT_FUNDS"
                bank_msg = f"Insufficient funds for {email} card {card}"
                cascade_status = "failed"
                gw_code = "GW_UPSTREAM_DECLINE"
                chk_code = "CHK_DOWNSTREAM_FAILURE"

            raw_logs.extend(
                [
                    make_log(
                        "checkout",
                        t_checkout,
                        cascade_status,
                        chk_latency + gw_latency + bank_latency,
                        error_code=chk_code,
                        error_message="Downstream payment processing did not complete",
                        corr_order_id=order_id,
                    ),
                    make_log(
                        "payment_gateway",
                        t_gateway,
                        cascade_status,
                        gw_latency + bank_latency,
                        error_code=gw_code,
                        error_message="Downstream issuer error propagated to gateway",
                        corr_order_id=order_id,
                        corr_gateway_txn_id=gateway_txn_id,
                    ),
                    make_log(
                        "fraud_engine",
                        t_fraud,
                        "success",
                        frd_latency,
                        corr_gateway_txn_id=gateway_txn_id,
                        corr_fraud_ref_id=fraud_ref_id,
                    ),
                    make_log(
                        "bank_api",
                        t_bank,
                        bank_status,
                        bank_latency,
                        error_code=bank_code,
                        error_message=bank_msg,
                        corr_gateway_txn_id=gateway_txn_id,
                        corr_bank_rrn=bank_rrn,
                    ),
                ]
            )

        labels.append(
            GroundTruthLabel(
                trace_id=trace_id,
                true_root_hop=outcome,
                scenario_name=scenario_name,
            )
        )

    return raw_logs, labels
