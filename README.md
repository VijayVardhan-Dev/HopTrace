# HopTrace

Multi-Hop Payment Failure Isolator (AIOps in FinTech) — **Phase 1 Scaffold**.

Payments traverse four hops in order:

```
checkout -> payment_gateway -> fraud_engine -> bank_api
```

## Repository Structure

```text
HopTrace/
├── backend/
│   ├── hoptrace/           # Core logic (zero FastAPI imports)
│   │   ├── config.py       # Constants, hop order, thresholds, SQLite path
│   │   ├── schemas.py      # Pydantic v2 models
│   │   ├── db.py           # SQLite schema init, CRUD, pandas DataFrame helpers
│   │   ├── simulator/      # Phase 2 placeholder (generator.py, cleaner.py)
│   │   ├── engine/         # Phase 2 placeholder (linker.py, timeline.py, fault_detector.py)
│   │   └── evaluation/     # Phase 2 placeholder (benchmark.py)
│   ├── api/
│   │   └── main.py         # Thin FastAPI HTTP wrapper + CORS + stubbed routes
│   ├── tests/
│   │   ├── test_schemas_and_db.py
│   │   └── test_api_health.py
│   ├── pyproject.toml
│   └── requirements.txt
└── frontend/               # React + Vite (TypeScript) + Tailwind CSS v4 + lucide-react
    ├── vite.config.ts      # @tailwindcss/vite + /api proxy -> http://127.0.0.1:8000
    └── src/
        ├── index.css       # @import "tailwindcss";
        ├── types/hoptrace.ts
        ├── lib/api.ts
        └── App.tsx         # Minimal shell with live /api/health connection badge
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

Expected response:

```json
{ "status": "ok" }
```

### 2. Backend Tests (`pytest`)

From `backend/` (with `.venv` activated):

```powershell
pytest
```

### 3. Frontend (React + Vite + Tailwind CSS v4)

Open a second terminal from the repo root:

```powershell
cd frontend
npm install
npm run dev
```

Visit `http://localhost:5173`. Vite proxies `/api/*` requests to `http://127.0.0.1:8000`, so the header badge will turn green (`API Connected`) when FastAPI is running.

### 4. Production Frontend Build

From `frontend/`:

```powershell
npm run build
```

## API Endpoints (Phase 1)

| Method | Path | Status | Notes |
| --- | --- | --- | --- |
| `GET` | `/api/health` | `200` | Returns `{ "status": "ok" }` |
| `POST` | `/api/simulate` | `501` | Stubbed for Phase 2 simulator |
| `POST` | `/api/analyze` | `501` | Stubbed for Phase 2 linker & fault detector |
| `GET` | `/api/traces` | `200` | Lists persisted `LinkedTrace` records (empty initially) |
| `GET` | `/api/traces/{trace_id}` | `200` / `404` | Returns trace, optional verdict, and optional ground-truth label |

## Environment Variables

- `HOPTRACE_DB_PATH` — optional override for the SQLite file path (default: `backend/data/hoptrace.db`).
