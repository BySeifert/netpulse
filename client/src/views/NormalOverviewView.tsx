import {
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  Gauge,
  Router,
  SlidersHorizontal,
  Wifi,
} from 'lucide-react';
import type {
  RouterProfile,
  SpeedtestProgressEvent,
  SpeedtestRecord,
  WifiInterfaceTelemetry,
} from '../../../shared/types';
import { SpeedtestBench } from '../components/SpeedtestBench';
import type { NavTab } from '../components/Sidebar';
import {
  evaluateConnectionHealth,
  evaluateSpeedComparison,
  getFriendlyRouterName,
  type HealthTone,
} from '../utils/connectionHealth';

interface NormalOverviewViewProps {
  telemetry: WifiInterfaceTelemetry | null;
  router: RouterProfile | null;
  speedtests: SpeedtestRecord[];
  baselineMbps: number | null;
  speedRunning: boolean;
  speedProgress: SpeedtestProgressEvent | null;
  downloadSeries: number[];
  uploadSeries: number[];
  onStartQuickSpeedtest: () => void;
  onCancelSpeedtest: () => void;
  onOpenRouter: () => void;
  onNavigate: (tab: NavTab) => void;
  onSwitchToPro: () => void;
}

const TONE_COLOR: Record<HealthTone, string> = {
  emerald: 'var(--emerald)',
  amber: 'var(--amber)',
  coral: 'var(--coral)',
};

const TONE_BG: Record<HealthTone, string> = {
  emerald: 'var(--emerald-soft)',
  amber: 'var(--amber-soft)',
  coral: 'var(--coral-soft)',
};

export function NormalOverviewView({
  telemetry,
  router,
  speedtests,
  baselineMbps,
  speedRunning,
  speedProgress,
  downloadSeries,
  uploadSeries,
  onStartQuickSpeedtest,
  onCancelSpeedtest,
  onOpenRouter,
  onNavigate,
  onSwitchToPro,
}: NormalOverviewViewProps) {
  const latestSpeed = speedtests[speedtests.length - 1] ?? null;
  const health = evaluateConnectionHealth(telemetry, latestSpeed?.downloadMbps ?? null);
  const comparison = latestSpeed
    ? evaluateSpeedComparison(latestSpeed.downloadMbps, baselineMbps, latestSpeed.isBaseline)
    : null;
  const friendlyRouter = getFriendlyRouterName(router?.detectedModel);

  const comparisonMax = Math.max(latestSpeed?.downloadMbps ?? 0, baselineMbps ?? 0, 100);
  const baselineBarPct = baselineMbps ? Math.min(100, Math.round((baselineMbps / comparisonMax) * 100)) : 0;
  const latestBarPct = latestSpeed ? Math.min(100, Math.round((latestSpeed.downloadMbps / comparisonMax) * 100)) : 0;

  return (
    <div className="space-y-5 max-w-[980px] mx-auto">
      {/* Calm Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[19px] font-semibold tracking-tight" style={{ color: 'var(--text-primary)' }}>
            WLAN-Status
          </h1>
          <p className="text-[12.5px]" style={{ color: 'var(--text-secondary)' }}>
            Alle wichtigen Informationen zu deiner Verbindung auf einen Blick
          </p>
        </div>
        <button
          type="button"
          onClick={onSwitchToPro}
          className="btn-secondary text-[12px]"
          title="Alle technischen Messwerte und Experten-Werkzeuge anzeigen (Ctrl+M)"
        >
          <SlidersHorizontal size={13} />
          Profi-Ansicht öffnen
        </button>
      </div>

      {/* 1. Verbindungs-Ampel (Hero Card) */}
      <section className="panel p-5 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-4 min-w-0">
            {/* Precision Traffic-Light Indicator */}
            <div
              className="w-12 h-12 rounded-lg border flex flex-col items-center justify-center gap-1 shrink-0"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-subtle)',
              }}
              aria-label={`Verbindungsqualität: ${health.statusLabel}`}
            >
              <span
                className="w-2.5 h-2.5 rounded-full transition-opacity"
                style={{
                  backgroundColor: health.tone === 'emerald' ? 'var(--emerald)' : 'var(--border-strong)',
                  opacity: health.tone === 'emerald' ? 1 : 0.35,
                }}
              />
              <span
                className="w-2.5 h-2.5 rounded-full transition-opacity"
                style={{
                  backgroundColor: health.tone === 'amber' ? 'var(--amber)' : 'var(--border-strong)',
                  opacity: health.tone === 'amber' ? 1 : 0.35,
                }}
              />
              <span
                className="w-2.5 h-2.5 rounded-full transition-opacity"
                style={{
                  backgroundColor: health.tone === 'coral' ? 'var(--coral)' : 'var(--border-strong)',
                  opacity: health.tone === 'coral' ? 1 : 0.35,
                }}
              />
            </div>

            <div className="space-y-1.5 min-w-0">
              <div className="flex flex-wrap items-center gap-2.5">
                <span
                  className="text-[11px] font-semibold uppercase tracking-[0.06em] px-2 py-0.5 rounded"
                  style={{
                    backgroundColor: TONE_BG[health.tone],
                    color: TONE_COLOR[health.tone],
                  }}
                >
                  {health.statusLabel}
                </span>
                {telemetry?.connected && telemetry.ssid && (
                  <span className="inline-flex items-center gap-1.5 text-[12px]" style={{ color: 'var(--text-secondary)' }}>
                    <Wifi size={13} style={{ color: 'var(--text-muted)' }} />
                    Verbunden mit <strong style={{ color: 'var(--text-primary)' }}>{telemetry.ssid}</strong>
                  </span>
                )}
              </div>

              <h2 className="text-[17px] font-semibold tracking-tight" style={{ color: 'var(--text-primary)' }}>
                {health.headline}
              </h2>
              <p className="text-[13px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                {health.everydayContext}
              </p>
            </div>
          </div>
        </div>

        {/* Everyday Usage Assessment Strip */}
        <div
          className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-4 border-t"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          {health.ratings.map((item) => (
            <div
              key={item.label}
              className="panel-elevated px-3.5 py-2.5 flex items-center justify-between gap-2"
            >
              <span className="text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                {item.label}
              </span>
              <span
                className="text-[11.5px] font-semibold px-2 py-0.5 rounded"
                style={{
                  backgroundColor: TONE_BG[item.tone],
                  color: TONE_COLOR[item.tone],
                }}
              >
                {item.status}
              </span>
            </div>
          ))}
        </div>
      </section>

      {/* 2. Two-Column Action Grid: Ookla-Style Speedtest + Router Helper */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Ookla-Style Speedtest Card (7 cols) */}
        <section className="panel p-5 lg:col-span-7 flex flex-col justify-between gap-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2">
              <Gauge size={16} style={{ color: 'var(--accent)' }} />
              <div>
                <h2 className="text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                  Speedtest (Download & Upload)
                </h2>
                <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                  Misst automatisch Ping, Download und Upload in Echtzeit
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => onNavigate('speed')}
              className="text-[12px] inline-flex items-center gap-1 cursor-pointer shrink-0"
              style={{ color: 'var(--accent)' }}
            >
              Vollansicht & Verlauf <ArrowRight size={13} />
            </button>
          </div>

          <SpeedtestBench
            running={speedRunning}
            progress={speedProgress}
            latestRecord={latestSpeed}
            baselineMbps={baselineMbps}
            downloadSeries={downloadSeries}
            uploadSeries={uploadSeries}
            telemetry={telemetry}
            router={router}
            variant="compact"
            mode="normal"
            onStart={onStartQuickSpeedtest}
            onCancel={onCancelSpeedtest}
          />

          {/* Compact Before / After Comparison Strip */}
          {latestSpeed && comparison && !speedRunning && (
            <div className="panel-elevated p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                  Letzter Test:{' '}
                  <strong style={{ color: 'var(--text-secondary)' }}>
                    {new Date(latestSpeed.createdAt).toLocaleString('de-DE', {
                      day: '2-digit',
                      month: '2-digit',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </strong>
                </span>
                <span
                  className="text-[11px] font-semibold px-2 py-0.5 rounded"
                  style={{
                    backgroundColor: TONE_BG[comparison.tone],
                    color: TONE_COLOR[comparison.tone],
                  }}
                >
                  {comparison.badge}
                </span>
              </div>

              <p className="text-[12px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                {comparison.explanation}
              </p>

              {baselineMbps !== null && !latestSpeed.isBaseline && (
                <div className="space-y-1.5 pt-2 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span style={{ color: 'var(--text-muted)' }}>Vorher (Referenz)</span>
                      <span className="font-mono-num" style={{ color: 'var(--text-secondary)' }}>
                        {baselineMbps.toFixed(1).replace('.', ',')} Mbit/s
                      </span>
                    </div>
                    <div className="w-full h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--bg-canvas)' }}>
                      <div
                        className="h-full rounded-full"
                        style={{ width: `${baselineBarPct}%`, backgroundColor: 'var(--text-muted)' }}
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span style={{ color: 'var(--text-primary)' }}>Aktuelle Messung</span>
                      <span className="font-mono-num font-medium" style={{ color: 'var(--text-primary)' }}>
                        {latestSpeed.downloadMbps.toFixed(1).replace('.', ',')} Mbit/s
                      </span>
                    </div>
                    <div className="w-full h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--bg-canvas)' }}>
                      <div
                        className="h-full rounded-full"
                        style={{ width: `${latestBarPct}%`, backgroundColor: TONE_COLOR[comparison.tone] }}
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </section>

        {/* Router Launcher & Plain-Language 3-Step Guide (5 cols) */}
        <section className="panel p-5 lg:col-span-5 flex flex-col justify-between gap-4">
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2">
                <Router size={16} style={{ color: 'var(--accent)' }} />
                <div>
                  <h2 className="text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                    Dein Router
                  </h2>
                  <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                    {friendlyRouter}
                    {router?.isp.organization ? ` · ${router.isp.organization}` : ''}
                  </p>
                </div>
              </div>
              {router?.loginUrl && (
                <CheckCircle2 size={15} className="shrink-0 mt-0.5" style={{ color: 'var(--emerald)' }} />
              )}
            </div>

            <button
              type="button"
              onClick={onOpenRouter}
              disabled={!router?.loginUrl}
              className="btn-secondary w-full justify-center py-2.5 text-[13px]"
            >
              <ExternalLink size={14} style={{ color: 'var(--accent)' }} />
              Router öffnen
            </button>

            {/* 3-Step Layman Guide */}
            <div className="pt-3 border-t space-y-3" style={{ borderColor: 'var(--border-subtle)' }}>
              <div className="text-[12px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                Wenn das WLAN langsam ist (3 Schritte):
              </div>

              <ol className="space-y-2.5 text-[12px] m-0 p-0 list-none">
                <li className="flex items-start gap-2.5">
                  <span
                    className="font-mono-num text-[11px] font-semibold w-5 h-5 rounded-full shrink-0 inline-flex items-center justify-center mt-0.5"
                    style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)' }}
                  >
                    1
                  </span>
                  <div style={{ color: 'var(--text-secondary)' }}>
                    <strong style={{ color: 'var(--text-primary)' }}>Kurz messen:</strong>{' '}
                    Starte links den Speedtest, um Download, Upload und Reaktionszeit zu prüfen.
                  </div>
                </li>

                <li className="flex items-start gap-2.5">
                  <span
                    className="font-mono-num text-[11px] font-semibold w-5 h-5 rounded-full shrink-0 inline-flex items-center justify-center mt-0.5"
                    style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)' }}
                  >
                    2
                  </span>
                  <div style={{ color: 'var(--text-secondary)' }}>
                    <strong style={{ color: 'var(--text-primary)' }}>Router neu starten:</strong>{' '}
                    Stecke den Router kurz für 30 Sekunden aus oder starte ihn über <em>„Router öffnen“</em> neu.
                  </div>
                </li>

                <li className="flex items-start gap-2.5">
                  <span
                    className="font-mono-num text-[11px] font-semibold w-5 h-5 rounded-full shrink-0 inline-flex items-center justify-center mt-0.5"
                    style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)' }}
                  >
                    3
                  </span>
                  <div style={{ color: 'var(--text-secondary)' }}>
                    <strong style={{ color: 'var(--text-primary)' }}>Standort & Kanal prüfen:</strong>{' '}
                    Stelle den Router frei (nicht hinter Möbeln) oder wähle in den Router-Einstellungen unter WLAN einen freien Kanal.
                  </div>
                </li>
              </ol>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
