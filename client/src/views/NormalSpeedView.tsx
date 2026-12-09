import { Activity, ArrowDown, ArrowUp, Flag, Trash2 } from 'lucide-react';
import { useState } from 'react';
import type {
  RouterProfile,
  SpeedtestProgressEvent,
  SpeedtestRecord,
  WifiInterfaceTelemetry,
} from '../../../shared/types';
import { api } from '../api/client';
import { SpeedtestBench } from '../components/SpeedtestBench';
import { evaluateSpeedComparison, type HealthTone } from '../utils/connectionHealth';

interface NormalSpeedViewProps {
  records: SpeedtestRecord[];
  baselineMbps: number | null;
  running: boolean;
  progress: SpeedtestProgressEvent | null;
  downloadSeries: number[];
  uploadSeries: number[];
  telemetry: WifiInterfaceTelemetry | null;
  router: RouterProfile | null;
  onStartTest: (params: { label: string; durationSeconds?: number; notes?: string }) => void;
  onCancelTest: () => void;
  onReload: () => Promise<void>;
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

export function NormalSpeedView({
  records,
  baselineMbps,
  running,
  progress,
  downloadSeries,
  uploadSeries,
  telemetry,
  router,
  onStartTest,
  onCancelTest,
  onReload,
}: NormalSpeedViewProps) {
  const [label, setLabel] = useState('');
  const [busyId, setBusyId] = useState<number | null>(null);

  const latestRecord = records[records.length - 1] ?? null;

  const triggerRun = () => {
    if (running) return;
    const chosen =
      label.trim() || `Messung ${new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}`;
    onStartTest({ label: chosen, notes: '' });
    setLabel('');
  };

  const handleSetBaseline = async (id: number) => {
    setBusyId(id);
    try {
      await api.updateSpeedtest(id, { isBaseline: true });
      await onReload();
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (id: number) => {
    setBusyId(id);
    try {
      await api.deleteSpeedtest(id);
      await onReload();
    } finally {
      setBusyId(null);
    }
  };

  const maxMbps = Math.max(100, ...records.map((r) => r.downloadMbps));

  return (
    <div className="space-y-5 max-w-[980px] mx-auto">
      <div>
        <h1 className="text-[19px] font-semibold tracking-tight" style={{ color: 'var(--text-primary)' }}>
          Speedtest
        </h1>
        <p className="text-[12.5px]" style={{ color: 'var(--text-secondary)' }}>
          Echtzeit-Messung für Download, Upload und Reaktionszeit deiner Verbindung
        </p>
      </div>

      {/* Unified Precision Speedtest Bench */}
      <SpeedtestBench
        running={running}
        progress={progress}
        latestRecord={latestRecord}
        baselineMbps={baselineMbps}
        downloadSeries={downloadSeries}
        uploadSeries={uploadSeries}
        telemetry={telemetry}
        router={router}
        variant="full"
        mode="normal"
        onStart={triggerRun}
        onCancel={onCancelTest}
        footer={
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 flex-1 min-w-[220px]">
              <label
                htmlFor="normal-speed-label"
                className="text-[11.5px] font-medium shrink-0"
                style={{ color: 'var(--text-muted)' }}
              >
                Raum / Bezeichnung
              </label>
              <input
                id="normal-speed-label"
                type="text"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    triggerRun();
                  }
                }}
                placeholder="Optional (z. B. Wohnzimmer, Büro)"
                className="input-field h-[30px] text-[12px] w-full max-w-[300px]"
                disabled={running}
              />
            </div>
            <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              Enter startet die Messung
            </span>
          </div>
        }
      />

      {/* Clean Friendly Comparison History */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between px-0.5">
          <h2 className="text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>
            Bisherige Messungen
          </h2>
          <span className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
            {records.length} {records.length === 1 ? 'Messung' : 'Messungen'}
          </span>
        </div>

        {records.length === 0 ? (
          <div className="panel p-8 text-center text-[13px]" style={{ color: 'var(--text-muted)' }}>
            Noch keine Messungen vorhanden. Klicke oben auf „Test starten“, um deine erste Messung durchzuführen.
          </div>
        ) : (
          [...records].reverse().map((r) => {
            const verdict = evaluateSpeedComparison(r.downloadMbps, baselineMbps, r.isBaseline);
            const barWidth = Math.max(4, Math.min(100, Math.round((r.downloadMbps / maxMbps) * 100)));

            return (
              <div key={r.id} className="panel p-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[13.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                        {r.label}
                      </span>
                      <span
                        className="text-[11px] font-semibold px-2 py-0.5 rounded"
                        style={{
                          backgroundColor: r.isBaseline ? 'var(--accent-soft)' : TONE_BG[verdict.tone],
                          color: r.isBaseline ? 'var(--accent)' : TONE_COLOR[verdict.tone],
                        }}
                      >
                        {verdict.badge}
                      </span>
                    </div>
                    <div className="text-[11.5px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                      {new Date(r.createdAt).toLocaleString('de-DE', {
                        day: '2-digit',
                        month: '2-digit',
                        year: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </div>
                  </div>

                  {/* Download + Upload + Ping Values */}
                  <div className="flex flex-wrap items-center gap-4 shrink-0">
                    <div className="flex items-center gap-4">
                      {/* Download */}
                      <div className="text-right">
                        <div
                          className="inline-flex items-center gap-1 text-[10px] uppercase tracking-[0.05em]"
                          style={{ color: 'var(--accent)' }}
                        >
                          <ArrowDown size={11} /> Download
                        </div>
                        <div>
                          <span
                            className="font-mono-num text-[17px] font-semibold"
                            style={{ color: 'var(--text-primary)' }}
                          >
                            {r.downloadMbps.toFixed(1).replace('.', ',')}
                          </span>{' '}
                          <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                            Mbit/s
                          </span>
                        </div>
                      </div>

                      {/* Upload */}
                      <div className="text-right">
                        <div
                          className="inline-flex items-center gap-1 text-[10px] uppercase tracking-[0.05em]"
                          style={{ color: 'var(--violet)' }}
                        >
                          <ArrowUp size={11} /> Upload
                        </div>
                        <div>
                          <span
                            className="font-mono-num text-[17px] font-semibold"
                            style={{ color: 'var(--text-primary)' }}
                          >
                            {r.uploadMbps !== null ? r.uploadMbps.toFixed(1).replace('.', ',') : '—'}
                          </span>
                          {r.uploadMbps !== null && (
                            <span className="text-[11px] ml-1" style={{ color: 'var(--text-muted)' }}>
                              Mbit/s
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Ping */}
                      {r.latencyMs !== null && (
                        <div className="text-right hidden sm:block">
                          <div
                            className="inline-flex items-center gap-1 text-[10px] uppercase tracking-[0.05em]"
                            style={{ color: 'var(--emerald)' }}
                          >
                            <Activity size={10} /> Ping
                          </div>
                          <div>
                            <span
                              className="font-mono-num text-[14px] font-medium"
                              style={{ color: 'var(--text-secondary)' }}
                            >
                              {Math.round(r.latencyMs)}
                            </span>{' '}
                            <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                              ms
                            </span>
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="inline-flex items-center gap-1">
                      {!r.isBaseline && (
                        <button
                          type="button"
                          disabled={busyId === r.id}
                          onClick={() => void handleSetBaseline(r.id)}
                          className="p-1.5 rounded border cursor-pointer"
                          style={{
                            backgroundColor: 'var(--bg-elevated)',
                            borderColor: 'var(--border-subtle)',
                            color: 'var(--text-secondary)',
                          }}
                          title="Als Vergleichswert (Referenz) festlegen"
                        >
                          <Flag size={12} />
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busyId === r.id}
                        onClick={() => void handleDelete(r.id)}
                        className="p-1.5 rounded border cursor-pointer"
                        style={{
                          backgroundColor: 'var(--bg-elevated)',
                          borderColor: 'var(--border-subtle)',
                          color: 'var(--text-muted)',
                        }}
                        title="Messung entfernen"
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </div>
                </div>

                {/* Clean Proportional Bar */}
                <div
                  className="w-full h-[3px] rounded-full overflow-hidden"
                  style={{ backgroundColor: 'var(--bg-elevated)' }}
                >
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${barWidth}%`,
                      backgroundColor: r.isBaseline ? 'var(--accent)' : TONE_COLOR[verdict.tone],
                    }}
                  />
                </div>

                <p className="text-[12px]" style={{ color: 'var(--text-secondary)' }}>
                  {verdict.explanation}
                </p>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
