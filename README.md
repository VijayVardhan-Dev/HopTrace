# HopTrace

Multi-Hop Payment Failure Isolator (AIOps in FinTech) — **Phase 3 (Chaos Simulation & Hybrid Exact+Fuzzy Linking)**.

Payments traverse four hops in order:

```
checkout -> payment_gateway -> fraud_engine -> bank_api
```

## Status

- **Phase 1 (Done):** Monorepo scaffold, Pydantic v2 schemas, SQLite persistence, FastAPI wrapper, React/Vite/Tailwind v4 shell.
- **Phase 2 (Done):** Deterministic clean simulator (`generate_clean_batch`), PII masker & normalizer (`clean_and_normalize`), exact-ID `networkx` trace linker (`link_events_exact`), timeline builder, V1 fault detector, and wired FastAPI endpoints.
- **Phase 3 (Done):** Realistic chaos simulator (`generate_realistic_batch` with missing/mangled IDs, ±2–4.8s clock skew, bank retries, dropped-downstream ambiguity, and 4 scenario presets), two-stage hybrid exact+fuzzy linker (`rapidfuzz` + margin guardrails), clock-skew-resilient timeline & skew detection, calibrated V2 fault detector with honest `"uncertain"` verdicts, and pairwise `linking_precision` + `root_hop_accuracy` metrics in FastAPI.
- **Phase 4 (Next):** Evaluation benchmark harness (`benchmark.py`) and React dashboard UI.

## Repository Structure

```text
HopTrace/
├── backend/
│   ├── hoptrace/                 # Core logic (zero FastAPI imports)
│   │   ├── config.py             # Constants, hop order, fuzzy/verdict thresholds, SQLite path
│   │   ├── schemas.py            # Pydantic v2 models (NormalizedEvent, LinkedTrace, FaultVerdict, GroundTruthLabel)
│   │   ├── db.py                 # SQLite schema init/migration, CRUD, event_ground_truth, pandas DataFrame helpers
│   │   ├── simulator/
│   │   │   ├── generator.py      # Clean & realistic chaos multi-hop log generators + 4 scenario presets
│   │   │   └── cleaner.py        # UTC timestamp normalizer & deterministic PII masker
│   │   ├── engine/
│   │   │   ├── linker.py         # Exact-ID + two-stage hybrid exact/fuzzy networkx + rapidfuzz linker
│   │   │   ├── timeline.py       # Hop-order skew-resilient sorter + clock skew detector
│   │   │   └── fault_detector.py # V2 causal, retry-aware, uncertainty-calibrated root-hop isolator
│   │   └── evaluation/
│   │       └── benchmark.py      # Phase 4 placeholder
│   ├── api/
│   │   └── main.py               # Thin FastAPI HTTP wrapper + CORS + wired chaos/metrics routes
│   ├── tests/
│   │   ├── test_schemas_and_db.py
│   │   ├── test_api_health.py
│   │   ├── test_phase2_pipeline.py
│   │   └── test_phase3_chaos.py
│   ├── pyproject.toml
│   └── requirements.txt
└── frontend/                     # React + Vite (TypeScript) + Tailwind CSS v4 + lucide-react
    ├── vite.config.ts            # @tailwindcss/vite + /api proxy -> http://127.0.0.1:8000
    └── src/
        ├── index.css             # @import "tailwindcss";
        ├── types/hoptrace.ts     # TypeScript types (dashboard sync in Phase 4)
        ├── lib/api.ts            # Typed fetch client for all 5 backend endpoints
        └── App.tsx               # Minimal shell with live /api/health connection badge
```

## Verified Phase 3 Metrics

Sample run (`mode="realistic"`, `scenario="mixed"`, `num_payments=120`, `missing_id_rate=0.20`, `seed=42`):

| Metric | Value |
| --- | --- |
| Exact-only components | `138` (fractured by missing/mangled IDs) |
| Hybrid linked components | `120` (`exact: 102`, `mixed: 16`, `fuzzy: 2`) |
| Pairwise linking precision | `1.0000` (`533 / 533` pairs) |
| Failed root-hop accuracy | `1.0000` (`71 / 71`) |
| Overall accuracy (incl. healthy retries & `uncertain`) | `1.0000` (`120 / 120`) |
| Median triage time | `0.0283 ms` |

## Local Setup & Run Commands

### 1. Backend (FastAPI + SQLite)

From the repo root in **Windows PowerShell**:

```powershell
cd backend
py -3.12 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
pip install -r requirements.txt
uvicorn api.main:app --reload --host 127.0.0.1 --port 8000
```

> On macOS/Linux: use `python3 -m venv .venv && source .venv/bin/activate` before installing and running `uvicorn`.

Health check:

```powershell
curl.exe http://127.0.0.1:8000/api/health
```

Run the realistic chaos pipeline end-to-end:

```powershell
Invoke-RestMethod -Method Post -Uri http://127.0.0.1:8000/api/simulate -ContentType "application/json" -Body '{"mode":"realistic","scenario":"mixed","num_payments":120,"missing_id_rate":0.2,"seed":42,"reset":true}'
Invoke-RestMethod -Method Post -Uri http://127.0.0.1:8000/api/analyze
Invoke-RestMethod -Uri http://127.0.0.1:8000/api/traces
```

Available `scenario` presets: `mixed`, `bank_timeout_spike`, `fraud_false_positive`, `missing_id_cascade`.

Swagger UI is available at `http://127.0.0.1:8000/docs`.

### 2. Backend Tests (`pytest`)

From `backend/` (with `.venv` activated):

```powershell
pytest
```

Current suite: **21 tests** covering Phase 1 schemas/DB/architecture rules, Phase 2 clean happy-path regression (100% precision & accuracy + PII masking), and Phase 3 chaos simulation, hybrid exact+fuzzy linking, clock-skew detection, retry recovery, fuzzy margin guardrails, `"uncertain"` verdicts, all 4 scenario presets, and end-to-end FastAPI tests.

### 3. Frontend (React + Vite + Tailwind CSS v4)

Open a second terminal from the repo root:

```powershell
cd frontend
npm install
npm run dev
```

Visit `http://localhost:5173`. Vite proxies `/api/*` requests to `http://127.0.0.1:8000`, so the header badge turns green (`API Connected`) when FastAPI is running.

### 4. Production Frontend Build

From `frontend/`:

```powershell
npm run build
```

## API Endpoints

| Method | Path | Status | Notes |
| --- | --- | --- | --- |
| `GET` | `/api/health` | `200` | Returns `{ "status": "ok" }` |
| `POST` | `/api/simulate` | `200` | Accepts `mode` (`realistic`\|`clean`), `scenario`, `num_payments`, `missing_id_rate`, `seed`, `reset`; masks PII & persists events + ground truth |
| `POST` | `/api/analyze` | `200` / `400` | Runs hybrid `link_events` → `build_timeline` → `detect_root_hop`; returns `linking_precision`, `root_hop_accuracy`, `uncertain_count`, and `median_triage_time_ms` |
| `GET` | `/api/traces` | `200` | Returns summary `kpis` and traces joined with verdicts, ground truth, and events |
| `GET` | `/api/traces/{trace_id}` | `200` / `404` | Returns ordered `LinkedTrace` timeline, `FaultVerdict`, and optional `GroundTruthLabel` |

## Environment Variables

- `HOPTRACE_DB_PATH` — optional override for the SQLite file path (default: `backend/data/hoptrace.db`).
