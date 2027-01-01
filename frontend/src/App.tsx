import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from "react";
import { AnalyticsCharts } from "./components/AnalyticsCharts";
import {
  DEMO_PRESETS,
  DemoPresetsBar,
  type DemoPreset,
  type DemoPresetId,
} from "./components/DemoPresetsBar";
import {
  AmbientM3Background,
  ExpressiveLoadingIndicator,
  ExpressiveShapeBadge,
} from "./components/ExpressiveShapes";
import { Header, type HealthState } from "./components/Header";
import { KpiStrip } from "./components/KpiStrip";
import { SpikeAlertBanner } from "./components/SpikeAlertBanner";
import { TraceInspector } from "./components/TraceInspector";
import { TraceTable, type TraceFilterTab } from "./components/TraceTable";

const AboutModal = lazy(() =>
  import("./components/AboutModal").then((m) => ({ default: m.AboutModal }))
);
const BenchmarkModal = lazy(() =>
  import("./components/BenchmarkModal").then((m) => ({ default: m.BenchmarkModal }))
);
const ThemeDialog = lazy(() =>
  import("./components/ThemeDialog").then((m) => ({ default: m.ThemeDialog }))
);
const UploadLogsModal = lazy(() =>
  import("./components/UploadLogsModal").then((m) => ({ default: m.UploadLogsModal }))
);
const WelcomeModal = lazy(() =>
  import("./components/WelcomeModal").then((m) => ({ default: m.WelcomeModal }))
);
import {
  analyzeTraces,
  getHealth,
  getTraceDetail,
  listTraces,
  simulatePayments,
} from "./lib/api";
import { HOP_LABELS, HOP_ORDER } from "./lib/format";
import {
  applyM3ETheme,
  loadThemeSettings,
  saveThemeSettings,
  type ThemeSettings,
} from "./lib/theme";
import type {
  AttributionHop,
  IngestResponse,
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

  // Inspector
  const [selectedTraceId, setSelectedTraceId] = useState<string | null>(null);
  const [traceDetail, setTraceDetail] = useState<TraceDetailResponse | null>(
    null
  );
  const [detailLoading, setDetailLoading] = useState<boolean>(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  // Benchmark, Theme, Upload, About & First-Time Welcome dialogs
  const [benchmarkOpen, setBenchmarkOpen] = useState<boolean>(false);
  const [themeOpen, setThemeOpen] = useState<boolean>(false);
  const [uploadOpen, setUploadOpen] = useState<boolean>(false);
  const [aboutOpen, setAboutOpen] = useState<boolean>(false);
  const [welcomeOpen, setWelcomeOpen] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem("hoptrace_welcome_seen_v1") !== "1";
    } catch {
      return false;
    }
  });
  const [ingestBanner, setIngestBanner] = useState<string | null>(null);

  const handleCloseWelcome = useCallback(() => {
    setWelcomeOpen(false);
    try {
      window.localStorage.setItem("hoptrace_welcome_seen_v1", "1");
    } catch {
      // ignore storage errors in restricted contexts
    }
  }, []);

  // Lock background scroll & hide floating mobile dock whenever any overlay is open
  const anyOverlayOpen =
    benchmarkOpen ||
    themeOpen ||
    uploadOpen ||
    aboutOpen ||
    welcomeOpen ||
    Boolean(selectedTraceId);

  useEffect(() => {
    if (!anyOverlayOpen) return;
    document.body.classList.add("ht-overlay-open");
    return () => {
      document.body.classList.remove("ht-overlay-open");
    };
  }, [anyOverlayOpen]);

  // Theme state (M3 Expressive dynamic palette + light/dark/system)
  const [themeSettings, setThemeSettings] = useState<ThemeSettings>(() =>
    loadThemeSettings()
  );
  const [isDark, setIsDark] = useState<boolean>(() =>
    applyM3ETheme(loadThemeSettings())
  );

  useEffect(() => {
    setIsDark(applyM3ETheme(themeSettings));
    saveThemeSettings(themeSettings);
  }, [themeSettings]);

  useEffect(() => {
    if (themeSettings.mode !== "system") return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const handler = () => setIsDark(applyM3ETheme(themeSettings));
    mq.addEventListener("change", handler);
    return () => mq.removeEventListener("change", handler);
  }, [themeSettings]);

  const handleToggleDark = useCallback(() => {
    setThemeSettings((prev) => ({
      ...prev,
      mode: isDark ? "light" : "dark",
    }));
  }, [isDark]);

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
    setIngestBanner(null);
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
      setIngestBanner(null);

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

        if (preset.id === "real_world" || preset.id === "bank_timeout_spike") {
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

  const handleIngested = useCallback(
    async (result: IngestResponse, sourceLabel: string) => {
      setActivePresetId(null);
      setActiveTab("all");
      setSelectedHopFilter(null);
      setActiveSpikeIds(null);
      setActiveSpikeLabel(null);
      setSearchQuery("");
      setDismissedAlertIds(new Set());
      setErrorBanner(null);

      try {
        const updated = await listTraces();
        setData(updated);
        setHealth("connected");

        const paymentWord =
          result.traces_created === 1 ? "payment" : "payments";
        const eventWord = result.events_ingested === 1 ? "event" : "events";
        setIngestBanner(
          `Loaded ${result.events_ingested} ${eventWord} from ${sourceLabel} · ${result.traces_created} ${paymentWord} · ${result.pii_masked_count} PII fields masked`
        );

        if (
          result.traces_created >= 1 &&
          result.traces_created <= 5 &&
          updated.traces.length > 0
        ) {
          void openTrace(updated.traces[0].trace_id);
        }
      } catch (err) {
        setErrorBanner(
          err instanceof Error ? err.message : "Failed to refresh uploaded logs."
        );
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
    requestAnimationFrame(() => {
      document
        .getElementById("trace-table-section")
        ?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });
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
        if (
          !trace.root_hop ||
          !HOP_ORDER.includes(trace.root_hop as (typeof HOP_ORDER)[number])
        ) {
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
        if (welcomeOpen) {
          handleCloseWelcome();
        } else if (aboutOpen) {
          setAboutOpen(false);
        } else if (themeOpen) {
          setThemeOpen(false);
        } else if (uploadOpen) {
          setUploadOpen(false);
        } else if (benchmarkOpen) {
          setBenchmarkOpen(false);
        } else if (selectedTraceId) {
          setSelectedTraceId(null);
        }
        return;
      }
      if (benchmarkOpen || themeOpen || uploadOpen || aboutOpen || welcomeOpen) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "SELECT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "MD-OUTLINED-TEXT-FIELD" ||
          target.tagName === "MD-OUTLINED-SELECT")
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
  }, [benchmarkOpen, themeOpen, uploadOpen, aboutOpen, welcomeOpen, handleCloseWelcome, filteredTraces, selectedTraceId, openTrace]);

  const hasTraces = (data?.total ?? 0) > 0;

  return (
    <div className="ht-shell">
      <AmbientM3Background />
      <Header
        health={health}
        scenario={scenario}
        missingIdRate={missingIdRate}
        isRunning={isRunning}
        isDark={isDark}
        onOpenTheme={() => setThemeOpen(true)}
        onToggleDark={handleToggleDark}
        onScenarioChange={setScenario}
        onMissingIdRateChange={setMissingIdRate}
        onRunAndAnalyze={() => void handleRunAndAnalyze()}
        onOpenBenchmark={() => setBenchmarkOpen(true)}
        onOpenUploadLogs={() => setUploadOpen(true)}
        onOpenAbout={() => setAboutOpen(true)}
        onOpenGuide={() => setWelcomeOpen(true)}
      />

      <main className="ht-main">
        <DemoPresetsBar
          activePresetId={activePresetId}
          runningPresetId={runningPresetId}
          disabled={isRunning}
          onSelectPreset={(preset) => void handleSelectDemoPreset(preset)}
        />

        {errorBanner && (
          <md-gb-card color="filled" className="ht-error-card" role="alert">
            <div className="ht-error-inner m3e-body-md">
              <md-gb-icon className="m3e-icon-filled">error</md-gb-icon>
              <span>{errorBanner}</span>
            </div>
          </md-gb-card>
        )}

        {loadingInitial ? (
          <div className="ht-loading-state m3e-title-sm">
            <ExpressiveLoadingIndicator
              size={64}
              label="Loading HopTrace workspace"
            />
            <span>Loading HopTrace workspace…</span>
          </div>
        ) : !hasTraces ? (
          <md-gb-card color="filled" className="ht-hero-card">
            <section className="ht-hero-inner">
              <ExpressiveShapeBadge
                shape="cookie-9"
                size={88}
                className="ht-hero-emblem"
              >
                <md-gb-icon className="m3e-icon-filled">hub</md-gb-icon>
              </ExpressiveShapeBadge>

              <h1 className="ht-hero-title m3e-display-md">
                Isolate every broken hop.
              </h1>

              <p className="ht-hero-copy m3e-body-lg">
                Track payments across all 4 steps — even with missing IDs, clock drift, and retries.
              </p>

              <div className="ht-hero-flow">
                {HOP_ORDER.map((hop, idx) => (
                  <div key={hop} className="ht-cell-inline">
                    <span className="ht-flow-pill m3e-label-lg">
                      {HOP_LABELS[hop]}
                    </span>
                    {idx < HOP_ORDER.length - 1 && (
                      <md-gb-icon className="ht-flow-arrow" aria-hidden="true">
                        arrow_forward
                      </md-gb-icon>
                    )}
                  </div>
                ))}
              </div>

              <md-gb-button
                color="filled"
                size="md"
                disabled={isRunning}
                onClick={() => {
                  if (!isRunning) void handleRunAndAnalyze();
                }}
              >
                <md-gb-icon className="m3e-icon-filled">
                  {isRunning ? "hourglass_top" : "auto_awesome"}
                </md-gb-icon>
                <span>{isRunning ? "Running…" : "Simulate batch"}</span>
              </md-gb-button>
            </section>
          </md-gb-card>
        ) : (
          <>
            {ingestBanner && (
              <div className="ht-ingest-banner m3e-body-md" role="status">
                <span className="ht-ingest-banner-text ht-tabular">
                  {ingestBanner}
                </span>
                <button
                  type="button"
                  className="ht-spike-dismiss"
                  aria-label="Dismiss upload summary"
                  onClick={() => setIngestBanner(null)}
                >
                  <md-gb-icon
                    style={{ "--md-icon-size": "16px" } as React.CSSProperties}
                  >
                    close
                  </md-gb-icon>
                </button>
              </div>
            )}

            <KpiStrip kpis={data!.kpis} />

            <SpikeAlertBanner
              alerts={visibleAlerts}
              onInspectSpike={handleInspectSpike}
              onDismiss={handleDismissAlert}
            />

            <AnalyticsCharts
              timelineBuckets={data!.timeline_buckets}
              hopBreakdown={data!.hop_breakdown}
              selectedHop={selectedHopFilter}
              onSelectHop={setSelectedHopFilter}
            />

            <div id="trace-table-section">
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
            </div>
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

      <Suspense fallback={null}>
        {benchmarkOpen && (
          <BenchmarkModal
            open={benchmarkOpen}
            scenario={scenario}
            missingIdRate={missingIdRate}
            onClose={() => setBenchmarkOpen(false)}
          />
        )}

        {themeOpen && (
          <ThemeDialog
            open={themeOpen}
            isDark={isDark}
            settings={themeSettings}
            onChange={setThemeSettings}
            onClose={() => setThemeOpen(false)}
          />
        )}

        {uploadOpen && (
          <UploadLogsModal
            open={uploadOpen}
            onClose={() => setUploadOpen(false)}
            onIngested={(result, label) => void handleIngested(result, label)}
          />
        )}

        {aboutOpen && (
          <AboutModal
            open={aboutOpen}
            onClose={() => setAboutOpen(false)}
          />
        )}

        {welcomeOpen && (
          <WelcomeModal
            open={welcomeOpen}
            onClose={handleCloseWelcome}
            onOpenAbout={() => setAboutOpen(true)}
            onTryRealWorld={() => void handleSelectDemoPreset(DEMO_PRESETS[0])}
          />
        )}
      </Suspense>
    </div>
  );
}

export default App;
