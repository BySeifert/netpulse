import { ArrowDown, ArrowUp, Download, Flag, Trash2 } from 'lucide-react';
import { useState } from 'react';
import type {
  RouterProfile,
  SpeedtestProgressEvent,
  SpeedtestRecord,
  WifiInterfaceTelemetry,
} from '../../../shared/types';
import { api } from '../api/client';
import { SpeedChart } from '../components/SpeedChart';
import { SpeedtestBench } from '../components/SpeedtestBench';

interface SpeedViewProps {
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

const DURATION_OPTIONS = [
  { label: '5 s', hint: 'Kurz', seconds: 5 },
  { label: '8 s', hint: 'Standard', seconds: 8 },
  { label: '12 s', hint: 'Präzise', seconds: 12 },
];

export function SpeedView({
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
}: SpeedViewProps) {
  const [label, setLabel] = useState('');
  const [durationSeconds, setDurationSeconds] = useState(8);
  const [notes, setNotes] = useState('');
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  const selected = records.find((r) => r.id === selectedId) ?? records[records.length - 1] ?? null;
  const latestRecord = records[records.length - 1] ?? null;

  const triggerTest = () => {
    if (running) return;
    const autoLabel =
      label.trim() || `test-${new Date().toTimeString().slice(0, 5).replace(':', '')}`;
    onStartTest({ label: autoLabel, durationSeconds, notes: notes.trim() });
    setLabel('');
    setNotes('');
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    triggerTest();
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

  const bestMbps = records.reduce((m, r) => Math.max(m, r.downloadMbps), 0);
  const bestUploadMbps = records.reduce((m, r) => Math.max(m, r.uploadMbps ?? 0), 0);

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-[18px] font-semibold tracking-tight" style={{ color: 'var(--text-primary)' }}>
            Speedtest & Messverlauf
          </h1>
          <p className="text-[12px]" style={{ color: 'var(--text-secondary)' }}>
            Multi-Stream Durchsatz, Latenz & Bufferbloat inkl. automatischem WLAN-Snapshot
          </p>
        </div>
        <a
          href="/api/speedtests/export.csv"
          download="netpulse-speedtests.csv"
          className="btn-secondary no-underline text-[12px]"
        >
          <Download size={13} />
          CSV exportieren
        </a>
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
        mode="pro"
        onStart={triggerTest}
        onCancel={onCancelTest}
        footer={
          <form onSubmit={handleSubmit} className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
            <div className="md:col-span-4 flex items-center gap-2">
              <label
                htmlFor="speed-label"
                className="text-[11px] font-medium shrink-0"
                style={{ color: 'var(--text-muted)' }}
              >
                Label
              </label>
              <input
                id="speed-label"
                type="text"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="z. B. 5ghz-ch100-80mhz"
                className="input-field w-full h-[30px] text-[12px] font-mono-num"
                disabled={running}
              />
            </div>

            <div className="md:col-span-4 flex items-center gap-2">
              <label
                htmlFor="speed-notes"
                className="text-[11px] font-medium shrink-0"
                style={{ color: 'var(--text-muted)' }}
              >
                Notiz
              </label>
              <input
                id="speed-notes"
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Kontext / Änderung (optional)"
                className="input-field w-full h-[30px] text-[12px]"
                disabled={running}
              />
            </div>

            <div className="md:col-span-4 flex items-center md:justify-end gap-2">
              <span className="text-[11px] font-medium shrink-0" style={{ color: 'var(--text-muted)' }}>
                Phase
              </span>
              <div
                role="group"
                aria-label="Messdauer pro Phase"
                className="h-[30px] p-[2px] rounded-md border inline-flex items-center"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                {DURATION_OPTIONS.map((opt) => {
                  const active = durationSeconds === opt.seconds;
                  return (
                    <button
                      key={opt.seconds}
                      type="button"
                      disabled={running}
                      onClick={() => setDurationSeconds(opt.seconds)}
                      title={`${opt.hint} (${opt.label} je Download/Upload)`}
                      className="h-[24px] px-2.5 rounded-[4px] font-mono-num text-[11px] font-medium cursor-pointer transition-colors disabled:opacity-50"
                      style={{
                        backgroundColor: active ? 'var(--bg-elevated)' : 'transparent',
                        color: active ? 'var(--text-primary)' : 'var(--text-muted)',
                        border: active ? '1px solid var(--border-subtle)' : '1px solid transparent',
                      }}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </form>
        }
      />

      {/* Comparison Chart */}
      <div className="panel p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>
              Vorher-/Nachher-Vergleich
            </h2>
            <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              Download & Upload der letzten Messungen · Gestrichelte Linie zeigt die aktive Referenz
            </p>
          </div>
          <div
            className="font-mono-num flex flex-wrap items-center gap-4 text-[11px]"
            style={{ color: 'var(--text-secondary)' }}
          >
            <span>
              Ref:{' '}
              <strong style={{ color: 'var(--accent)' }}>
                {baselineMbps ? `${baselineMbps.toFixed(1).replace('.', ',')} Mbit/s` : '—'}
              </strong>
            </span>
            <span>
              Peak ↓:{' '}
              <strong style={{ color: 'var(--emerald)' }}>
                {bestMbps ? `${bestMbps.toFixed(1).replace('.', ',')} Mbit/s` : '—'}
              </strong>
            </span>
            {bestUploadMbps > 0 && (
              <span>
                Peak ↑:{' '}
                <strong style={{ color: 'var(--violet)' }}>
                  {bestUploadMbps.toFixed(1).replace('.', ',')} Mbit/s
                </strong>
              </span>
            )}
            <span style={{ color: 'var(--text-muted)' }}>{records.length} Messungen</span>
          </div>
        </div>

        <SpeedChart
          records={records}
          baselineMbps={baselineMbps}
          selectedId={selected?.id ?? null}
          onSelect={(r) => setSelectedId(r.id)}
        />
      </div>

      {/* Measurement Log Table */}
      <div className="panel overflow-hidden">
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
                <th className="py-2.5 px-3 font-semibold">Label</th>
                <th className="py-2.5 px-3 font-semibold text-right">
                  <span className="inline-flex items-center gap-1" style={{ color: 'var(--accent)' }}>
                    <ArrowDown size={11} /> Download
                  </span>
                </th>
                <th className="py-2.5 px-3 font-semibold text-right">
                  <span className="inline-flex items-center gap-1" style={{ color: 'var(--violet)' }}>
                    <ArrowUp size={11} /> Upload
                  </span>
                </th>
                <th className="py-2.5 px-3 font-semibold text-right">Delta</th>
                <th className="py-2.5 px-3 font-semibold text-right">Ping / GW</th>
                <th className="py-2.5 px-3 font-semibold">WLAN-Snapshot</th>
                <th className="py-2.5 px-3 font-semibold">Notiz / Server</th>
                <th className="py-2.5 px-3 font-semibold text-right">Aktionen</th>
              </tr>
            </thead>
            <tbody>
              {[...records].reverse().map((r) => {
                const delta =
                  baselineMbps && !r.isBaseline
                    ? ((r.downloadMbps - baselineMbps) / baselineMbps) * 100
                    : null;
                const isSelected = selected?.id === r.id;

                return (
                  <tr
                    key={r.id}
                    onClick={() => setSelectedId(r.id)}
                    className="border-b cursor-pointer transition-colors table-row-hover"
                    style={{
                      borderColor: 'var(--border-subtle)',
                      backgroundColor: isSelected ? 'var(--bg-elevated)' : undefined,
                    }}
                  >
                    <td className="py-2.5 px-3">
                      <div className="flex items-center gap-2">
                        <span className="font-mono-num font-medium" style={{ color: 'var(--text-primary)' }}>
                          {r.label}
                        </span>
                        {r.isBaseline && (
                          <span
                            className="font-mono-num text-[9.5px] px-1.5 py-0.5 rounded"
                            style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                          >
                            REF
                          </span>
                        )}
                      </div>
                      <div className="font-mono-num text-[10px]" style={{ color: 'var(--text-muted)' }}>
                        {new Date(r.createdAt).toLocaleString('de-DE')}
                      </div>
                    </td>

                    <td
                      className="py-2.5 px-3 text-right font-mono-num font-semibold"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      {r.downloadMbps.toFixed(1).replace('.', ',')}{' '}
                      <span className="text-[10px] font-normal" style={{ color: 'var(--text-muted)' }}>
                        Mbit/s
                      </span>
                    </td>

                    <td
                      className="py-2.5 px-3 text-right font-mono-num font-semibold"
                      style={{ color: r.uploadMbps !== null ? 'var(--violet)' : 'var(--text-muted)' }}
                    >
                      {r.uploadMbps !== null ? (
                        <>
                          {r.uploadMbps.toFixed(1).replace('.', ',')}{' '}
                          <span className="text-[10px] font-normal" style={{ color: 'var(--text-muted)' }}>
                            Mbit/s
                          </span>
                        </>
                      ) : (
                        '—'
                      )}
                    </td>

                    <td className="py-2.5 px-3 text-right font-mono-num">
                      {r.isBaseline ? (
                        <span style={{ color: 'var(--accent)' }}>Referenz</span>
                      ) : delta !== null ? (
                        <span
                          style={{
                            color:
                              delta >= -10 ? 'var(--emerald)' : delta >= -30 ? 'var(--amber)' : 'var(--coral)',
                          }}
                        >
                          {delta >= 0 ? '+' : ''}
                          {delta.toFixed(1).replace('.', ',')}%
                        </span>
                      ) : (
                        <span style={{ color: 'var(--text-muted)' }}>—</span>
                      )}
                    </td>

                    <td
                      className="py-2.5 px-3 text-right font-mono-num text-[11px]"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      {r.latencyMs !== null ? `${Math.round(r.latencyMs)} ms` : '—'}
                      {r.gatewayPingMs !== null ? ` / ${Math.round(r.gatewayPingMs)} ms` : ''}
                    </td>

                    <td
                      className="py-2.5 px-3 font-mono-num text-[11px]"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      {[
                        r.band,
                        r.channel ? `Ch ${r.channel}` : null,
                        r.channelWidthMhz ? `${r.channelWidthMhz}MHz` : null,
                        r.rssiDbm !== null ? `${r.rssiDbm} dBm` : null,
                      ]
                        .filter(Boolean)
                        .join(' · ') || '—'}
                    </td>

                    <td className="py-2.5 px-3 max-w-[210px]">
                      <div
                        className="truncate text-[11px]"
                        style={{ color: 'var(--text-secondary)' }}
                        title={r.notes || r.serverEndpoint}
                      >
                        {r.notes || '—'}
                      </div>
                      <span className="font-mono-num text-[10px] truncate block" style={{ color: 'var(--text-muted)' }}>
                        {r.source === 'imported-csv' ? 'wifi-results.csv' : r.serverEndpoint}
                      </span>
                    </td>

                    <td
                      className="py-2.5 px-3 text-right whitespace-nowrap"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="inline-flex items-center gap-1">
                        {!r.isBaseline && (
                          <button
                            type="button"
                            disabled={busyId === r.id}
                            onClick={() => void handleSetBaseline(r.id)}
                            className="p-1.5 rounded border cursor-pointer transition-colors"
                            style={{
                              backgroundColor: 'var(--bg-elevated)',
                              borderColor: 'var(--border-subtle)',
                              color: 'var(--text-secondary)',
                            }}
                            title="Als neue Referenz (Baseline) setzen"
                          >
                            <Flag size={12} />
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busyId === r.id}
                          onClick={() => void handleDelete(r.id)}
                          className="p-1.5 rounded border cursor-pointer transition-colors"
                          style={{
                            backgroundColor: 'var(--bg-elevated)',
                            borderColor: 'var(--border-subtle)',
                            color: 'var(--text-muted)',
                          }}
                          title="Messung löschen"
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
