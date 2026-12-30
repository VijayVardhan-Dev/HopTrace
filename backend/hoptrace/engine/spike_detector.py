"""Simulated-time failure spike detector for HopTrace (Phase 5).

Zero FastAPI dependencies. Uses tumbling windows over trace timestamps and
merges adjacent overlapping spike windows for the same dominant hop so alerts
stay concise and actionable.
"""

from __future__ import annotations

from collections import Counter
from datetime import datetime, timedelta, timezone

from hoptrace.config import HOP_ORDER
from hoptrace.schemas import FaultVerdict, LinkedTrace, SpikeAlert

_HOP_DISPLAY: dict[str, str] = {
    "checkout": "Checkout",
    "payment_gateway": "Payment Gateway",
    "fraud_engine": "Fraud Engine",
    "bank_api": "Bank API",
    "uncertain": "Uncertain",
}

_FAILED_ROOT_HOPS = frozenset(HOP_ORDER)


def _trace_timestamp(trace: LinkedTrace) -> datetime | None:
    if not trace.events:
        return None
    ts = min(event.timestamp_utc for event in trace.events)
    if ts.tzinfo is None:
        return ts.replace(tzinfo=timezone.utc)
    return ts.astimezone(timezone.utc)


def _window_trigger_lag(
    failed_items: list[tuple[datetime, str, str]],
    min_failures: int,
    rate_threshold: float,
    total_in_window: int,
    single_hop_threshold: int,
) -> float | None:
    """Compute simulated seconds from first failure to threshold-crossing failure."""
    if not failed_items:
        return None

    ordered = sorted(failed_items, key=lambda item: item[0])
    first_ts = ordered[0][0]
    hop_counts: Counter[str] = Counter()

    for idx, (ts, _trace_id, root_hop) in enumerate(ordered, start=1):
        hop_counts[root_hop] += 1
        current_rate = idx / max(total_in_window, 1)
        overall_triggered = idx >= min_failures and current_rate >= rate_threshold
        single_hop_triggered = hop_counts[root_hop] >= single_hop_threshold
        if overall_triggered or single_hop_triggered:
            return round((ts - first_ts).total_seconds(), 2)
    return None


def detect_failure_spikes(
    traces: list[LinkedTrace],
    verdicts: list[FaultVerdict],
    window_sec: int = 60,
    min_failures: int = 4,
    rate_threshold: float = 0.40,
) -> list[SpikeAlert]:
    """Detect concentrated failure spikes within simulated time windows.

    A window triggers an alert when:
      - failed trace count >= `min_failures` AND failure_rate >= `rate_threshold`, OR
      - a single hop accounts for >= 3 failures in the window.

    Adjacent/overlapping alerts for the same `dominant_hop` are merged into a
    single consolidated SpikeAlert.
    """
    if not traces or not verdicts or window_sec <= 0:
        return []

    single_hop_threshold = 3
    verdicts_by_id = {v.trace_id: v for v in verdicts}

    dated_traces: list[tuple[datetime, str, str]] = []
    for trace in traces:
        verdict = verdicts_by_id.get(trace.trace_id)
        if verdict is None:
            continue
        ts = _trace_timestamp(trace)
        if ts is None:
            continue
        dated_traces.append((ts, trace.trace_id, verdict.root_hop))

    if not dated_traces:
        return []

    dated_traces.sort(key=lambda item: item[0])
    origin_ts = dated_traces[0][0]

    # Group into tumbling windows aligned to the batch start timestamp
    windows: dict[int, list[tuple[datetime, str, str]]] = {}
    for entry in dated_traces:
        elapsed = (entry[0] - origin_ts).total_seconds()
        bucket_idx = int(elapsed // window_sec)
        windows.setdefault(bucket_idx, []).append(entry)

    raw_alerts: list[dict[str, object]] = []
    for bucket_idx in sorted(windows):
        items = windows[bucket_idx]
        total_in_window = len(items)
        failed_items = [
            item for item in items if item[2] in _FAILED_ROOT_HOPS
        ]
        failure_count = len(failed_items)
        if failure_count == 0:
            continue

        failure_rate = failure_count / total_in_window
        hop_counts = Counter(item[2] for item in failed_items)
        dominant_hop, dominant_count = hop_counts.most_common(1)[0]

        triggered = (
            (failure_count >= min_failures and failure_rate >= rate_threshold)
            or dominant_count >= single_hop_threshold
        )
        if not triggered:
            continue

        lag_sec = _window_trigger_lag(
            failed_items=failed_items,
            min_failures=min_failures,
            rate_threshold=rate_threshold,
            total_in_window=total_in_window,
            single_hop_threshold=single_hop_threshold,
        )
        if lag_sec is None:
            continue

        win_start = origin_ts + timedelta(seconds=bucket_idx * window_sec)
        win_end = win_start + timedelta(seconds=window_sec)
        raw_alerts.append(
            {
                "window_start": win_start,
                "window_end": win_end,
                "dominant_hop": dominant_hop,
                "failure_count": failure_count,
                "total_in_window": total_in_window,
                "failure_rate": failure_rate,
                "detection_lag_sec": lag_sec,
                "affected_trace_ids": [item[1] for item in failed_items],
                "first_fail_ts": failed_items[0][0],
                "trigger_ts": failed_items[0][0] + timedelta(seconds=lag_sec),
                "bucket_idx": bucket_idx,
            }
        )

    if not raw_alerts:
        return []

    # Merge adjacent/overlapping windows with the same dominant_hop
    merged: list[dict[str, object]] = []
    for candidate in raw_alerts:
        if not merged:
            merged.append(candidate)
            continue
        prev = merged[-1]
        same_hop = prev["dominant_hop"] == candidate["dominant_hop"]
        adjacent = int(candidate["bucket_idx"]) <= int(prev["bucket_idx"]) + 1  # type: ignore[arg-type]
        if same_hop and adjacent:
            prev["window_end"] = candidate["window_end"]
            prev["bucket_idx"] = candidate["bucket_idx"]
            prev_ids = list(dict.fromkeys(list(prev["affected_trace_ids"]) + list(candidate["affected_trace_ids"])))  # type: ignore[arg-type]
            prev["affected_trace_ids"] = prev_ids
            prev["failure_count"] = int(prev["failure_count"]) + int(candidate["failure_count"])  # type: ignore[arg-type]
            prev["total_in_window"] = int(prev["total_in_window"]) + int(candidate["total_in_window"])  # type: ignore[arg-type]
            prev["failure_rate"] = float(prev["failure_count"]) / max(int(prev["total_in_window"]), 1)  # type: ignore[arg-type]
            # Keep the earliest detection lag (first alert fired on the spike)
            prev["detection_lag_sec"] = min(
                float(prev["detection_lag_sec"]),  # type: ignore[arg-type]
                float(candidate["detection_lag_sec"]),  # type: ignore[arg-type]
            )
        else:
            merged.append(candidate)

    alerts: list[SpikeAlert] = []
    for idx, entry in enumerate(merged, start=1):
        dominant_hop_str = str(entry["dominant_hop"])
        failure_count = int(entry["failure_count"])  # type: ignore[arg-type]
        total_in_window = int(entry["total_in_window"])  # type: ignore[arg-type]
        failure_rate = round(float(entry["failure_rate"]), 4)  # type: ignore[arg-type]
        lag_sec = round(float(entry["detection_lag_sec"]), 2)  # type: ignore[arg-type]
        severity = (
            "critical" if failure_rate >= 0.65 or failure_count >= 8 else "warning"
        )
        hop_label = _HOP_DISPLAY.get(dominant_hop_str, dominant_hop_str)
        start_dt = entry["window_start"]
        end_dt = entry["window_end"]
        assert isinstance(start_dt, datetime) and isinstance(end_dt, datetime)

        alerts.append(
            SpikeAlert(
                alert_id=f"spk-{idx:03d}-{dominant_hop_str}",
                window_start_utc=start_dt.isoformat(),
                window_end_utc=end_dt.isoformat(),
                dominant_hop=dominant_hop_str,  # type: ignore[arg-type]
                failure_count=failure_count,
                total_in_window=total_in_window,
                failure_rate=failure_rate,
                detection_lag_sec=lag_sec,
                severity=severity,  # type: ignore[arg-type]
                summary=(
                    f"{failure_count} of {total_in_window} payments failed "
                    f"({round(failure_rate * 100)}%) — dominated by {hop_label}."
                ),
                affected_trace_ids=list(entry["affected_trace_ids"]),  # type: ignore[arg-type]
            )
        )

    return alerts
