import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  AuditOverview,
  RouterProfile,
  SpectrumScanResult,
  SpeedtestProgressEvent,
  SpeedtestRecord,
  TelemetryPoint,
  UiMode,
  WifiInterfaceTelemetry,
} from '../../shared/types';
import { api, streamSpeedtest } from './api/client';
import { ShortcutModal } from './components/ShortcutModal';
import { type NavTab, Sidebar } from './components/Sidebar';
import { TitleBar } from './components/TitleBar';
import { AuditView } from './views/AuditView';
import { NormalOverviewView } from './views/NormalOverviewView';
import { NormalSpeedView } from './views/NormalSpeedView';
import { OverviewView } from './views/OverviewView';
import { SpectrumView } from './views/SpectrumView';
import { SpeedView } from './views/SpeedView';

export function App() {
  // Always start in 'normal' mode by default; backend SQLite (/api/preferences) is source of truth
  const [uiMode, setUiMode] = useState<UiMode>('normal');
  const [activeTab, setActiveTab] = useState<NavTab>('overview');
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    const saved = localStorage.getItem('netpulse-theme');
    return saved === 'light' ? 'light' : 'dark';
  });

  const [telemetry, setTelemetry] = useState<WifiInterfaceTelemetry | null>(null);
  const [history, setHistory] = useState<TelemetryPoint[]>([]);
  const [streamConnected, setStreamConnected] = useState(false);

  const [router, setRouter] = useState<RouterProfile | null>(null);
  const [routerLoading, setRouterLoading] = useState(false);

  const [speedtests, setSpeedtests] = useState<SpeedtestRecord[]>([]);
  const [baselineMbps, setBaselineMbps] = useState<number | null>(null);
  const [speedRunning, setSpeedRunning] = useState(false);
  const [speedProgress, setSpeedProgress] = useState<SpeedtestProgressEvent | null>(null);
  const [downloadSeries, setDownloadSeries] = useState<number[]>([]);
  const [uploadSeries, setUploadSeries] = useState<number[]>([]);

  const [spectrum, setSpectrum] = useState<SpectrumScanResult | null>(null);
  const [spectrumLoading, setSpectrumLoading] = useState(false);

  const [audit, setAudit] = useState<AuditOverview | null>(null);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const stopSpeedRef = useRef<(() => void) | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 3200);
  }, []);

  // Load persisted UI mode from SQLite backend (defaults to 'normal' on fresh installation)
  useEffect(() => {
    void api
      .getPreferences()
      .then((prefs) => {
        const mode: UiMode = prefs.uiMode === 'pro' ? 'pro' : 'normal';
        setUiMode(mode);
      })
      .catch(() => {
        setUiMode('normal');
      });
  }, []);

  const handleChangeMode = useCallback(
    (nextMode: UiMode) => {
      if (nextMode === uiMode) return;
      setUiMode(nextMode);
      if (nextMode === 'normal' && (activeTab === 'spectrum' || activeTab === 'audit')) {
        setActiveTab('overview');
      }
      void api.updatePreferences({ uiMode: nextMode }).catch(() => {
        // non-fatal
      });
      showToast(nextMode === 'pro' ? 'Profi-Modus aktiviert' : 'Normal-Modus aktiviert');
    },
    [activeTab, showToast, uiMode],
  );

  // Sync theme to document root & native Electron Windows titleBarOverlay
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'light') {
      root.classList.add('light');
      root.classList.remove('dark');
    } else {
      root.classList.add('dark');
      root.classList.remove('light');
    }
    localStorage.setItem('netpulse-theme', theme);
    window.netpulseDesktop?.setTitleBarTheme(theme);
  }, [theme]);

  const loadRouter = useCallback(async (refresh = false) => {
    setRouterLoading(true);
    try {
      const data = await api.getRouter(refresh);
      setRouter(data);
    } catch {
      // ignore
    } finally {
      setRouterLoading(false);
    }
  }, []);

  const loadSpeedtests = useCallback(async () => {
    try {
      const data = await api.getSpeedtests();
      setSpeedtests(data.records);
      setBaselineMbps(data.baselineMbps);
    } catch {
      // ignore
    }
  }, []);

  const loadSpectrum = useCallback(async (active = false) => {
    setSpectrumLoading(true);
    try {
      const data = await api.scanSpectrum(active);
      setSpectrum(data);
    } catch {
      // ignore
    } finally {
      setSpectrumLoading(false);
    }
  }, []);

  const loadAudit = useCallback(async () => {
    try {
      const data = await api.getAudit();
      setAudit(data);
    } catch {
      // ignore
    }
  }, []);

  const refreshAll = useCallback(() => {
    void loadRouter(true);
    void loadSpeedtests();
    void loadSpectrum(false);
    void loadAudit();
    showToast('Systemdaten werden aktualisiert...');
  }, [loadAudit, loadRouter, loadSpectrum, loadSpeedtests, showToast]);

  // Initial data load
  useEffect(() => {
    void loadRouter(false);
    void loadSpeedtests();
    void loadSpectrum(false);
    void loadAudit();
  }, [loadAudit, loadRouter, loadSpectrum, loadSpeedtests]);

  // Live SSE Telemetry stream
  useEffect(() => {
    let es: EventSource | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let disposed = false;

    const connect = () => {
      if (disposed) return;
      es = new EventSource('/api/telemetry/stream');
      es.onopen = () => setStreamConnected(true);
      es.addEventListener('telemetry', (ev) => {
        try {
          const payload = JSON.parse((ev as MessageEvent).data) as {
            current: WifiInterfaceTelemetry;
            history: TelemetryPoint[];
          };
          setTelemetry(payload.current);
          setHistory(payload.history);
          setStreamConnected(true);
        } catch {
          // ignore
        }
      });
      es.onerror = () => {
        setStreamConnected(false);
        es?.close();
        if (!disposed) {
          retryTimer = setTimeout(connect, 3000);
        }
      };
    };

    connect();
    return () => {
      disposed = true;
      es?.close();
      if (retryTimer) clearTimeout(retryTimer);
    };
  }, []);

  const handleOpenRouter = useCallback(async () => {
    const url = router?.loginUrl || audit?.routerSummary.url;
    if (!url) {
      showToast('Keine Router-URL erkannt.');
      return;
    }
    try {
      await api.openRouterExternal(url);
      showToast(`Router-Oberfläche im Standardbrowser geöffnet (${url})`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Konnte Router-URL nicht öffnen.');
    }
  }, [audit?.routerSummary.url, router?.loginUrl, showToast]);

  const handleStartSpeedtest = useCallback(
    (params: { label: string; durationSeconds?: number; notes?: string }) => {
      if (speedRunning) return;
      stopSpeedRef.current?.();
      setSpeedRunning(true);
      setDownloadSeries([]);
      setUploadSeries([]);
      setSpeedProgress({
        phase: 'server-select',
        progressPercent: 2,
        phaseProgressPercent: 10,
        currentMbps: 0,
        downloadMbps: 0,
        uploadMbps: 0,
        bytesRead: 0,
        uploadBytesTransferred: 0,
        elapsedSeconds: 0,
        phaseDurationSeconds: params.durationSeconds ?? 8,
        latencyMs: null,
        jitterMs: null,
        message: 'Suche schnellsten Test-Server…',
      });

      stopSpeedRef.current = streamSpeedtest(params, (ev) => {
        setSpeedProgress(ev);
        if (
          ev.phase === 'download' &&
          ev.currentMbps !== undefined &&
          (ev.elapsedSeconds ?? 0) > 0
        ) {
          setDownloadSeries((prev) => [...prev.slice(-149), ev.currentMbps!]);
        } else if (
          ev.phase === 'upload' &&
          ev.currentMbps !== undefined &&
          (ev.elapsedSeconds ?? 0) > 0
        ) {
          setUploadSeries((prev) => [...prev.slice(-149), ev.currentMbps!]);
        }

        if (ev.phase === 'done') {
          setSpeedRunning(false);
          void loadSpeedtests();
          if (ev.result) {
            const upText =
              ev.result.uploadMbps !== null ? ` · ↑ ${ev.result.uploadMbps.toFixed(1)}` : '';
            showToast(`Speedtest gespeichert: ↓ ${ev.result.downloadMbps.toFixed(1)}${upText} Mbit/s`);
          }
        } else if (ev.phase === 'error') {
          setSpeedRunning(false);
          showToast(`Speedtest-Fehler: ${ev.message}`);
        }
      });
    },
    [loadSpeedtests, showToast, speedRunning],
  );

  const handleCancelSpeedtest = useCallback(() => {
    stopSpeedRef.current?.();
    stopSpeedRef.current = null;
    setSpeedRunning(false);
    setSpeedProgress(null);
    void api.cancelSpeedtest().catch(() => {
      // ignore
    });
    showToast('Speedtest abgebrochen.');
  }, [showToast]);

  // Listen to Electron System Tray actions
  useEffect(() => {
    if (!window.netpulseDesktop?.onTrayAction) return;
    return window.netpulseDesktop.onTrayAction((action) => {
      if (action === 'run-speedtest') {
        setActiveTab('speed');
        handleStartSpeedtest({
          label: `Tray ${new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}`,
          notes: 'Über System-Tray gestartet',
        });
      }
    });
  }, [handleStartSpeedtest]);

  // Global keyboard shortcuts (including Ctrl+M to toggle Normal / Profi mode)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'm') {
        e.preventDefault();
        handleChangeMode(uiMode === 'normal' ? 'pro' : 'normal');
        return;
      }

      const target = e.target as HTMLElement | null;
      const isInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if (e.key === 'Escape') {
        setShortcutsOpen(false);
        return;
      }
      if (isInput || e.ctrlKey || e.metaKey || e.altKey) return;

      if (e.key === '1') setActiveTab('overview');
      else if (e.key === '2') setActiveTab('speed');
      else if (e.key === '3' && uiMode === 'pro') setActiveTab('spectrum');
      else if (e.key === '4' && uiMode === 'pro') setActiveTab('audit');
      else if (e.key === '?') setShortcutsOpen((v) => !v);
      else if (e.key.toLowerCase() === 't') setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
      else if (e.key.toLowerCase() === 'o') void handleOpenRouter();
      else if (e.key.toLowerCase() === 'r') refreshAll();
      else if (e.key.toLowerCase() === 's') setActiveTab('speed');
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleChangeMode, handleOpenRouter, refreshAll, uiMode]);

  const latestSpeedMbps = speedtests.length > 0 ? speedtests[speedtests.length - 1].downloadMbps : null;

  return (
    <div className="h-screen w-screen flex flex-col overflow-hidden" style={{ backgroundColor: 'var(--bg-canvas)' }}>
      <TitleBar
        uiMode={uiMode}
        onChangeMode={handleChangeMode}
        telemetry={telemetry}
        latestSpeedMbps={latestSpeedMbps}
        router={router}
        streamConnected={streamConnected}
        theme={theme}
        onToggleTheme={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
        onOpenRouter={() => void handleOpenRouter()}
        onRefreshAll={refreshAll}
        onOpenShortcuts={() => setShortcutsOpen(true)}
      />

      <div className="flex-1 flex min-h-0 overflow-hidden">
        <Sidebar
          uiMode={uiMode}
          activeTab={activeTab}
          onSelectTab={setActiveTab}
          telemetry={telemetry}
          latestSpeedMbps={latestSpeedMbps}
          router={router}
          modifiedAuditCount={audit?.modifiedCount ?? 0}
          speedtestRunning={speedRunning}
        />

        <main className="flex-1 overflow-y-auto p-5">
          <div key={`${uiMode}-${activeTab}`} className="max-w-[1160px] mx-auto mode-transition">
            {uiMode === 'normal' ? (
              <>
                {activeTab === 'overview' && (
                  <NormalOverviewView
                    telemetry={telemetry}
                    router={router}
                    speedtests={speedtests}
                    baselineMbps={baselineMbps}
                    speedRunning={speedRunning}
                    speedProgress={speedProgress}
                    downloadSeries={downloadSeries}
                    uploadSeries={uploadSeries}
                    onStartQuickSpeedtest={() =>
                      handleStartSpeedtest({
                        label: `Messung ${new Date().toLocaleTimeString('de-DE', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}`,
                        notes: '',
                      })
                    }
                    onCancelSpeedtest={handleCancelSpeedtest}
                    onOpenRouter={() => void handleOpenRouter()}
                    onNavigate={setActiveTab}
                    onSwitchToPro={() => handleChangeMode('pro')}
                  />
                )}

                {activeTab === 'speed' && (
                  <NormalSpeedView
                    records={speedtests}
                    baselineMbps={baselineMbps}
                    running={speedRunning}
                    progress={speedProgress}
                    downloadSeries={downloadSeries}
                    uploadSeries={uploadSeries}
                    telemetry={telemetry}
                    router={router}
                    onStartTest={handleStartSpeedtest}
                    onCancelTest={handleCancelSpeedtest}
                    onReload={loadSpeedtests}
                  />
                )}
              </>
            ) : (
              <>
                {activeTab === 'overview' && (
                  <OverviewView
                    telemetry={telemetry}
                    history={history}
                    router={router}
                    routerLoading={routerLoading}
                    speedtests={speedtests}
                    baselineMbps={baselineMbps}
                    audit={audit}
                    onRefreshRouter={() => void loadRouter(true)}
                    onOpenRouter={() => void handleOpenRouter()}
                    onNavigate={setActiveTab}
                    onQuickSpeedtest={() => setActiveTab('speed')}
                  />
                )}

                {activeTab === 'speed' && (
                  <SpeedView
                    records={speedtests}
                    baselineMbps={baselineMbps}
                    running={speedRunning}
                    progress={speedProgress}
                    downloadSeries={downloadSeries}
                    uploadSeries={uploadSeries}
                    telemetry={telemetry}
                    router={router}
                    onStartTest={handleStartSpeedtest}
                    onCancelTest={handleCancelSpeedtest}
                    onReload={loadSpeedtests}
                  />
                )}

                {activeTab === 'spectrum' && (
                  <SpectrumView
                    spectrum={spectrum}
                    loading={spectrumLoading}
                    onScan={(active) => void loadSpectrum(active)}
                  />
                )}

                {activeTab === 'audit' && (
                  <AuditView
                    audit={audit}
                    onReload={async () => {
                      await Promise.all([loadAudit(), loadSpeedtests()]);
                    }}
                    onOpenRouter={() => void handleOpenRouter()}
                  />
                )}
              </>
            )}
          </div>
        </main>
      </div>

      <ShortcutModal
        open={shortcutsOpen}
        uiMode={uiMode}
        onClose={() => setShortcutsOpen(false)}
      />

      {/* Subtle Bottom-Right Status Toast */}
      {toast && (
        <div
          className="fixed bottom-4 right-4 z-40 panel px-3.5 py-2 text-[12px] shadow-xl font-medium"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-strong)',
            color: 'var(--text-primary)',
          }}
        >
          {toast}
        </div>
      )}
    </div>
  );
}
