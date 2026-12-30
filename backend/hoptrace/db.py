"""SQLite persistence layer for HopTrace domain models."""

from __future__ import annotations

import json
import sqlite3
from collections.abc import Sequence
from contextlib import contextmanager
from pathlib import Path
from typing import Iterator

import pandas as pd

from hoptrace.config import DEFAULT_DB_PATH
from hoptrace.schemas import (
    FaultVerdict,
    GroundTruthLabel,
    LinkedTrace,
    NormalizedEvent,
)

SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS normalized_events (
    event_id TEXT PRIMARY KEY,
    hop TEXT NOT NULL CHECK (hop IN ('checkout', 'payment_gateway', 'fraud_engine', 'bank_api')),
    timestamp_utc TEXT NOT NULL,
    amount REAL NOT NULL,
    currency TEXT NOT NULL,
    merchant_id TEXT NOT NULL,
    masked_customer_ref TEXT NOT NULL,
    order_id TEXT,
    gateway_txn_id TEXT,
    fraud_ref_id TEXT,
    bank_rrn TEXT,
    status TEXT NOT NULL CHECK (status IN ('success', 'failed', 'timeout', 'pending')),
    error_code TEXT,
    error_message TEXT,
    latency_ms INTEGER NOT NULL,
    raw_log_ref TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_events_hop_ts
    ON normalized_events (hop, timestamp_utc);
CREATE INDEX IF NOT EXISTS idx_events_order_id
    ON normalized_events (order_id);
CREATE INDEX IF NOT EXISTS idx_events_gateway_txn_id
    ON normalized_events (gateway_txn_id);
CREATE INDEX IF NOT EXISTS idx_events_fraud_ref_id
    ON normalized_events (fraud_ref_id);
CREATE INDEX IF NOT EXISTS idx_events_bank_rrn
    ON normalized_events (bank_rrn);

CREATE TABLE IF NOT EXISTS linked_traces (
    trace_id TEXT PRIMARY KEY,
    event_ids_json TEXT NOT NULL,
    link_method TEXT NOT NULL CHECK (link_method IN ('exact', 'fuzzy', 'mixed')),
    link_confidence REAL NOT NULL CHECK (link_confidence >= 0.0 AND link_confidence <= 1.0)
);

CREATE TABLE IF NOT EXISTS fault_verdicts (
    trace_id TEXT PRIMARY KEY,
    root_hop TEXT NOT NULL CHECK (root_hop IN ('checkout', 'payment_gateway', 'fraud_engine', 'bank_api', 'none', 'uncertain')),
    confidence REAL NOT NULL CHECK (confidence >= 0.0 AND confidence <= 1.0),
    reason TEXT NOT NULL,
    evidence_json TEXT NOT NULL,
    triage_time_ms REAL NOT NULL CHECK (triage_time_ms >= 0.0)
);

CREATE TABLE IF NOT EXISTS ground_truth_labels (
    trace_id TEXT PRIMARY KEY,
    true_root_hop TEXT NOT NULL CHECK (true_root_hop IN ('checkout', 'payment_gateway', 'fraud_engine', 'bank_api', 'none', 'uncertain')),
    scenario_name TEXT NOT NULL,
    payment_id TEXT
);

CREATE TABLE IF NOT EXISTS event_ground_truth (
    event_id TEXT PRIMARY KEY,
    payment_id TEXT NOT NULL
);
"""


def _resolve_db_path(db_path: Path | str | None) -> Path:
    return Path(db_path) if db_path is not None else DEFAULT_DB_PATH


@contextmanager
def get_connection(db_path: Path | str | None = None) -> Iterator[sqlite3.Connection]:
    """Open a configured SQLite connection and commit/rollback cleanly."""
    resolved = _resolve_db_path(db_path)
    resolved.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(resolved))
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_db(db_path: Path | str | None = None) -> Path:
    """Create all HopTrace SQLite tables and indexes idempotently."""
    resolved = _resolve_db_path(db_path)
    with get_connection(resolved) as conn:
        conn.executescript(SCHEMA_SQL)
        # Upgrade Phase 1 fault_verdicts CHECK constraint if 'none' is missing.
        row = conn.execute(
            "SELECT sql FROM sqlite_master WHERE type='table' AND name='fault_verdicts'"
        ).fetchone()
        if row is not None and "'none'" not in (row["sql"] or ""):
            conn.executescript(
                """
                ALTER TABLE fault_verdicts RENAME TO fault_verdicts_legacy;
                CREATE TABLE fault_verdicts (
                    trace_id TEXT PRIMARY KEY,
                    root_hop TEXT NOT NULL CHECK (root_hop IN ('checkout', 'payment_gateway', 'fraud_engine', 'bank_api', 'none', 'uncertain')),
                    confidence REAL NOT NULL CHECK (confidence >= 0.0 AND confidence <= 1.0),
                    reason TEXT NOT NULL,
                    evidence_json TEXT NOT NULL,
                    triage_time_ms REAL NOT NULL CHECK (triage_time_ms >= 0.0)
                );
                INSERT INTO fault_verdicts
                    SELECT trace_id, root_hop, confidence, reason, evidence_json, triage_time_ms
                    FROM fault_verdicts_legacy;
                DROP TABLE fault_verdicts_legacy;
                """
            )
        # Upgrade Phase 1/2 ground_truth_labels to add 'uncertain' and payment_id column.
        gt_row = conn.execute(
            "SELECT sql FROM sqlite_master WHERE type='table' AND name='ground_truth_labels'"
        ).fetchone()
        if gt_row is not None and (
            "'uncertain'" not in (gt_row["sql"] or "")
            or "payment_id" not in (gt_row["sql"] or "")
        ):
            conn.executescript(
                """
                ALTER TABLE ground_truth_labels RENAME TO ground_truth_labels_legacy;
                CREATE TABLE ground_truth_labels (
                    trace_id TEXT PRIMARY KEY,
                    true_root_hop TEXT NOT NULL CHECK (true_root_hop IN ('checkout', 'payment_gateway', 'fraud_engine', 'bank_api', 'none', 'uncertain')),
                    scenario_name TEXT NOT NULL,
                    payment_id TEXT
                );
                INSERT INTO ground_truth_labels (trace_id, true_root_hop, scenario_name, payment_id)
                    SELECT trace_id, true_root_hop, scenario_name, NULL
                    FROM ground_truth_labels_legacy;
                DROP TABLE ground_truth_labels_legacy;
                """
            )
    return resolved


def clear_all_tables(db_path: Path | str | None = None) -> None:
    """Delete all rows from all HopTrace tables."""
    with get_connection(db_path) as conn:
        conn.execute("DELETE FROM fault_verdicts;")
        conn.execute("DELETE FROM ground_truth_labels;")
        conn.execute("DELETE FROM event_ground_truth;")
        conn.execute("DELETE FROM linked_traces;")
        conn.execute("DELETE FROM normalized_events;")


def _event_to_row(event: NormalizedEvent) -> tuple[object, ...]:
    return (
        event.event_id,
        event.hop,
        event.timestamp_utc.isoformat(),
        event.amount,
        event.currency,
        event.merchant_id,
        event.masked_customer_ref,
        event.correlation_ids.get("order_id"),
        event.correlation_ids.get("gateway_txn_id"),
        event.correlation_ids.get("fraud_ref_id"),
        event.correlation_ids.get("bank_rrn"),
        event.status,
        event.error_code,
        event.error_message,
        event.latency_ms,
        event.raw_log_ref,
    )


def _row_to_event(row: sqlite3.Row) -> NormalizedEvent:
    return NormalizedEvent(
        event_id=row["event_id"],
        hop=row["hop"],
        timestamp_utc=row["timestamp_utc"],
        amount=row["amount"],
        currency=row["currency"],
        merchant_id=row["merchant_id"],
        masked_customer_ref=row["masked_customer_ref"],
        correlation_ids={
            "order_id": row["order_id"],
            "gateway_txn_id": row["gateway_txn_id"],
            "fraud_ref_id": row["fraud_ref_id"],
            "bank_rrn": row["bank_rrn"],
        },
        status=row["status"],
        error_code=row["error_code"],
        error_message=row["error_message"],
        latency_ms=row["latency_ms"],
        raw_log_ref=row["raw_log_ref"],
    )


def insert_events(
    events: Sequence[NormalizedEvent], db_path: Path | str | None = None
) -> int:
    """Insert or replace multiple NormalizedEvent records."""
    if not events:
        return 0
    sql = """
        INSERT OR REPLACE INTO normalized_events (
            event_id, hop, timestamp_utc, amount, currency,
            merchant_id, masked_customer_ref,
            order_id, gateway_txn_id, fraud_ref_id, bank_rrn,
            status, error_code, error_message, latency_ms, raw_log_ref
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    """
    with get_connection(db_path) as conn:
        conn.executemany(sql, [_event_to_row(e) for e in events])
    return len(events)


def insert_event(event: NormalizedEvent, db_path: Path | str | None = None) -> None:
    """Insert or replace a single NormalizedEvent record."""
    insert_events([event], db_path=db_path)


def get_events(
    db_path: Path | str | None = None,
    hop: str | None = None,
) -> list[NormalizedEvent]:
    """Fetch NormalizedEvent records ordered by timestamp_utc ascending."""
    with get_connection(db_path) as conn:
        if hop is not None:
            rows = conn.execute(
                "SELECT * FROM normalized_events WHERE hop = ? ORDER BY timestamp_utc ASC",
                (hop,),
            ).fetchall()
        else:
            rows = conn.execute(
                "SELECT * FROM normalized_events ORDER BY timestamp_utc ASC"
            ).fetchall()
    return [_row_to_event(r) for r in rows]


def _fetch_events_by_ids(
    conn: sqlite3.Connection, event_ids: Sequence[str]
) -> list[NormalizedEvent]:
    if not event_ids:
        return []
    placeholders = ",".join("?" for _ in event_ids)
    rows = conn.execute(
        f"SELECT * FROM normalized_events WHERE event_id IN ({placeholders})",
        list(event_ids),
    ).fetchall()
    by_id = {row["event_id"]: _row_to_event(row) for row in rows}
    return [by_id[eid] for eid in event_ids if eid in by_id]


def insert_linked_traces(
    traces: Sequence[LinkedTrace], db_path: Path | str | None = None
) -> int:
    """Insert or replace LinkedTrace records and their contained events atomically."""
    if not traces:
        return 0
    event_sql = """
        INSERT OR REPLACE INTO normalized_events (
            event_id, hop, timestamp_utc, amount, currency,
            merchant_id, masked_customer_ref,
            order_id, gateway_txn_id, fraud_ref_id, bank_rrn,
            status, error_code, error_message, latency_ms, raw_log_ref
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    """
    trace_sql = """
        INSERT OR REPLACE INTO linked_traces (
            trace_id, event_ids_json, link_method, link_confidence
        ) VALUES (?, ?, ?, ?)
    """
    with get_connection(db_path) as conn:
        event_rows = [
            _event_to_row(event) for trace in traces for event in trace.events
        ]
        if event_rows:
            conn.executemany(event_sql, event_rows)
        trace_rows = [
            (
                trace.trace_id,
                json.dumps([e.event_id for e in trace.events]),
                trace.link_method,
                trace.link_confidence,
            )
            for trace in traces
        ]
        conn.executemany(trace_sql, trace_rows)
    return len(traces)


def insert_linked_trace(trace: LinkedTrace, db_path: Path | str | None = None) -> None:
    """Insert or replace a single LinkedTrace record."""
    insert_linked_traces([trace], db_path=db_path)


def get_linked_trace(
    trace_id: str, db_path: Path | str | None = None
) -> LinkedTrace | None:
    """Fetch a single LinkedTrace by trace_id with its resolved events."""
    with get_connection(db_path) as conn:
        row = conn.execute(
            "SELECT * FROM linked_traces WHERE trace_id = ?", (trace_id,)
        ).fetchone()
        if row is None:
            return None
        event_ids: list[str] = json.loads(row["event_ids_json"])
        events = _fetch_events_by_ids(conn, event_ids)
    return LinkedTrace(
        trace_id=row["trace_id"],
        events=events,
        link_method=row["link_method"],
        link_confidence=row["link_confidence"],
    )


def get_linked_traces(db_path: Path | str | None = None) -> list[LinkedTrace]:
    """Fetch all LinkedTrace records with their resolved events."""
    with get_connection(db_path) as conn:
        rows = conn.execute(
            "SELECT * FROM linked_traces ORDER BY trace_id ASC"
        ).fetchall()
        if not rows:
            return []
        all_event_rows = conn.execute("SELECT * FROM normalized_events").fetchall()
        by_id = {row["event_id"]: _row_to_event(row) for row in all_event_rows}

    traces: list[LinkedTrace] = []
    for row in rows:
        event_ids: list[str] = json.loads(row["event_ids_json"])
        events = [by_id[eid] for eid in event_ids if eid in by_id]
        traces.append(
            LinkedTrace(
                trace_id=row["trace_id"],
                events=events,
                link_method=row["link_method"],
                link_confidence=row["link_confidence"],
            )
        )
    return traces


def insert_fault_verdicts(
    verdicts: Sequence[FaultVerdict], db_path: Path | str | None = None
) -> int:
    """Insert or replace multiple FaultVerdict records."""
    if not verdicts:
        return 0
    sql = """
        INSERT OR REPLACE INTO fault_verdicts (
            trace_id, root_hop, confidence, reason, evidence_json, triage_time_ms
        ) VALUES (?, ?, ?, ?, ?, ?)
    """
    rows = [
        (
            v.trace_id,
            v.root_hop,
            v.confidence,
            v.reason,
            json.dumps(v.evidence),
            v.triage_time_ms,
        )
        for v in verdicts
    ]
    with get_connection(db_path) as conn:
        conn.executemany(sql, rows)
    return len(verdicts)


def insert_fault_verdict(
    verdict: FaultVerdict, db_path: Path | str | None = None
) -> None:
    """Insert or replace a single FaultVerdict record."""
    insert_fault_verdicts([verdict], db_path=db_path)


def _row_to_verdict(row: sqlite3.Row) -> FaultVerdict:
    return FaultVerdict(
        trace_id=row["trace_id"],
        root_hop=row["root_hop"],
        confidence=row["confidence"],
        reason=row["reason"],
        evidence=json.loads(row["evidence_json"]),
        triage_time_ms=row["triage_time_ms"],
    )


def get_fault_verdict(
    trace_id: str, db_path: Path | str | None = None
) -> FaultVerdict | None:
    """Fetch a single FaultVerdict by trace_id."""
    with get_connection(db_path) as conn:
        row = conn.execute(
            "SELECT * FROM fault_verdicts WHERE trace_id = ?", (trace_id,)
        ).fetchone()
    return _row_to_verdict(row) if row is not None else None


def get_fault_verdicts(db_path: Path | str | None = None) -> list[FaultVerdict]:
    """Fetch all FaultVerdict records."""
    with get_connection(db_path) as conn:
        rows = conn.execute(
            "SELECT * FROM fault_verdicts ORDER BY trace_id ASC"
        ).fetchall()
    return [_row_to_verdict(r) for r in rows]


def insert_ground_truth_labels(
    labels: Sequence[GroundTruthLabel], db_path: Path | str | None = None
) -> int:
    """Insert or replace multiple GroundTruthLabel records."""
    if not labels:
        return 0
    sql = """
        INSERT OR REPLACE INTO ground_truth_labels (
            trace_id, true_root_hop, scenario_name, payment_id
        ) VALUES (?, ?, ?, ?)
    """
    rows = [
        (lbl.trace_id, lbl.true_root_hop, lbl.scenario_name, lbl.payment_id)
        for lbl in labels
    ]
    with get_connection(db_path) as conn:
        conn.executemany(sql, rows)
    return len(labels)


def insert_event_ground_truth(
    mapping: dict[str, str], db_path: Path | str | None = None
) -> int:
    """Persist event_id -> true payment_id mapping for linking-precision checks."""
    if not mapping:
        return 0
    sql = """
        INSERT OR REPLACE INTO event_ground_truth (event_id, payment_id)
        VALUES (?, ?)
    """
    rows = list(mapping.items())
    with get_connection(db_path) as conn:
        conn.executemany(sql, rows)
    return len(rows)


def get_event_ground_truth(db_path: Path | str | None = None) -> dict[str, str]:
    """Return event_id -> true payment_id mapping."""
    with get_connection(db_path) as conn:
        rows = conn.execute(
            "SELECT event_id, payment_id FROM event_ground_truth"
        ).fetchall()
    return {row["event_id"]: row["payment_id"] for row in rows}


def insert_ground_truth_label(
    label: GroundTruthLabel, db_path: Path | str | None = None
) -> None:
    """Insert or replace a single GroundTruthLabel record."""
    insert_ground_truth_labels([label], db_path=db_path)


def _row_to_label(row: sqlite3.Row) -> GroundTruthLabel:
    return GroundTruthLabel(
        trace_id=row["trace_id"],
        true_root_hop=row["true_root_hop"],
        scenario_name=row["scenario_name"],
        payment_id=row["payment_id"],
    )


def get_ground_truth_label(
    trace_id: str, db_path: Path | str | None = None
) -> GroundTruthLabel | None:
    """Fetch a single GroundTruthLabel by trace_id."""
    with get_connection(db_path) as conn:
        row = conn.execute(
            "SELECT * FROM ground_truth_labels WHERE trace_id = ?", (trace_id,)
        ).fetchone()
    return _row_to_label(row) if row is not None else None


def get_ground_truth_labels(
    db_path: Path | str | None = None,
) -> list[GroundTruthLabel]:
    """Fetch all GroundTruthLabel records."""
    with get_connection(db_path) as conn:
        rows = conn.execute(
            "SELECT * FROM ground_truth_labels ORDER BY trace_id ASC"
        ).fetchall()
    return [_row_to_label(r) for r in rows]


# --- pandas DataFrame helpers ---


def _read_table_df(table: str, db_path: Path | str | None = None) -> pd.DataFrame:
    with get_connection(db_path) as conn:
        return pd.read_sql_query(f"SELECT * FROM {table}", conn)


def get_events_df(db_path: Path | str | None = None) -> pd.DataFrame:
    """Return normalized_events table as a pandas DataFrame."""
    return _read_table_df("normalized_events", db_path=db_path)


def get_linked_traces_df(db_path: Path | str | None = None) -> pd.DataFrame:
    """Return linked_traces table as a pandas DataFrame."""
    return _read_table_df("linked_traces", db_path=db_path)


def get_fault_verdicts_df(db_path: Path | str | None = None) -> pd.DataFrame:
    """Return fault_verdicts table as a pandas DataFrame."""
    return _read_table_df("fault_verdicts", db_path=db_path)


def get_ground_truth_labels_df(db_path: Path | str | None = None) -> pd.DataFrame:
    """Return ground_truth_labels table as a pandas DataFrame."""
    return _read_table_df("ground_truth_labels", db_path=db_path)
