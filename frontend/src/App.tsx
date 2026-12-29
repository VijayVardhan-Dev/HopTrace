import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  ArrowRight,
  CheckCircle2,
  Loader2,
  RefreshCw,
  XCircle,
} from "lucide-react";
import { getHealth } from "./lib/api";
import type { HopName } from "./types/hoptrace";

type ConnectionState = "checking" | "connected" | "disconnected";

const HOP_PIPELINE: readonly HopName[] = [
  "checkout",
  "payment_gateway",
  "fraud_engine",
  "bank_api",
];

function App() {
  const [connection, setConnection] = useState<ConnectionState>("checking");
  const [checkedAt, setCheckedAt] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const checkHealth = useCallback(async () => {
    setConnection("checking");
    setErrorMessage(null);
    try {
      const result = await getHealth();
      if (result.status === "ok") {
        setConnection("connected");
      } else {
        setConnection("disconnected");
        setErrorMessage(`Unexpected status: ${result.status}`);
      }
    } catch (err) {
      setConnection("disconnected");
      setErrorMessage(
        err instanceof Error ? err.message : "Backend unreachable"
      );
    } finally {
      setCheckedAt(new Date().toLocaleTimeString());
    }
  }, []);

  useEffect(() => {
    void checkHealth();
  }, [checkHealth]);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="border-b border-slate-800 bg-slate-900/70 backdrop-blur">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-400 ring-1 ring-emerald-500/30">
              <Activity className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-semibold tracking-tight text-white">
                HopTrace
              </h1>
              <p className="text-xs text-slate-400">
                Multi-Hop Payment Failure Isolator
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <span
              role="status"
              aria-live="polite"
              className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-medium ring-1 ${
                connection === "connected"
                  ? "bg-emerald-500/10 text-emerald-300 ring-emerald-500/30"
                  : connection === "disconnected"
                    ? "bg-rose-500/10 text-rose-300 ring-rose-500/30"
                    : "bg-amber-500/10 text-amber-300 ring-amber-500/30"
              }`}
            >
              {connection === "connected" && (
                <>
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  API Connected
                </>
              )}
              {connection === "disconnected" && (
                <>
                  <XCircle className="h-3.5 w-3.5" />
                  API Disconnected
                </>
              )}
              {connection === "checking" && (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Checking API…
                </>
              )}
            </span>

            <button
              type="button"
              onClick={() => void checkHealth()}
              disabled={connection === "checking"}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-200 transition hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-60"
              title="Re-check /api/health"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${connection === "checking" ? "animate-spin" : ""}`}
              />
              Refresh
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-6 py-12">
        <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-300">
                Phase 1 Scaffold Ready
              </h2>
              <p className="mt-1 text-sm text-slate-400">
                Core schemas, SQLite persistence, and thin FastAPI proxy are
                wired. Simulator, trace linker, and fault detector arrive in
                Phase 2.
              </p>
            </div>
            {checkedAt && (
              <span className="text-xs text-slate-500">
                Last health check: {checkedAt}
              </span>
            )}
          </div>

          <div className="mt-6 flex flex-wrap items-center gap-2">
            {HOP_PIPELINE.map((hop, index) => (
              <div key={hop} className="flex items-center gap-2">
                <span className="rounded-md border border-slate-700 bg-slate-950 px-3 py-1.5 font-mono text-xs text-slate-200">
                  {hop}
                </span>
                {index < HOP_PIPELINE.length - 1 && (
                  <ArrowRight className="h-3.5 w-3.5 text-slate-600" />
                )}
              </div>
            ))}
          </div>

          {errorMessage && (
            <p className="mt-4 rounded-md border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
              {errorMessage} — confirm FastAPI is running on{" "}
              <code className="font-mono">http://127.0.0.1:8000</code>.
            </p>
          )}
        </div>
      </main>
    </div>
  );
}

export default App;
