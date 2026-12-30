import { useCallback, useEffect, useMemo, useState } from "react";
import { Activity, ArrowRight, Loader2, Sparkles } from "lucide-react";
import { AnalyticsCharts } from "./components/AnalyticsCharts";
import { BenchmarkModal } from "./components/BenchmarkModal";
import {
  DemoPresetsBar,
  type DemoPreset,
  type DemoPresetId,
} from "./components/DemoPresetsBar";
import { Header, type HealthState } from "./components/Header";
import { KpiStrip } from "./components/KpiStrip";
import { SpikeAlertBanner } from "./components/SpikeAlertBanner";
import { TraceInspector } from "./components/TraceInspector";
import { TraceTable, type TraceFilterTab } from "./components/TraceTable";
import {
  analyzeTraces,
  getHealth,
  getTraceDetail,
  listTraces,
  simulatePayments,
} from "./lib/api";
import { HOP_LABELS, HOP_ORDER } from "./lib/format";
import type {
  AttributionHop,
  ScenarioPreset,
  SpikeAlert,
  TraceDetailResponse,
  TraceListResponse,
} from "./types/hoptrace";

function App() {
  const [health, setHealth] = useState<HealthState>("checking");
  const [scenario, setScenario] = useState<ScenarioPreset>("mixed");
  const [missingIdRate, setMissingIdRate] = useState<number>(0.2);

  const [data, setData] = useState<TraceListResponse | null>(null);
  const [loadingInitial, setLoadingInitial] = useState<boolean>(true);
  const [isRunning, setIsRunning] = useState<boolean>(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  // Filters & search
  const [activeTab, setActiveTab] = useState<TraceFilterTab>("all");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [selectedHopFilter, setSelectedHopFilter] =
    useState<AttributionHop | null>(null);
  const [activeSpikeIds, setActiveSpikeIds] = useState<Set<string> | null>(
    null
  );
  const [activeSpikeLabel, setActiveSpikeLabel] = useState<string | null>(null);
  const [dismissedAlertIds, setDismissedAlertIds] = useState<Set<string>>(
    () => new Set()
  );

  // Inspector drawer
  const [selectedTraceId, setSelectedTraceId] = useState<string | null>(null);
  const [traceDetail, setTraceDetail] = useState<TraceDetailResponse | null>(
    null
  );
  const [detailLoading, setDetailLoading] = useState<boolean>(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  // Benchmark modal
  const [benchmarkOpen, setBenchmarkOpen] = useState<boolean>(false);

  // Judge demo presets
  const [activePresetId, setActivePresetId] = useState<DemoPresetId | null>(
    null
  );
  const [runningPresetId, setRunningPresetId] = useState<DemoPresetId | null>(
    null
  );

  const refreshAll = useCallback(async () => {
    try {
      const h = await getHealth();
      setHealth(h.status === "ok" ? "connected" : "disconnected");
    } catch {
      setHealth("disconnected");
    }

    try {
      const res = await listTraces();
      setData(res);
      setErrorBanner(null);
    } catch (err) {
      setErrorBanner(
        err instanceof Error
          ? err.message
          : "Unable to reach HopTrace backend API."
      );
    } finally {
      setLoadingInitial(false);
    }
  }, []);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  const handleRunAndAnalyze = useCallback(async () => {
    setIsRunning(true);
    setActivePresetId(null);
    setRunningPresetId(null);
    setErrorBanner(null);
    setSelectedTraceId(null);
    setTraceDetail(null);
    setSelectedHopFilter(null);
    setActiveSpikeIds(null);
    setActiveSpikeLabel(null);
    setDismissedAlertIds(new Set());
    try {
      await simulatePayments({
        mode: "realistic",
        scenario,
        num_payments: 120,
        missing_id_rate: missingIdRate,
        seed: 42,
        reset: true,
      });
      await analyzeTraces();
      const updated = await listTraces();
      setData(updated);
      setHealth("connected");
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? err.message : "Failed to run analysis pipeline."
      );
    } finally {
      setIsRunning(false);
    }
  }, [scenario, missingIdRate]);

  const openTrace = useCallback(async (traceId: string) => {
    setSelectedTraceId(traceId);
    setDetailLoading(true);
    setDetailError(null);
    try {
      const detail = await getTraceDetail(traceId);
      setTraceDetail(detail);
    } catch (err) {
      setDetailError(
        err instanceof Error ? err.message : "Failed to load trace detail."
      );
    } finally {
      setDetailLoading(false);
    }
  }, []);

  const handleSelectDemoPreset = useCallback(
    async (preset: DemoPreset) => {
      setIsRunning(true);
      setRunningPresetId(preset.id);
      setActivePresetId(preset.id);
      setScenario(preset.scenario);
      setMissingIdRate(preset.missingIdRate);
      setErrorBanner(null);
      setSelectedTraceId(null);
      setTraceDetail(null);
      setSelectedHopFilter(null);
      setActiveSpikeIds(null);
      setActiveSpikeLabel(null);
      setSearchQuery("");
      setDismissedAlertIds(new Set());

      try {
        await simulatePayments({
          mode: "realistic",
          scenario: preset.scenario,
          num_payments: 120,
          missing_id_rate: preset.missingIdRate,
          seed: preset.seed,
          reset: true,
        });
        await analyzeTraces();
        const updated = await listTraces();
        setData(updated);
        setHealth("connected");

        if (preset.id === "bank_timeout_spike") {
          setActiveTab("all");
          window.scrollTo({ top: 0, behavior: "smooth" });
        } else if (preset.id === "missing_id_cascade") {
          setActiveTab("fuzzy");
          const fuzzyTrace = updated.traces.find(
            (t) => t.link_method === "fuzzy" || t.link_method === "mixed"
          );
          if (fuzzyTrace) {
            void openTrace(fuzzyTrace.trace_id);
          }
        } else if (preset.id === "fraud_false_positive") {
          setActiveTab("failed");
          setSelectedHopFilter("fraud_engine");
          const fraudTrace = updated.traces.find(
            (t) => t.root_hop === "fraud_engine"
          );
          if (fraudTrace) {
            void openTrace(fraudTrace.trace_id);
          }
        } else if (preset.id === "honest_uncertainty") {
          setActiveTab("uncertain");
          const uncertainTrace = updated.traces.find(
            (t) => t.root_hop === "uncertain"
          );
          if (uncertainTrace) {
            void openTrace(uncertainTrace.trace_id);
          }
        }
      } catch (err) {
        setErrorBanner(
          err instanceof Error
            ? err.message
            : "Failed to run judge demo preset."
        );
      } finally {
        setIsRunning(false);
        setRunningPresetId(null);
      }
    },
    [openTrace]
  );

  const handleInspectSpike = useCallback((alert: SpikeAlert) => {
    setActiveTab("all");
    setSelectedHopFilter(null);
    setSearchQuery("");
    setActiveSpikeIds(new Set(alert.affected_trace_ids));
    setActiveSpikeLabel(
      `Spike: ${HOP_LABELS[alert.dominant_hop]} (${alert.affected_trace_ids.length})`
    );
  }, []);

  const handleDismissAlert = useCallback((alertId: string) => {
    setDismissedAlertIds((prev) => {
      const next = new Set(prev);
      next.add(alertId);
      return next;
    });
  }, []);

  const visibleAlerts = useMemo(
    () =>
      (data?.alerts ?? []).filter((a) => !dismissedAlertIds.has(a.alert_id)),
    [data, dismissedAlertIds]
  );

  const filteredTraces = useMemo(() => {
    const traces = data?.traces ?? [];
    const q = searchQuery.trim().toLowerCase();
    return traces.filter((trace) => {
      if (activeSpikeIds && !activeSpikeIds.has(trace.trace_id)) {
        return false;
      }
      if (selectedHopFilter && trace.root_hop !== selectedHopFilter) {
        return false;
      }
      if (activeTab === "failed") {
        if (!trace.root_hop || !HOP_ORDER.includes(trace.root_hop as (typeof HOP_ORDER)[number])) {
          return false;
        }
      } else if (activeTab === "uncertain") {
        if (trace.root_hop !== "uncertain") return false;
      } else if (activeTab === "fuzzy") {
        if (trace.link_method !== "fuzzy" && trace.link_method !== "mixed") {
          return false;
        }
      } else if (activeTab === "healthy") {
        if (trace.root_hop !== "none") return false;
      }
      if (q) {
        const matchesId = trace.trace_id.toLowerCase().includes(q);
        const matchesMerchant = (trace.merchant_id ?? "")
          .toLowerCase()
          .includes(q);
        if (!matchesId && !matchesMerchant) return false;
      }
      return true;
    });
  }, [data, activeTab, searchQuery, selectedHopFilter, activeSpikeIds]);

  // Keyboard navigation: ArrowDown / ArrowUp / Escape
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (benchmarkOpen) {
          setBenchmarkOpen(false);
        } else if (selectedTraceId) {
          setSelectedTraceId(null);
        }
        return;
      }
      if (benchmarkOpen) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "SELECT" ||
          target.tagName === "TEXTAREA")
      ) {
        return;
      }
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      if (filteredTraces.length === 0) return;

      e.preventDefault();
      const idx = filteredTraces.findIndex(
        (t) => t.trace_id === selectedTraceId
      );
      const nextIdx =
        e.key === "ArrowDown"
          ? idx < filteredTraces.length - 1
            ? idx + 1
            : 0
          : idx > 0
            ? idx - 1
            : filteredTraces.length - 1;
      void openTrace(filteredTraces[nextIdx].trace_id);
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [benchmarkOpen, filteredTraces, selectedTraceId, openTrace]);

  const hasTraces = (data?.total ?? 0) > 0;

  return (
    <div className="min-h-screen bg-[#F5F5F7] text-[#1D1D1F]">
      <Header
        health={health}
        scenario={scenario}
        missingIdRate={missingIdRate}
        isRunning={isRunning}
        onScenarioChange={setScenario}
        onMissingIdRateChange={setMissingIdRate}
        onRunAndAnalyze={() => void handleRunAndAnalyze()}
        onOpenBenchmark={() => setBenchmarkOpen(true)}
      />

      <main className="mx-auto max-w-7xl space-y-6 px-6 py-6">
        <DemoPresetsBar
          activePresetId={activePresetId}
          runningPresetId={runningPresetId}
          disabled={isRunning}
          onSelectPreset={(preset) => void handleSelectDemoPreset(preset)}
        />

        {errorBanner && (
          <div className="rounded-2xl border border-[#C92A2A]/20 bg-[#FDECEC] px-5 py-3 text-[13px] text-[#C92A2A]">
            {errorBanner}
          </div>
        )}

        {loadingInitial ? (
          <div className="flex h-72 items-center justify-center gap-2.5 text-[14px] text-[#6E6E73]">
            <Loader2 className="h-4 w-4 animate-spin text-[#0071E3]" />
            Loading HopTrace workspace…
          </div>
        ) : !hasTraces ? (
          <section className="mx-auto mt-12 max-w-2xl rounded-3xl border border-black/[0.06] bg-white px-10 py-14 text-center shadow-[0_4px_24px_rgba(0,0,0,0.04)]">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#1D1D1F] text-white shadow-sm">
              <Activity className="h-7 w-7" />
            </div>
            <h1 className="mt-6 text-[32px] font-semibold tracking-tight text-[#1D1D1F]">
              Pinpoint every broken hop.
            </h1>
            <p className="mx-auto mt-3 max-w-md text-[15px] leading-relaxed text-[#6E6E73]">
              Generate a realistic multi-hop payment batch with missing IDs,
              clock skew, retries, and cascading timeouts — then watch HopTrace
              isolate the root cause in milliseconds.
            </p>

            <div className="mt-7 flex flex-wrap items-center justify-center gap-2">
              {HOP_ORDER.map((hop, idx) => (
                <div key={hop} className="flex items-center gap-2">
                  <span className="rounded-full bg-[#F5F5F7] px-3 py-1 text-[12px] font-medium text-[#1D1D1F]">
                    {HOP_LABELS[hop]}
                  </span>
                  {idx < HOP_ORDER.length - 1 && (
                    <ArrowRight className="h-3.5 w-3.5 text-[#86868B]" />
                  )}
                </div>
              ))}
            </div>

            <div className="mt-9">
              <button
                type="button"
                onClick={() => void handleRunAndAnalyze()}
                disabled={isRunning}
                className="inline-flex h-11 cursor-pointer items-center gap-2 rounded-full bg-[#0071E3] px-7 text-[15px] font-medium text-white shadow-sm transition hover:bg-[#0077ED] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isRunning ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Simulating &amp; Analyzing…
                  </>
                ) : (
                  <>
                    <Sparkles className="h-4 w-4" />
                    Simulate Realistic Payment Batch
                  </>
                )}
              </button>
            </div>
          </section>
        ) : (
          <>
            <SpikeAlertBanner
              alerts={visibleAlerts}
              onInspectSpike={handleInspectSpike}
              onDismiss={handleDismissAlert}
            />

            <KpiStrip kpis={data!.kpis} />

            <AnalyticsCharts
              timelineBuckets={data!.timeline_buckets}
              hopBreakdown={data!.hop_breakdown}
              selectedHop={selectedHopFilter}
              onSelectHop={setSelectedHopFilter}
            />

            <TraceTable
              traces={filteredTraces}
              activeTab={activeTab}
              searchQuery={searchQuery}
              selectedHopFilter={selectedHopFilter}
              spikeFilterLabel={activeSpikeLabel}
              selectedTraceId={selectedTraceId}
              onTabChange={setActiveTab}
              onSearchChange={setSearchQuery}
              onClearHopFilter={() => setSelectedHopFilter(null)}
              onClearSpikeFilter={() => {
                setActiveSpikeIds(null);
                setActiveSpikeLabel(null);
              }}
              onSelectTrace={(id) => void openTrace(id)}
            />
          </>
        )}
      </main>

      <TraceInspector
        traceId={selectedTraceId}
        detail={traceDetail}
        loading={detailLoading}
        error={detailError}
        onClose={() => setSelectedTraceId(null)}
      />

      <BenchmarkModal
        open={benchmarkOpen}
        scenario={scenario}
        missingIdRate={missingIdRate}
        onClose={() => setBenchmarkOpen(false)}
      />
    </div>
  );
}

export default App;
