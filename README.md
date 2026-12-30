# HopTrace

Multi-Hop Payment Failure Isolator (AIOps in FinTech) — **Phase 2 (Deterministic Happy-Path Pipeline)**.

Payments traverse four hops in order:

```
checkout -> payment_gateway -> fraud_engine -> bank_api
```

## Status

- **Phase 1 (Done):** Monorepo scaffold, Pydantic v2 schemas, SQLite persistence, FastAPI wrapper, React/Vite/Tailwind v4 shell.
- **Phase 2 (Done):** Deterministic simulator (`generate_clean_batch`), PII masker & normalizer (`clean_and_normalize`), exact-ID `networkx` trace linker (`link_events_exact`), chronological timeline builder (`build_timeline`), V1 causal rule-based fault detector (`detect_root_hop`), and wired FastAPI endpoints.
- **Phase 3 (Next):** Missing correlation IDs, clock skew, `rapidfuzz` fuzzy linking, and evaluation benchmarking.
- **Phase 4 (Next):** React dashboard UI with KPIs, trace table, and hop timeline visualization.

## Repository Structure

```text
HopTrace/
├── backend/
│   ├── hoptrace/                 # Core logic (zero FastAPI imports)
│   │   ├── config.py             # Constants, hop order, thresholds, SQLite path
│   │   ├── schemas.py            # Pydantic v2 models (NormalizedEvent, LinkedTrace, FaultVerdict, GroundTruthLabel)
│   │   ├── db.py                 # SQLite schema init, CRUD, pandas DataFrame helpers
│   │   ├── simulator/
│   │   │   ├── generator.py      # Deterministic balanced multi-hop log generator + ground truth
│   │   │   └── cleaner.py        # UTC timestamp normalizer & deterministic PII masker
│   │   ├── engine/
│   │   │   ├── linker.py         # Exact-ID networkx connected-component trace linker
│   │   │   ├── timeline.py       # Chronological sorter with canonical hop tie-breaker
│   │   │   └── fault_detector.py # V1 causal rule-based root-hop isolator + triage timing
│   │   └── evaluation/
│   │       └── benchmark.py      # Phase 3 placeholder
│   ├── api/
│   │   └── main.py               # Thin FastAPI HTTP wrapper + CORS + wired pipeline routes
│   ├── tests/
│   │   ├── test_schemas_and_db.py
│   │   ├── test_api_health.py
│   │   └── test_phase2_pipeline.py
│   ├── pyproject.toml
│   └── requirements.txt
└── frontend/                     # React + Vite (TypeScript) + Tailwind CSS v4 + lucide-react
    ├── vite.config.ts            # @tailwindcss/vite + /api proxy -> http://127.0.0.1:8000
    └── src/
        ├── index.css             # @import "tailwindcss";
        ├── types/hoptrace.ts     # Mirrors backend Pydantic schemas & API responses
        ├── lib/api.ts            # Typed fetch client for all 5 backend endpoints
        └── App.tsx               # Minimal shell with live /api/health connection badge
```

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

Run the happy-path pipeline end-to-end:

```powershell
Invoke-RestMethod -Method Post -Uri http://127.0.0.1:8000/api/simulate -ContentType "application/json" -Body '{"num_payments":50,"seed":42,"reset":true}'
Invoke-RestMethod -Method Post -Uri http://127.0.0.1:8000/api/analyze
Invoke-RestMethod -Uri http://127.0.0.1:8000/api/traces
```

Swagger UI is available at `http://127.0.0.1:8000/docs`.

### 2. Backend Tests (`pytest`)

From `backend/` (with `.venv` activated):

```powershell
pytest
```

Current Phase 2 suite: **12 tests** verifying schema validation, SQLite round-trips, zero `fastapi` imports in `hoptrace/`, PII stripping (cards, emails, phones), timeline ordering, 100% exact linking precision & 100% root-hop accuracy on 50 payments (including cascading `fraud_engine` and `bank_api` failures), and the full FastAPI pipeline.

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
| `POST` | `/api/simulate` | `200` | Generates clean batch (`num_payments`, `seed`, `reset`), masks PII, persists events + ground truth |
| `POST` | `/api/analyze` | `200` / `400` | Runs exact linking, timeline sorting, and V1 fault detection; returns summary metrics & accuracy |
| `GET` | `/api/traces` | `200` | Returns summary `kpis` and traces joined with verdicts, ground truth, and events |
| `GET` | `/api/traces/{trace_id}` | `200` / `404` | Returns ordered `LinkedTrace` timeline, `FaultVerdict`, and optional `GroundTruthLabel` |

## Environment Variables

- `HOPTRACE_DB_PATH` — optional override for the SQLite file path (default: `backend/data/hoptrace.db`).
