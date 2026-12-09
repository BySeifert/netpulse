import { AlertTriangle, CheckCircle2, Info, Radar, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import type { SpectrumScanResult } from '../../../shared/types';
import { SpectrumChart } from '../components/SpectrumChart';

interface SpectrumViewProps {
  spectrum: SpectrumScanResult | null;
  loading: boolean;
  onScan: (active: boolean) => void;
}

export function SpectrumView({ spectrum, loading, onScan }: SpectrumViewProps) {
  const [band, setBand] = useState<'5 GHz' | '2.4 GHz'>('5 GHz');

  const channels =
    band === '2.4 GHz' ? (spectrum?.channels24 ?? []) : (spectrum?.channels5 ?? []);

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[18px] font-semibold tracking-tight" style={{ color: 'var(--text-primary)' }}>
            Spektrum & Kanalbelegung
          </h1>
          <p className="text-[12px]" style={{ color: 'var(--text-secondary)' }}>
            Lokale BSSID-Umgebungsanalyse inkl. EU-5-GHz-Leistungsgrenzen (200 mW vs. 1000 mW DFS)
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={loading}
            onClick={() => onScan(false)}
            className="btn-secondary"
          >
            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
            Cache lesen
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={() => onScan(true)}
            className="btn-primary"
          >
            <Radar size={13} />
            Aktiver WlanScan
          </button>
        </div>
      </div>

      {/* Recommendations Strip */}
      {spectrum && spectrum.recommendations.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {spectrum.recommendations.map((rec) => {
            const Icon =
              rec.severity === 'warning'
                ? AlertTriangle
                : rec.severity === 'optimal'
                  ? CheckCircle2
                  : Info;
            const accent =
              rec.severity === 'warning'
                ? 'var(--amber)'
                : rec.severity === 'optimal'
                  ? 'var(--emerald)'
                  : 'var(--accent)';

            return (
              <div key={rec.band} className="panel p-3.5 flex items-start gap-3">
                <Icon size={16} className="shrink-0 mt-0.5" style={{ color: accent }} />
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-[12px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                      Empfehlung {rec.band}
                    </span>
                    <span
                      className="font-mono-num text-[10.5px] px-1.5 py-0.5 rounded"
                      style={{
                        backgroundColor: 'var(--bg-elevated)',
                        color: accent,
                      }}
                    >
                      Kanal {rec.recommendedChannel}
                    </span>
                  </div>
                  <p className="text-[11.5px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                    {rec.reason}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Spectrum Chart Panel */}
      <div className="panel p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex rounded-md p-0.5 border" style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-canvas)' }}>
            {(['5 GHz', '2.4 GHz'] as const).map((b) => (
              <button
                key={b}
                type="button"
                onClick={() => setBand(b)}
                className="px-3 py-1 rounded text-[12px] font-mono-num font-medium cursor-pointer transition-colors"
                style={{
                  backgroundColor: band === b ? 'var(--bg-elevated)' : 'transparent',
                  color: band === b ? 'var(--text-primary)' : 'var(--text-muted)',
                }}
              >
                {b}
              </button>
            ))}
          </div>

          <div className="font-mono-num text-[11px]" style={{ color: 'var(--text-muted)' }}>
            {spectrum
              ? `Scan: ${new Date(spectrum.timestamp).toLocaleTimeString('de-DE')} · ${spectrum.networks.length} BSSID(s) erkannt`
              : 'Lade Scan...'}
          </div>
        </div>

        <SpectrumChart
          band={band}
          channels={channels}
          networks={spectrum?.networks ?? []}
          currentChannel={spectrum?.currentBand === band ? spectrum.currentChannel : null}
        />

        {spectrum?.scanNote && (
          <div
            className="px-3 py-2 rounded border text-[11px] flex items-center gap-2"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-secondary)',
            }}
          >
            <Info size={13} className="shrink-0" style={{ color: 'var(--accent)' }} />
            <span>{spectrum.scanNote}</span>
          </div>
        )}
      </div>

      {/* Detected BSSID Table */}
      <div className="panel overflow-hidden">
        <div
          className="px-4 py-2.5 border-b flex items-center justify-between"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <h2 className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>
            Sichtbare Access Points (BSSID)
          </h2>
          <span className="font-mono-num text-[11px]" style={{ color: 'var(--text-muted)' }}>
            {spectrum?.networks.length ?? 0} Einträge
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-[12px]">
            <thead>
              <tr
                className="border-b text-[10px] uppercase tracking-[0.06em]"
                style={{
                  borderColor: 'var(--border-subtle)',
                  backgroundColor: 'var(--bg-elevated)',
                  color: 'var(--text-muted)',
                }}
              >
                <th className="py-2 px-3 font-semibold">SSID</th>
                <th className="py-2 px-3 font-semibold">BSSID</th>
                <th className="py-2 px-3 font-semibold">Band / Kanal</th>
                <th className="py-2 px-3 font-semibold text-right">Signal</th>
                <th className="py-2 px-3 font-semibold">Standard</th>
                <th className="py-2 px-3 font-semibold">Sicherheit</th>
              </tr>
            </thead>
            <tbody>
              {(spectrum?.networks ?? []).map((n, idx) => (
                <tr
                  key={`${n.bssid}-${idx}`}
                  className="border-b"
                  style={{
                    borderColor: 'var(--border-subtle)',
                    backgroundColor: n.isCurrent ? 'var(--emerald-soft)' : 'transparent',
                  }}
                >
                  <td className="py-2 px-3 font-medium" style={{ color: 'var(--text-primary)' }}>
                    {n.ssid}
                    {n.isCurrent && (
                      <span
                        className="ml-2 font-mono-num text-[9.5px] px-1.5 py-0.5 rounded"
                        style={{ backgroundColor: 'var(--emerald-soft)', color: 'var(--emerald)' }}
                      >
                        AKTIV
                      </span>
                    )}
                  </td>
                  <td className="py-2 px-3 font-mono-num text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                    {n.bssid}
                  </td>
                  <td className="py-2 px-3 font-mono-num text-[11px]" style={{ color: 'var(--text-primary)' }}>
                    {n.band} · Ch {n.channel}
                  </td>
                  <td className="py-2 px-3 text-right font-mono-num text-[11px]">
                    <span style={{ color: n.rssiDbm >= -65 ? 'var(--emerald)' : n.rssiDbm >= -75 ? 'var(--amber)' : 'var(--coral)' }}>
                      {n.rssiDbm} dBm
                    </span>{' '}
                    <span style={{ color: 'var(--text-muted)' }}>({n.signalPercent}%)</span>
                  </td>
                  <td className="py-2 px-3 font-mono-num text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                    {n.radioType}
                  </td>
                  <td className="py-2 px-3 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                    {n.authentication} {n.cipher ? `(${n.cipher})` : ''}
                  </td>
                </tr>
              ))}
              {(!spectrum || spectrum.networks.length === 0) && (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-[12px]" style={{ color: 'var(--text-muted)' }}>
                    Keine Netzwerke gefunden. Klicke auf „Aktiver WlanScan“.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
