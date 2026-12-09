import {
  ArrowRight,
  ExternalLink,
  Gauge,
  Globe,
  RefreshCw,
  Router,
  ShieldCheck,
  Signal,
  Wifi,
} from 'lucide-react';
import type {
  AuditOverview,
  RouterProfile,
  SpeedtestRecord,
  TelemetryPoint,
  WifiInterfaceTelemetry,
} from '../../../shared/types';
import { MetricTile } from '../components/MetricTile';
import type { NavTab } from '../components/Sidebar';
import { SignalChart } from '../components/SignalChart';

interface OverviewViewProps {
  telemetry: WifiInterfaceTelemetry | null;
  history: TelemetryPoint[];
  router: RouterProfile | null;
  routerLoading: boolean;
  speedtests: SpeedtestRecord[];
  baselineMbps: number | null;
  audit: AuditOverview | null;
  onRefreshRouter: () => void;
  onOpenRouter: () => void;
  onNavigate: (tab: NavTab) => void;
  onQuickSpeedtest: () => void;
}

function getSignalTone(rssi: number | null): 'emerald' | 'amber' | 'coral' | 'neutral' {
  if (rssi === null) return 'neutral';
  if (rssi >= -62) return 'emerald';
  if (rssi >= -72) return 'amber';
  return 'coral';
}

export function OverviewView({
  telemetry,
  history,
  router,
  routerLoading,
  speedtests,
  baselineMbps,
  audit,
  onRefreshRouter,
  onOpenRouter,
  onNavigate,
  onQuickSpeedtest,
}: OverviewViewProps) {
  const latestSpeed = speedtests[speedtests.length - 1] ?? null;
  const speedDeltaPct =
    latestSpeed && baselineMbps && !latestSpeed.isBaseline
      ? ((latestSpeed.downloadMbps - baselineMbps) / baselineMbps) * 100
      : null;

  const isLowPowerDfs =
    telemetry?.band === '5 GHz' &&
    telemetry.channel !== null &&
    telemetry.channel >= 52 &&
    telemetry.channel <= 64;

  const channelTone = isLowPowerDfs
    ? 'amber'
    : telemetry?.euPowerLimitMw === 1000
      ? 'emerald'
      : 'neutral';

  return (
    <div className="space-y-4">
      {/* Page Header */}
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-[18px] font-semibold tracking-tight" style={{ color: 'var(--text-primary)' }}>
            Netzwerk-Übersicht
          </h1>
          <p className="text-[12px]" style={{ color: 'var(--text-secondary)' }}>
            Echtzeit-Telemetrie der Windows-WLAN-Schnittstelle, Router-Erkennung und Audit-Status
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={onQuickSpeedtest} className="btn-primary">
            <Gauge size={14} />
            Speedtest starten
          </button>
        </div>
      </div>

      {/* Top 4 Precision KPI Tiles */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        <MetricTile
          label="Signalpegel (RSSI)"
          value={telemetry?.rssiDbm !== null && telemetry?.rssiDbm !== undefined ? `${telemetry.rssiDbm}` : '—'}
          unit="dBm"
          tone={getSignalTone(telemetry?.rssiDbm ?? null)}
          badge={telemetry?.signalPercent !== null && telemetry?.signalPercent !== undefined ? `${telemetry.signalPercent}%` : undefined}
          sublabel={
            telemetry?.connected
              ? `SSID: ${telemetry.ssid} · ${telemetry.authentication || 'WPA2'}`
              : 'Kein WLAN verbunden'
          }
          icon={<Signal size={14} />}
        />

        <MetricTile
          label="PHY Link-Rate (Rx / Tx)"
          value={
            telemetry?.rxRateMbps !== null && telemetry?.rxRateMbps !== undefined
              ? `${telemetry.rxRateMbps} / ${telemetry.txRateMbps ?? '—'}`
              : '—'
          }
          unit="Mbit/s"
          tone="accent"
          badge={telemetry?.wifiStandard ? telemetry.wifiStandard.split(' ')[0] + ' ' + (telemetry.wifiStandard.split(' ')[1] ?? '') : undefined}
          sublabel={telemetry?.wifiStandard || 'Standard nicht erkannt'}
          icon={<Wifi size={14} />}
        />

        <MetricTile
          label="Aktiver Funkkanal"
          value={telemetry?.channel !== null && telemetry?.channel !== undefined ? `Ch ${telemetry.channel}` : '—'}
          unit={telemetry?.band && telemetry.band !== 'Unknown' ? telemetry.band : ''}
          tone={channelTone}
          badge={
            telemetry?.euPowerLimitMw
              ? `${telemetry.isDfsChannel ? 'DFS · ' : ''}${telemetry.euPowerLimitMw} mW`
              : undefined
          }
          sublabel={
            telemetry?.channelWidthMhz
              ? `Breite: ${telemetry.channelWidthMhz} MHz (${telemetry.channelWidthSource === 'audit' ? 'Audit' : 'PHY-Schätzung'})`
              : 'Kanalbreite unbekannt'
          }
        />

        <MetricTile
          label="Letzter Durchsatz"
          value={
            latestSpeed
              ? latestSpeed.uploadMbps !== null
                ? `↓ ${latestSpeed.downloadMbps.toFixed(0)} · ↑ ${latestSpeed.uploadMbps.toFixed(0)}`
                : latestSpeed.downloadMbps.toFixed(1)
              : '—'
          }
          unit="Mbit/s"
          tone={
            speedDeltaPct === null
              ? 'neutral'
              : speedDeltaPct >= -10
                ? 'emerald'
                : speedDeltaPct >= -30
                  ? 'amber'
                  : 'coral'
          }
          badge={
            speedDeltaPct !== null
              ? `${speedDeltaPct >= 0 ? '+' : ''}${speedDeltaPct.toFixed(1)}%`
              : latestSpeed?.isBaseline
                ? 'BASELINE'
                : undefined
          }
          sublabel={
            latestSpeed
              ? `${latestSpeed.label} · Baseline: ${baselineMbps?.toFixed(1) ?? '—'} Mbit/s`
              : 'Noch keine Messung'
          }
          icon={<Gauge size={14} />}
        />
      </div>

      {/* Main 2-Column Engineering Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Live Telemetry Chart (8 cols) */}
        <div className="panel p-4 lg:col-span-8 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                Live Signal- & Link-Stabilität
              </h2>
              <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                Kontinuierliche Abtastung über Windows netsh WLAN & Gateway-ICMP (2,5s Takt)
              </p>
            </div>
            <span className="font-mono-num text-[11px]" style={{ color: 'var(--text-secondary)' }}>
              GW RTT:{' '}
              <strong style={{ color: 'var(--text-primary)' }}>
                {telemetry?.gatewayPingMs !== null && telemetry?.gatewayPingMs !== undefined
                  ? `${telemetry.gatewayPingMs} ms`
                  : '—'}
              </strong>
            </span>
          </div>

          <SignalChart history={history} height={210} />

          {/* Compact Interface Metadata Strip */}
          <div
            className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t text-[11px]"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <div>
              <div style={{ color: 'var(--text-muted)' }}>AP BSSID</div>
              <div className="font-mono-num mt-0.5 truncate" style={{ color: 'var(--text-primary)' }}>
                {telemetry?.bssid || '—'}
              </div>
            </div>
            <div>
              <div style={{ color: 'var(--text-muted)' }}>Client MAC</div>
              <div className="font-mono-num mt-0.5 truncate" style={{ color: 'var(--text-primary)' }}>
                {telemetry?.macAddress || '—'}
              </div>
            </div>
            <div>
              <div style={{ color: 'var(--text-muted)' }}>Sicherheit</div>
              <div className="font-mono-num mt-0.5 truncate" style={{ color: 'var(--text-primary)' }}>
                {telemetry?.authentication ? `${telemetry.authentication} (${telemetry.cipher})` : '—'}
              </div>
            </div>
            <div>
              <div style={{ color: 'var(--text-muted)' }}>Schnittstelle</div>
              <div className="font-mono-num mt-0.5 truncate" style={{ color: 'var(--text-primary)' }}>
                {telemetry?.interfaceName || 'WLAN'}
              </div>
            </div>
          </div>
        </div>

        {/* Router & ISP Detection Card (4 cols) */}
        <div className="panel p-4 lg:col-span-4 flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2">
                <Router size={16} style={{ color: 'var(--accent)' }} />
                <div>
                  <h2 className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                    Router & WAN-Uplink
                  </h2>
                  <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    Automatische Gateway- & HTTP-Erkennung
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onRefreshRouter}
                disabled={routerLoading}
                className="p-1.5 rounded cursor-pointer border"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-secondary)',
                }}
                title="Router & ISP neu abfragen"
              >
                <RefreshCw size={12} className={routerLoading ? 'animate-spin' : ''} />
              </button>
            </div>

            {/* Detected Router Box */}
            <div className="panel-elevated p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[13px] font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
                  {router?.detectedModel || 'Wird erkannt...'}
                </span>
                {router?.httpStatus && (
                  <span
                    className="font-mono-num text-[10px] px-1.5 py-0.5 rounded shrink-0"
                    style={{ backgroundColor: 'var(--emerald-soft)', color: 'var(--emerald)' }}
                  >
                    HTTP {router.httpStatus}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-2 gap-y-1.5 gap-x-2 text-[11px]">
                <span style={{ color: 'var(--text-muted)' }}>Gateway-IP</span>
                <span className="font-mono-num text-right" style={{ color: 'var(--text-primary)' }}>
                  {router?.gatewayIp || '—'}
                </span>

                <span style={{ color: 'var(--text-muted)' }}>Router-MAC</span>
                <span className="font-mono-num text-right truncate" style={{ color: 'var(--text-secondary)' }}>
                  {router?.gatewayMac || '—'}
                </span>

                <span style={{ color: 'var(--text-muted)' }}>Hersteller / OUI</span>
                <span className="text-right truncate" style={{ color: 'var(--text-secondary)' }}>
                  {router?.manufacturer || '—'}
                </span>

                {router?.firmwareVersion && (
                  <>
                    <span style={{ color: 'var(--text-muted)' }}>Firmware</span>
                    <span
                      className="font-mono-num text-right truncate"
                      style={{ color: 'var(--text-secondary)' }}
                      title={router.firmwareVersion}
                    >
                      {router.firmwareVersion}
                    </span>
                  </>
                )}
              </div>
            </div>

            {/* ISP / Public IP Box */}
            <div className="panel-elevated p-3 space-y-1.5 text-[11px]">
              <div className="flex items-center gap-1.5 font-medium" style={{ color: 'var(--text-primary)' }}>
                <Globe size={12} style={{ color: 'var(--text-muted)' }} />
                <span>Internet-Provider (WAN)</span>
              </div>
              <div className="grid grid-cols-2 gap-y-1 gap-x-2">
                <span style={{ color: 'var(--text-muted)' }}>Provider</span>
                <span className="text-right truncate" style={{ color: 'var(--text-primary)' }}>
                  {router?.isp.organization || 'Nicht erreichbar'}
                </span>
                <span style={{ color: 'var(--text-muted)' }}>ASN / Öffentl. IP</span>
                <span className="font-mono-num text-right truncate" style={{ color: 'var(--text-secondary)' }}>
                  {router?.isp.asn ? `${router.isp.asn} · ` : ''}
                  {router?.isp.publicIp || '—'}
                </span>
                {(router?.isp.city || router?.isp.colo) && (
                  <>
                    <span style={{ color: 'var(--text-muted)' }}>Standort / PoP</span>
                    <span className="font-mono-num text-right truncate" style={{ color: 'var(--text-secondary)' }}>
                      {[router?.isp.city, router?.isp.country, router?.isp.colo].filter(Boolean).join(' · ')}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Direct Router Launcher */}
          <div className="space-y-2 pt-2 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
            <button
              type="button"
              onClick={onOpenRouter}
              disabled={!router?.loginUrl}
              className="btn-primary w-full justify-center py-2"
            >
              <ExternalLink size={14} />
              Router-Oberfläche im Browser öffnen
            </button>
            <div className="text-[11px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
              <div>
                <strong style={{ color: 'var(--text-secondary)' }}>Hinweis:</strong>{' '}
                {router?.adminPathHint || 'Standard-Gateway im Browser öffnen'}
              </div>
              <div className="font-mono-num mt-0.5 truncate" title={router?.wifiSettingsPath}>
                Pfad: {router?.wifiSettingsPath || 'WLAN -> Einstellungen'}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Summary Row: Speed History Preview & Audit Rollback Status */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Recent Benchmarks */}
        <div className="panel p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>
              Aktuelle Messreihe
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('speed')}
              className="text-[11px] inline-flex items-center gap-1 cursor-pointer"
              style={{ color: 'var(--accent)' }}
            >
              Alle Messungen <ArrowRight size={12} />
            </button>
          </div>
          <div className="space-y-1.5">
            {speedtests.slice(-4).map((r) => {
              const delta =
                baselineMbps && !r.isBaseline
                  ? ((r.downloadMbps - baselineMbps) / baselineMbps) * 100
                  : null;
              return (
                <div
                  key={r.id}
                  className="flex items-center justify-between px-3 py-2 rounded border text-[12px]"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  <div className="min-w-0">
                    <div className="font-mono-num font-medium truncate" style={{ color: 'var(--text-primary)' }}>
                      {r.label}
                    </div>
                    <div className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
                      {[r.band, r.channel ? `Ch ${r.channel}` : null, r.channelWidthMhz ? `${r.channelWidthMhz} MHz` : null]
                        .filter(Boolean)
                        .join(' · ') || r.notes}
                    </div>
                  </div>
                  <div className="text-right shrink-0 ml-3">
                    <div className="font-mono-num font-semibold" style={{ color: 'var(--text-primary)' }}>
                      ↓ {r.downloadMbps.toFixed(1)}
                      {r.uploadMbps !== null ? (
                        <span className="ml-1.5" style={{ color: 'var(--violet)' }}>
                          ↑ {r.uploadMbps.toFixed(1)}
                        </span>
                      ) : null}{' '}
                      <span className="text-[10.5px] font-normal" style={{ color: 'var(--text-muted)' }}>
                        Mbit/s
                      </span>
                    </div>
                    <div
                      className="font-mono-num text-[10px]"
                      style={{
                        color: r.isBaseline
                          ? 'var(--accent)'
                          : delta !== null && delta >= -10
                            ? 'var(--emerald)'
                            : delta !== null && delta >= -30
                              ? 'var(--amber)'
                              : 'var(--coral)',
                      }}
                    >
                      {r.isBaseline
                        ? 'BASELINE'
                        : delta !== null
                          ? `${delta >= 0 ? '+' : ''}${delta.toFixed(1)}%`
                          : '—'}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Audit & Rollback Quick Status */}
        <div className="panel p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ShieldCheck size={15} style={{ color: 'var(--emerald)' }} />
              <h2 className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                Audit & Rollback-Bereitschaft
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('audit')}
              className="text-[11px] inline-flex items-center gap-1 cursor-pointer"
              style={{ color: 'var(--accent)' }}
            >
              Audit öffnen <ArrowRight size={12} />
            </button>
          </div>

          {audit && audit.rollbackChecklist.length > 0 ? (
            <div className="space-y-2">
              <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                {audit.rollbackChecklist.length} dauerhaft geänderte Router-Parameter gegenüber dem Backup dokumentiert:
              </p>
              {audit.rollbackChecklist.map((item) => (
                <div
                  key={item.parameter}
                  className="px-3 py-2 rounded border text-[12px] flex items-center justify-between gap-2"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  <div className="min-w-0">
                    <div className="font-medium truncate" style={{ color: 'var(--text-primary)' }}>
                      {item.parameter}
                    </div>
                    <div className="font-mono-num text-[10px] truncate" style={{ color: 'var(--text-muted)' }}>
                      {item.routerPath}
                    </div>
                  </div>
                  <div className="font-mono-num text-[11px] shrink-0 text-right">
                    <span style={{ color: 'var(--text-muted)' }}>{item.restoreValue}</span>
                    <span className="mx-1.5" style={{ color: 'var(--text-muted)' }}>→</span>
                    <span style={{ color: 'var(--emerald)' }}>{item.currentValue}</span>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="text-[12px] py-6 text-center" style={{ color: 'var(--text-muted)' }}>
              Alle dokumentierten Router-Parameter entsprechen dem Backup-Ausgangszustand.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
