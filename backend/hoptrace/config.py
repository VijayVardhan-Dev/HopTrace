"""Central configuration and domain constants for HopTrace."""

from __future__ import annotations

import os
from pathlib import Path
from typing import Final

# Directory layout
HOPTRACE_PKG_DIR: Final[Path] = Path(__file__).resolve().parent
BACKEND_DIR: Final[Path] = HOPTRACE_PKG_DIR.parent
DATA_DIR: Final[Path] = BACKEND_DIR / "data"

# SQLite database path (overridable via HOPTRACE_DB_PATH environment variable)
DEFAULT_DB_PATH: Final[Path] = Path(
    os.getenv("HOPTRACE_DB_PATH", str(DATA_DIR / "hoptrace.db"))
)

# Canonical ordered payment hops
HOP_ORDER: Final[tuple[str, ...]] = (
    "checkout",
    "payment_gateway",
    "fraud_engine",
    "bank_api",
)

CORRELATION_ID_KEYS: Final[tuple[str, ...]] = (
    "order_id",
    "gateway_txn_id",
    "fraud_ref_id",
    "bank_rrn",
)

# Confidence thresholds (used by linker and fault detector in Phase 2+)
FUZZY_LINK_MIN_CONFIDENCE: Final[float] = 0.72
EXACT_LINK_CONFIDENCE: Final[float] = 1.0
FAULT_VERDICT_MIN_CONFIDENCE: Final[float] = 0.65
UNCERTAIN_CONFIDENCE_CEILING: Final[float] = 0.50

# Matching window defaults
DEFAULT_LINK_WINDOW_SECONDS: Final[int] = 180
