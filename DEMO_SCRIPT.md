# HopTrace — Live Judge Demo Script (3 Minutes)

HopTrace runs **100% locally and offline** (SQLite + FastAPI + React/Vite, zero external network calls or CDN assets).

---

## Startup Commands (Two Terminals)

### Windows PowerShell

**Terminal 1 — Backend API (`http://127.0.0.1:8000`)**
```powershell
cd backend
.\.venv\Scripts\Activate.ps1
uvicorn api.main:app --reload --host 127.0.0.1 --port 8000
```

**Terminal 2 — Frontend Dashboard (`http://localhost:5173`)**
```powershell
cd frontend
npm run dev
```

### Ubuntu / macOS

**Terminal 1 — Backend API (`http://127.0.0.1:8000`)**
```bash
cd backend
source .venv/bin/activate
uvicorn api.main:app --reload --host 127.0.0.1 --port 8000
```

**Terminal 2 — Frontend Dashboard (`http://localhost:5173`)**
```bash
cd frontend
npm run dev
```

Open **`http://localhost:5173`** and confirm the **`Live`** green dot appears next to the **HopTrace** wordmark.

*(Tip: Click once inside Terminal 1 or open Swagger at `http://127.0.0.1:8000/docs` only if a judge asks to inspect raw JSON schemas.)*

---

## 3-Minute Live Demo Click-Through

### 0:00 – 0:30 · Problem Framing & Preset 1: **Bank Timeout Spike**
1. Click the **`Bank Timeout Spike`** preset button in the **Judge Demo Presets** bar (`scenario=bank_timeout_spike`, `20%` missing IDs, locked `seed=42`).
2. Point out the **`Spike Detected — Bank API`** alert banner appearing immediately with the `Detected in XXs sim time` pill (well under the `< 120s` target).
3. Highlight the 4 hero KPI cards: **Root-Hop Accuracy**, **Linking Precision**, **Median Triage Time** (`< 0.1 ms` vs. `< 30s` target), and honest coverage (`X% resolved · Y% uncertain`).
4. Click **`Inspect Spike Traces`** to filter the table to the affected traces.

### 0:30 – 1:15 · Preset 2: **20% Missing-ID Cascade** (Fuzzy Graph Stitching)
1. Click **`20% Missing-ID Cascade`** (`scenario=missing_id_cascade`, `missing_id_rate=0.20`, `seed=42`).
2. The dashboard filters to **`Fuzzy Linked`** and automatically opens a `mixed` / `fuzzy` trace in the right slide-over inspector.
3. Scroll the **4-Hop Chronological Waterfall**: show the **`missing`** correlation ID highlighted in red italic, the **`Clock Skew Detected`** badge (when timestamps drift out of order), and the **Evidence & Correlation Clues** explaining how `rapidfuzz` stitched the trace safely without false merges.
4. Use keyboard navigation: press **`↓`** and **`↑`** to step rapidly across recovered traces inside the live inspector, then **`Esc`** to close.

### 1:15 – 1:50 · Preset 3: **Fraud False-Positive** (Causal Attribution vs. Cascades)
1. Click **`Fraud False-Positive`** (`scenario=fraud_false_positive`, `missing_id_rate=0.20`, `seed=42`).
2. The dashboard filters to `fraud_engine` and opens a trace where **`payment_gateway`** logged a generic `GW_DOWNSTREAM_DECLINED` failure — show that HopTrace correctly attributes the **`Root Hop`** badge to **`Fraud Engine`** (`FRD_HIGH_RISK_BLOCK` / `FRD_VELOCITY_RULE`) rather than blaming the gateway.
3. Press **`Esc`** to close the inspector and show the **Root-Hop Attribution** horizontal bar chart clicking-to-filter.

### 1:50 – 2:20 · Preset 4: **Honest Uncertainty** (Refusing to Guess)
1. Click **`Honest Uncertainty`** (`scenario=mixed`, `missing_id_rate=0.35`, `seed=42`).
2. The table filters to **`Uncertain`** and auto-opens a dropped-downstream trace.
3. Show the amber **`Attributed Root Hop: Uncertain`** card — `bank_api` is clearly shown as *Not executed or log missing / unlinked*, so HopTrace refuses to fabricate a guess and explicitly reports its resolved coverage alongside precision.

### 2:20 – 3:00 · **Benchmark Modal** & Multi-Seed Verification
1. Click **`Benchmark`** in the top bar.
2. Walk through the side-by-side table:
   - **HopTrace *(Verified Runtime)*** vs. **Manual Log Search *(Modeled Estimate)***
   - Point out **Root-Hop Accuracy**, **Linking Precision / Exact Recall**, **Resolved Coverage (Honest Uncertainty)**, **Median Triage Time**, and the speedup callout.
   - Briefly point to the **Model Assumptions** footnote showing transparent separation between verified runtime metrics and modeled manual-search estimates.
3. Press **`Esc`** to close the modal. If asked about generalization, cite the 10-seed stress report at `backend/hoptrace/evaluation/latest_stress_report.json` (`Overall targets met: True`, `1.000` precision & accuracy across 40 runs, max spike lag `52.95s`).
