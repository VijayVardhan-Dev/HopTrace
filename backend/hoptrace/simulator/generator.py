"""Deterministic & realistic chaos payment log generators for HopTrace."""

from __future__ import annotations

import random
from datetime import datetime, timedelta, timezone
from typing import Any, Literal

from hoptrace.schemas import GroundTruthLabel, TrueRootHop

ScenarioPreset = Literal[
    "mixed",
    "bank_timeout_spike",
    "fraud_false_positive",
    "missing_id_cascade",
]

_SCENARIO_WEIGHTS: dict[str, dict[TrueRootHop, float]] = {
    "mixed": {
        "none": 0.35,
        "checkout": 0.12,
        "payment_gateway": 0.12,
        "fraud_engine": 0.15,
        "bank_api": 0.20,
        "uncertain": 0.06,
    },
    "bank_timeout_spike": {
        "none": 0.20,
        "checkout": 0.05,
        "payment_gateway": 0.05,
        "fraud_engine": 0.10,
        "bank_api": 0.50,
        "uncertain": 0.10,
    },
    "fraud_false_positive": {
        "none": 0.25,
        "checkout": 0.05,
        "payment_gateway": 0.05,
        "fraud_engine": 0.50,
        "bank_api": 0.10,
        "uncertain": 0.05,
    },
    "missing_id_cascade": {
        "none": 0.30,
        "checkout": 0.08,
        "payment_gateway": 0.10,
        "fraud_engine": 0.20,
        "bank_api": 0.22,
        "uncertain": 0.10,
    },
}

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


def _build_weighted_plan(
    num_payments: int,
    scenario: str,
    rng: random.Random,
) -> list[TrueRootHop]:
    if scenario not in _SCENARIO_WEIGHTS:
        raise ValueError(
            f"Unknown scenario '{scenario}'. Allowed: {sorted(_SCENARIO_WEIGHTS)}"
        )
    if num_payments < 0:
        raise ValueError("num_payments must be non-negative.")
    if num_payments == 0:
        return []

    weights = _SCENARIO_WEIGHTS[scenario]
    outcomes = list(weights.keys())
    raw_counts = {k: weights[k] * num_payments for k in outcomes}
    counts = {k: int(v) for k, v in raw_counts.items()}
    remainder = num_payments - sum(counts.values())
    by_frac = sorted(outcomes, key=lambda k: raw_counts[k] - counts[k], reverse=True)
    for k in by_frac[:remainder]:
        counts[k] += 1

    plan: list[TrueRootHop] = []
    for k in outcomes:
        plan.extend([k] * counts[k])
    rng.shuffle(plan)
    return plan


def _mangle_id(value: str, rng: random.Random) -> str:
    """Slightly mutate or truncate a correlation ID so exact match fails."""
    mode = rng.choice(("strip_hyphens", "drop_prefix", "lower_compact"))
    if mode == "strip_hyphens":
        return value.replace("-", "")
    if mode == "drop_prefix" and "-" in value:
        return value.split("-", 1)[1]
    return value.replace("-", "").lower()


def generate_realistic_batch(
    num_payments: int = 120,
    missing_id_rate: float = 0.20,
    seed: int = 42,
    scenario: str = "mixed",
) -> tuple[list[dict[str, Any]], list[GroundTruthLabel], dict[str, str]]:
    """Generate realistic chaotic multi-hop logs with ground truth and event map.

    Injects:
      - Missing and mangled correlation IDs (~`missing_id_rate` of multi-hop payments)
      - Per-hop clock skew (±2s to ±5s drift on ~35% of payments)
      - Bank gateway retries (~12-15% of payments reaching bank_api)
      - Cascading timeouts and genuinely unresolvable dropped-downstream cases
      - Named scenario presets: mixed, bank_timeout_spike, fraud_false_positive,
        missing_id_cascade

    Returns:
      (raw_logs, ground_truth_labels, event_to_payment_id)
    """
    if not 0.0 <= missing_id_rate <= 1.0:
        raise ValueError("missing_id_rate must be between 0.0 and 1.0.")

    rng = random.Random(seed)
    plan = _build_weighted_plan(num_payments, scenario, rng)
    effective_missing_rate = (
        max(missing_id_rate, 0.55)
        if scenario == "missing_id_cascade"
        else missing_id_rate
    )

    raw_logs: list[dict[str, Any]] = []
    labels: list[GroundTruthLabel] = []
    event_to_payment: dict[str, str] = {}

    for idx, outcome in enumerate(plan, start=1):
        payment_id = f"PAY-{idx:05d}"
        order_id = f"ORD-{idx:05d}"
        trace_id = f"trc-{order_id.lower()}"
        gateway_txn_id = f"GTW-{idx:05d}"
        fraud_ref_id = f"FRD-{idx:05d}"
        bank_rrn = f"RRN{200000000000 + idx}"

        merchant_id = rng.choice(_MERCHANTS)
        currency = rng.choice(_CURRENCIES)
        # Ensure amounts are rich and realistic (avoid accidental identical collisions).
        amount = round(rng.uniform(15.00, 1999.99), 2)

        email = _fake_email(rng)
        card = _fake_card_number(rng)
        phone = _fake_phone(rng)

        # Base chronological timestamps spaced 10s apart (with slight jitter)
        t_checkout = _BASE_TIMESTAMP + timedelta(
            seconds=idx * 10 + rng.uniform(-1.0, 1.0)
        )
        chk_latency = rng.randint(25, 95)
        t_gateway = t_checkout + timedelta(milliseconds=chk_latency + rng.randint(15, 60))
        gw_latency = rng.randint(45, 180)
        t_fraud = t_gateway + timedelta(milliseconds=gw_latency + rng.randint(15, 55))
        frd_latency = rng.randint(60, 260)
        t_bank = t_fraud + timedelta(milliseconds=frd_latency + rng.randint(20, 80))
        bank_latency = rng.randint(90, 420)

        # Apply clock skew (±2s to ±5s drift) on ~35% of payments
        apply_skew = rng.random() < 0.35
        if apply_skew:
            skew_target = rng.choice(("gateway", "fraud", "bank"))
            drift_s = rng.uniform(2.0, 4.8)
            if skew_target == "gateway":
                t_gateway = t_checkout - timedelta(seconds=drift_s)
            elif skew_target == "fraud":
                t_fraud = t_gateway - timedelta(seconds=drift_s)
            else:
                t_bank = t_fraud - timedelta(seconds=drift_s)

        # Determine whether to inject missing/mangled correlation IDs on multi-hop runs
        inject_id_chaos = outcome != "checkout" and rng.random() < effective_missing_rate
        chaos_kind: str | None = None
        if inject_id_chaos:
            possible = ["drop_gw_order_id"]
            if outcome in ("fraud_engine", "bank_api", "none", "uncertain"):
                possible.extend(["drop_fraud_gw_id", "mangle_fraud_gw_id"])
            if outcome in ("bank_api", "none"):
                possible.extend(["drop_bank_gw_id", "mangle_bank_gw_id"])
            chaos_kind = rng.choice(possible)

        # Decide retry for payments reaching bank_api (~14%)
        has_bank_retry = outcome in ("none", "bank_api") and rng.random() < 0.14

        def make_log(
            hop: str,
            ts: datetime,
            status: str,
            latency_ms: int,
            event_suffix: str = "",
            error_code: str | None = None,
            error_message: str | None = None,
            corr_order_id: str | None = None,
            corr_gateway_txn_id: str | None = None,
            corr_fraud_ref_id: str | None = None,
            corr_bank_rrn: str | None = None,
            log_ref_extra: str = "",
        ) -> dict[str, Any]:
            event_id = f"evt-{idx:05d}-{hop}{event_suffix}"
            event_to_payment[event_id] = payment_id
            return {
                "event_id": event_id,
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
                "raw_log_ref": f"{hop}.log:{idx}{log_ref_extra}",
            }

        gw_order_id: str | None = None if chaos_kind == "drop_gw_order_id" else order_id
        frd_gw_id: str | None = (
            None
            if chaos_kind == "drop_fraud_gw_id"
            else (
                _mangle_id(gateway_txn_id, rng)
                if chaos_kind == "mangle_fraud_gw_id"
                else gateway_txn_id
            )
        )
        bank_gw_id: str | None = (
            None
            if chaos_kind == "drop_bank_gw_id"
            else (
                _mangle_id(gateway_txn_id, rng)
                if chaos_kind == "mangle_bank_gw_id"
                else gateway_txn_id
            )
        )

        if outcome == "none":
            scenario_name = "healthy_with_retry" if has_bank_retry else "healthy_payment"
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
                        corr_order_id=gw_order_id,
                        corr_gateway_txn_id=gateway_txn_id,
                    ),
                    make_log(
                        "fraud_engine",
                        t_fraud,
                        "success",
                        frd_latency,
                        corr_gateway_txn_id=frd_gw_id,
                        corr_fraud_ref_id=fraud_ref_id,
                    ),
                ]
            )
            if has_bank_retry:
                retry_latency_1 = rng.randint(1500, 2400)
                t_bank_r2 = t_bank + timedelta(milliseconds=retry_latency_1 + 250)
                raw_logs.append(
                    make_log(
                        "bank_api",
                        t_bank,
                        "timeout",
                        retry_latency_1,
                        event_suffix="-r1",
                        error_code="BANK_ISSUER_TIMEOUT",
                        error_message=f"Attempt 1 timed out for card {card}",
                        corr_gateway_txn_id=bank_gw_id,
                        corr_bank_rrn=bank_rrn,
                        log_ref_extra="#attempt=1",
                    )
                )
                raw_logs.append(
                    make_log(
                        "bank_api",
                        t_bank_r2,
                        "success",
                        bank_latency,
                        event_suffix="-r2",
                        corr_gateway_txn_id=bank_gw_id,
                        corr_bank_rrn=bank_rrn,
                        log_ref_extra="#attempt=2",
                    )
                )
            else:
                raw_logs.append(
                    make_log(
                        "bank_api",
                        t_bank,
                        "success",
                        bank_latency,
                        corr_gateway_txn_id=bank_gw_id,
                        corr_bank_rrn=bank_rrn,
                    )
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
                    error_message=f"Payload validation failed for {email} card {card}",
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
                            f"No healthy acquirer route for {merchant_id} ({phone})"
                        ),
                        corr_order_id=gw_order_id,
                        corr_gateway_txn_id=gateway_txn_id,
                    ),
                ]
            )

        elif outcome == "fraud_engine":
            scenario_name = (
                "fraud_velocity_rule" if (idx % 2 == 0) else "fraud_high_risk_block"
            )
            frd_code = (
                "FRD_VELOCITY_RULE" if (idx % 2 == 0) else "FRD_HIGH_RISK_BLOCK"
            )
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
                        corr_order_id=gw_order_id,
                        corr_gateway_txn_id=gateway_txn_id,
                    ),
                    make_log(
                        "fraud_engine",
                        t_fraud,
                        "failed",
                        frd_latency,
                        error_code=frd_code,
                        error_message=(
                            f"Risk rule triggered for {email}, card {card}, phone {phone}"
                        ),
                        corr_gateway_txn_id=frd_gw_id,
                        corr_fraud_ref_id=fraud_ref_id,
                    ),
                ]
            )

        elif outcome == "bank_api":
            is_timeout = (scenario == "bank_timeout_spike") or (idx % 2 == 0)
            if is_timeout:
                scenario_name = (
                    "bank_issuer_timeout_retry_exhausted"
                    if has_bank_retry
                    else "bank_issuer_timeout"
                )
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
                        corr_order_id=gw_order_id,
                        corr_gateway_txn_id=gateway_txn_id,
                    ),
                    make_log(
                        "fraud_engine",
                        t_fraud,
                        "success",
                        frd_latency,
                        corr_gateway_txn_id=frd_gw_id,
                        corr_fraud_ref_id=fraud_ref_id,
                    ),
                ]
            )
            if has_bank_retry:
                r1_latency = rng.randint(1800, 2600)
                t_bank_r2 = t_bank + timedelta(milliseconds=r1_latency + 300)
                raw_logs.append(
                    make_log(
                        "bank_api",
                        t_bank,
                        "timeout",
                        r1_latency,
                        event_suffix="-r1",
                        error_code="BANK_ISSUER_TIMEOUT",
                        error_message=f"Retry 1 timed out for card {card}",
                        corr_gateway_txn_id=bank_gw_id,
                        corr_bank_rrn=bank_rrn,
                        log_ref_extra="#attempt=1",
                    )
                )
                raw_logs.append(
                    make_log(
                        "bank_api",
                        t_bank_r2,
                        bank_status,
                        bank_latency,
                        event_suffix="-r2",
                        error_code=bank_code,
                        error_message=bank_msg,
                        corr_gateway_txn_id=bank_gw_id,
                        corr_bank_rrn=bank_rrn,
                        log_ref_extra="#attempt=2",
                    )
                )
            else:
                raw_logs.append(
                    make_log(
                        "bank_api",
                        t_bank,
                        bank_status,
                        bank_latency,
                        error_code=bank_code,
                        error_message=bank_msg,
                        corr_gateway_txn_id=bank_gw_id,
                        corr_bank_rrn=bank_rrn,
                    )
                )

        else:  # uncertain (genuinely unresolvable: downstream bank log dropped)
            scenario_name = "dropped_bank_log_timeout"
            raw_logs.extend(
                [
                    make_log(
                        "checkout",
                        t_checkout,
                        "timeout",
                        chk_latency + 2200,
                        error_code="CHK_DOWNSTREAM_TIMEOUT",
                        error_message="Downstream timeout awaiting authorization",
                        corr_order_id=order_id,
                    ),
                    make_log(
                        "payment_gateway",
                        t_gateway,
                        "timeout",
                        gw_latency + 2000,
                        error_code="GW_DOWNSTREAM_TIMEOUT",
                        error_message="No response received from downstream bank connector",
                        corr_order_id=gw_order_id,
                        corr_gateway_txn_id=gateway_txn_id,
                    ),
                    make_log(
                        "fraud_engine",
                        t_fraud,
                        "success",
                        frd_latency,
                        corr_gateway_txn_id=frd_gw_id,
                        corr_fraud_ref_id=fraud_ref_id,
                    ),
                ]
            )

        labels.append(
            GroundTruthLabel(
                trace_id=trace_id,
                true_root_hop=outcome,
                scenario_name=scenario_name,
                payment_id=payment_id,
            )
        )

    return raw_logs, labels, event_to_payment
