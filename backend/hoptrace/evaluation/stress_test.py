"""Multi-seed stress-test harness for HopTrace (Phase 5).

Runnable as:
    python -m hoptrace.evaluation.stress_test

Runs `run_benchmark` across 10 unseen seeds at missing_id_rate=0.20 and 0.35
for both `mixed` and `bank_timeout_spike` scenarios, verifies spike detection
lag on `bank_timeout_spike`, prints a clean summary table, and writes
`latest_stress_report.json` alongside this module.
"""

from __future__ import annotations

import json
import statistics
from pathlib import Path
from typing import Any

from hoptrace.engine.fault_detector import detect_root_hop
from hoptrace.engine.linker import link_events
from hoptrace.engine.spike_detector import detect_failure_spikes
from hoptrace.engine.timeline import build_timeline
from hoptrace.evaluation.benchmark import run_benchmark
from hoptrace.simulator.cleaner import clean_and_normalize
from hoptrace.simulator.generator import generate_realistic_batch

DEFAULT_SEEDS: tuple[int, ...] = (
    101,
    202,
    303,
    404,
    505,
    606,
    707,
    808,
    909,
    1010,
)
REPORT_PATH: Path = Path(__file__).resolve().parent / "latest_stress_report.json"


def _agg(values: list[float]) -> dict[str, float]:
    return {
        "min": round(min(values), 4),
        "mean": round(statistics.mean(values), 4),
        "max": round(max(values), 4),
    }


def run_stress_suite(
    seeds: tuple[int, ...] = DEFAULT_SEEDS,
    num_payments: int = 120,
) -> dict[str, Any]:
    """Execute the multi-seed stress suite and return structured metrics."""
    configs: list[tuple[str, float]] = [
        ("mixed", 0.20),
        ("mixed", 0.35),
        ("bank_timeout_spike", 0.20),
        ("bank_timeout_spike", 0.35),
    ]

    groups: list[dict[str, Any]] = []
    all_spike_lags: list[float] = []

    for scenario, missing_rate in configs:
        accuracies: list[float] = []
        precisions: list[float] = []
        triage_ms: list[float] = []
        spike_lags: list[float] = []
        per_seed: list[dict[str, Any]] = []

        for seed in seeds:
            report = run_benchmark(
                num_payments=num_payments,
                missing_id_rate=missing_rate,
                seed=seed,
                scenario=scenario,
            )
            acc = float(report["root_hop_accuracy"])
            prec = float(report["linking_precision"])
            tri = float(report["median_triage_time_ms"])
            accuracies.append(acc)
            precisions.append(prec)
            triage_ms.append(tri)

            max_lag: float | None = None
            bank_alerts = 0
            if scenario == "bank_timeout_spike":
                raw, _labels, _truth = generate_realistic_batch(
                    num_payments=num_payments,
                    missing_id_rate=missing_rate,
                    seed=seed,
                    scenario=scenario,
                )
                events = clean_and_normalize(raw)
                traces = [build_timeline(t) for t in link_events(events)]
                verdicts = [detect_root_hop(t) for t in traces]
                alerts = detect_failure_spikes(traces, verdicts)
                bank_spike_alerts = [
                    a for a in alerts if a.dominant_hop == "bank_api"
                ]
                bank_alerts = len(bank_spike_alerts)
                if bank_spike_alerts:
                    max_lag = max(a.detection_lag_sec for a in bank_spike_alerts)
                    spike_lags.append(max_lag)
                    all_spike_lags.append(max_lag)

            per_seed.append(
                {
                    "seed": seed,
                    "root_hop_accuracy": acc,
                    "linking_precision": prec,
                    "median_triage_time_ms": tri,
                    "fuzzy_recovered_count": report["hoptrace"]["fuzzy_recovered_count"],
                    "uncertain_count": report["uncertain_count"],
                    "bank_spike_alerts": bank_alerts if scenario == "bank_timeout_spike" else None,
                    "max_spike_detection_lag_sec": max_lag,
                }
            )

        summary: dict[str, Any] = {
            "scenario": scenario,
            "missing_id_rate": missing_rate,
            "num_seeds": len(seeds),
            "root_hop_accuracy": _agg(accuracies),
            "linking_precision": _agg(precisions),
            "median_triage_time_ms": _agg(triage_ms),
            "max_spike_detection_lag_sec": _agg(spike_lags) if spike_lags else None,
            "targets_met": {
                "root_hop_accuracy_ge_0_85": min(accuracies) >= 0.85,
                "linking_precision_ge_0_95": min(precisions) >= 0.95,
                "median_triage_lt_30000_ms": max(triage_ms) < 30_000.0,
                "spike_lag_lt_120_s": (
                    (max(spike_lags) < 120.0 and len(spike_lags) == len(seeds))
                    if scenario == "bank_timeout_spike"
                    else None
                ),
            },
            "per_seed": per_seed,
        }
        groups.append(summary)

    overall_targets_met = all(
        all(val for val in g["targets_met"].values() if val is not None)
        for g in groups
    )

    return {
        "seeds": list(seeds),
        "num_payments_per_run": num_payments,
        "overall_targets_met": overall_targets_met,
        "overall_max_spike_lag_sec": round(max(all_spike_lags), 2) if all_spike_lags else None,
        "groups": groups,
    }


def _print_summary_table(report: dict[str, Any]) -> None:
    print("\nHopTrace Phase 5 Multi-Seed Stress Report")
    print(f"Seeds ({len(report['seeds'])}): {report['seeds']}")
    print(f"Payments per run: {report['num_payments_per_run']}\n")
    header = (
        f"{'Scenario':<20} {'MissID':>6}  "
        f"{'Accuracy (min/mean/max)':<24}  "
        f"{'Precision (min/mean/max)':<24}  "
        f"{'Triage ms (mean/max)':<20}  "
        f"{'Max Lag (s)':>11}"
    )
    print(header)
    print("-" * len(header))
    for g in report["groups"]:
        acc = g["root_hop_accuracy"]
        prec = g["linking_precision"]
        tri = g["median_triage_time_ms"]
        lag = g["max_spike_detection_lag_sec"]
        lag_str = f"{lag['max']:.2f}" if lag else "—"
        print(
            f"{g['scenario']:<20} {g['missing_id_rate']:>6.2f}  "
            f"{acc['min']:.3f} / {acc['mean']:.3f} / {acc['max']:.3f}     "
            f"{prec['min']:.3f} / {prec['mean']:.3f} / {prec['max']:.3f}     "
            f"{tri['mean']:.4f} / {tri['max']:.4f}      "
            f"{lag_str:>11}"
        )
    print(f"\nOverall targets met: {report['overall_targets_met']}")
    print(f"Saved report: {REPORT_PATH}\n")


def main() -> None:
    report = run_stress_suite()
    REPORT_PATH.write_text(json.dumps(report, indent=2), encoding="utf-8")
    _print_summary_table(report)


if __name__ == "__main__":
    main()
