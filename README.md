# HopTrace

Multi-Hop Payment Failure Isolator (AIOps in FinTech) — **Phase 4 (Benchmark Harness & Apple-Style Dashboard)**.

Payments traverse four hops in order:

```
checkout -> payment_gateway -> fraud_engine -> bank_api
```

## Status

- **Phase 1 (Done):** Monorepo scaffold, Pydantic v2 schemas, SQLite persistence, FastAPI wrapper, React/Vite/Tailwind v4 shell.
- **Phase 2 (Done):** Deterministic clean simulator (`generate_clean_batch`), PII masker & normalizer (`clean_and_normalize`), exact-ID `networkx` trace linker (`link_events_exact`), timeline builder, V1 fault detector, and wired FastAPI endpoints.
- **Phase 3 (Done):** Realistic chaos simulator (`generate_realistic_batch` with missing/mangled IDs, ±2–4.8s clock skew, bank retries, dropped-downstream ambiguity, and 4 scenario presets), two-stage hybrid exact+fuzzy linker (`rapidfuzz` + margin guardrails), clock-skew-resilient timeline & skew detection, calibrated V2 fault detector with honest `"uncertain"` verdicts, and pairwise `linking_precision` + `root_hop_accuracy` metrics.
- **Phase 4 (Done):** Automated benchmark harness (`HopTrace` vs. explicitly modeled `Manual Log Search` baseline), `GET /api/benchmark`, enriched `GET /api/traces` & `GET /api/traces/{trace_id}`, and the complete Apple.com-inspired React + TypeScript + Tailwind CSS v4 + Recharts dashboard.
- **Phase 5 (Next):** Multi-seed stress testing & spike-alert background workers.

## Repository Structure

```text
HopTrace/
├── backend/
│   ├── hoptrace/                     # Core logic (zero FastAPI imports)
│   │   ├── config.py                 # Constants, hop order, fuzzy/verdict thresholds, SQLite path
│   │   ├── schemas.py                # Pydantic v2 models
│   │   ├── db.py                     # SQLite schema init/migration, CRUD, event_ground_truth, DataFrame helpers
│   │   ├── simulator/
│   │   │   ├── generator.py          # Clean & realistic chaos generators + 4 scenario presets
│   │   │   └── cleaner.py            # UTC timestamp normalizer & deterministic PII masker
│   │   ├── engine/
│   │   │   ├── linker.py             # Exact-ID + two-stage hybrid exact/fuzzy networkx + rapidfuzz linker
│   │   │   ├── timeline.py           # Hop-order skew-resilient sorter + clock skew detector
│   │   │   └── fault_detector.py     # V2 causal, retry-aware, uncertainty-calibrated root-hop isolator
│   │   └── evaluation/
│   │       └── benchmark.py          # HopTrace vs. Manual Log Search baseline benchmark
│   ├── api/
│   │   └── main.py                   # Thin FastAPI HTTP wrapper + CORS + benchmark & dashboard routes
│   ├── tests/
│   │   ├── test_schemas_and_db.py
│   │   ├── test_api_health.py
│   │   ├── test_phase2_pipeline.py
│   │   ├── test_phase3_chaos.py
│   │   └── test_phase4_benchmark.py
│   ├── pyproject.toml
│   └── requirements.txt
└── frontend/                         # React + Vite (TypeScript) + Tailwind CSS v4 + Recharts + lucide-react
    ├── vite.config.ts                # @tailwindcss/vite + /api proxy -> http://127.0.0.1:8000
    └── src/
        ├── index.css                 # @import "tailwindcss"; + Apple system font stack
        ├── types/hoptrace.ts         # TypeScript interfaces mirroring backend DTOs
        ├── lib/
        │   ├── api.ts                # Typed fetch client for all 6 backend endpoints
        │   └── format.ts             # Shared formatting & status pill helpers
        ├── components/
        │   ├── Header.tsx            # Frosted sticky bar, scenario/missing-ID controls, Run & Benchmark CTAs
        │   ├── KpiStrip.tsx          # 4 hero KPI cards (tabular-nums)
        │   ├── AnalyticsCharts.tsx   # Recharts Failure Timeline + clickable Root-Hop Attribution bars
        │   ├── TraceTable.tsx        # Segmented filters, search, keyboard-navigable rows
        │   ├── TraceInspector.tsx    # Slide-over drawer with 4-hop waterfall, skew/retry badges, evidence
        │   └── BenchmarkModal.tsx    # Side-by-side HopTrace vs. Manual Search modal + assumptions
        └── App.tsx                   # Dashboard orchestration, empty-state CTA, keyboard shortcuts
```

## Verified Benchmark Summary

Sample run (`scenario="mixed"`, `num_payments=120`, `missing_id_rate=0.20`, `seed=42`):

| Metric | HopTrace *(Verified Runtime)* | Manual Log Search *(Modeled Estimate)* |
| --- | --- | --- |
| Root-Hop Accuracy (failed payments) | `100.0%` (`71 / 71`) | `81.7%` |
| Linking Precision / Exact-ID Recall | `100.0%` (`18` fuzzy-recovered) | `88.2%` (`18` broken chains) |
| Median Triage Time | `0.0206 ms` | `72.0 s` |
| Honest `"uncertain"` Verdicts | `7` | — |

> *Manual triage time is a modeled estimate (`18s` per hop table queried + `45s` missing-ID scan penalty + `20s` cascading-error check penalty). See `assumptions` returned by `GET /api/benchmark` for full details.*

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

Verify API endpoints from PowerShell:

```powershell
Invoke-RestMethod -Uri http://127.0.0.1:8000/api/health
Invoke-RestMethod -Method Post -Uri http://127.0.0.1:8000/api/simulate -ContentType "application/json" -Body '{"mode":"realistic","scenario":"mixed","num_payments":120,"missing_id_rate":0.2,"seed":42,"reset":true}'
Invoke-RestMethod -Method Post -Uri http://127.0.0.1:8000/api/analyze
Invoke-RestMethod -Uri http://127.0.0.1:8000/api/traces
Invoke-RestMethod -Uri "http://127.0.0.1:8000/api/benchmark?scenario=mixed&num_payments=120&missing_id_rate=0.2&seed=42"
```

Available `scenario` presets: `mixed`, `bank_timeout_spike`, `fraud_false_positive`, `missing_id_cascade`.
Swagger UI is available at `http://127.0.0.1:8000/docs`.

### 2. Backend Tests (`pytest`)

From `backend/` (with `.venv` activated):

```powershell
pytest
```

Current suite: **23 tests** passing across Phases 1–4 (schemas & DB, architecture check enforcing zero `fastapi` imports in `hoptrace/`, PII stripping, Phase 2 clean regression, Phase 3 chaos/hybrid fuzzy linking/clock-skew/retries/`"uncertain"` verdicts, and Phase 4 benchmark + enriched API routes).

### 3. Frontend Dashboard (React + Vite + Tailwind CSS v4)

Open a second terminal from the repo root:

```powershell
cd frontend
npm install
npm run dev
```

Visit `http://localhost:5173`. Vite proxies `/api/*` requests to `http://127.0.0.1:8000`.
If no traces exist yet, click **Simulate Realistic Payment Batch** to populate the dashboard.

**Keyboard shortcuts:** `↑` / `↓` step through traces and update the slide-over inspector; `Escape` closes the inspector or benchmark modal.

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
| `POST` | `/api/analyze` | `200` / `400` | Runs hybrid `link_events` → `build_timeline` → `detect_root_hop`; returns precision, accuracy, uncertain count, fuzzy recoveries, and median triage time |
| `GET` | `/api/traces` | `200` | Returns dashboard `kpis`, `hop_breakdown`, `timeline_buckets`, and enriched trace summaries |
| `GET` | `/api/traces/{trace_id}` | `200` / `404` | Returns ordered `events`, `link_method`, `link_confidence`, clock skew notes, `verdict`, and optional `ground_truth` |
| `GET` | `/api/benchmark` | `200` | Runs HopTrace vs. Manual Log Search baseline (`scenario`, `num_payments`, `missing_id_rate`, `seed`) and returns comparison + `assumptions` |

## Environment Variables

- `HOPTRACE_DB_PATH` — optional override for the SQLite file path (default: `backend/data/hoptrace.db`).
