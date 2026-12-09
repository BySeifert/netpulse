import {
  Activity,
  ArrowDown,
  ArrowUp,
  Play,
  RotateCcw,
  Server,
  Square,
} from 'lucide-react';
import { type ReactNode, useMemo, useState } from 'react';
import type {
  RouterProfile,
  SpeedtestProgressEvent,
  SpeedtestRecord,
  WifiInterfaceTelemetry,
} from '../../../shared/types';

interface SpeedtestBenchProps {
  running: boolean;
  progress: SpeedtestProgressEvent | null;
  latestRecord: SpeedtestRecord | null;
  baselineMbps?: number | null;
  downloadSeries: number[];
  uploadSeries: number[];
  telemetry?: WifiInterfaceTelemetry | null;
  router?: RouterProfile | null;
  variant?: 'full' | 'compact';
  mode?: 'pro' | 'normal';
  onStart: () => void;
  onCancel?: () => void;
  footer?: ReactNode;
}

function formatNumDe(val: number | null | undefined, decimals = 1): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  return val.toFixed(decimals).replace('.', ',');
}

function formatBytesMb(bytes: number | null | undefined): string | null {
  if (!bytes || bytes <= 0) return null;
  const mb = bytes / 1_000_000;
  return mb >= 100 ? `${Math.round(mb)} MB` : `${mb.toFixed(1).replace('.', ',')} MB`;
}

function getBufferbloatColor(idleMs: number | null, loadedMs: number | null): string {
  if (loadedMs === null) return 'var(--text-muted)';
  const delta = idleMs !== null ? loadedMs - idleMs : loadedMs;
  if (delta <= 35) return 'var(--emerald)';
  if (delta <= 110) return 'var(--amber)';
  return 'var(--coral)';
}

function getNormalVerdict(
  downloadMbps: number | null,
  uploadMbps: number | null,
  pingMs: number | null,
): { label: string; detail: string; color: string; bg: string } | null {
  if (downloadMbps === null) return null;
  if (downloadMbps >= 250 && (pingMs === null || pingMs <= 45)) {
    return {
      label: 'Sehr schnell',
      detail: 'Optimal für 4K-Streaming, große Downloads und flüssige Video-Calls.',
      color: 'var(--emerald)',
      bg: 'var(--emerald-soft)',
    };
  }
  if (downloadMbps >= 100) {
    return {
      label: 'Schnell & stabil',
      detail:
        uploadMbps !== null && uploadMbps >= 25
          ? 'Bestens geeignet für 4K-Streaming, Homeoffice und Cloud-Uploads.'
          : 'Gut geeignet für 4K-Streaming, Alltag und parallele Geräte.',
      color: 'var(--emerald)',
      bg: 'var(--emerald-soft)',
    };
  }
  if (downloadMbps >= 35) {
    return {
      label: 'Alltagstauglich',
      detail: 'Ausreichend für HD-/4K-Streaming und Video-Calls auf mehreren Geräten.',
      color: 'var(--amber)',
      bg: 'var(--amber-soft)',
    };
  }
  return {
    label: 'Eingeschränkt',
    detail: 'Niedrige Bandbreite — bei großen Downloads oder mehreren Streams spürbar langsamer.',
    color: 'var(--coral)',
    bg: 'var(--coral-soft)',
  };
}

function pickNiceCeiling(rawMax: number): number {
  const candidates = [25, 50, 100, 150, 200, 300, 400, 600, 800, 1000, 1250, 1500, 2000];
  for (const c of candidates) {
    if (rawMax * 1.15 <= c) return c;
  }
  return Math.ceil((rawMax * 1.15) / 500) * 500;
}

interface ThroughputOscilloscopeProps {
  downloadSeries: number[];
  uploadSeries: number[];
  baselineMbps?: number | null;
  running: boolean;
  activePhase: 'ping' | 'download' | 'upload' | null;
  liveMbps: number | null;
  phaseDurationSeconds: number;
  height?: number;
  compact?: boolean;
}

function ThroughputOscilloscope({
  downloadSeries,
  uploadSeries,
  baselineMbps,
  running,
  activePhase,
  liveMbps,
  phaseDurationSeconds,
  height = 182,
  compact = false,
}: ThroughputOscilloscopeProps) {
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);

  const width = compact ? 520 : 580;
  const pad = { top: 14, right: 14, bottom: 24, left: 44 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const hasData = downloadSeries.length > 0 || uploadSeries.length > 0;

  // Dynamic Y-axis scaling: while running, scale tightly to the live samples so
  // the real-time curve fills the viewport cleanly instead of sitting flat at the bottom.
  const maxSample = useMemo(() => {
    const livePeak = Math.max(0, ...downloadSeries, ...uploadSeries, liveMbps ?? 0);
    if (running) {
      return Math.max(20, livePeak);
    }
    return Math.max(40, livePeak, baselineMbps ?? 0);
  }, [baselineMbps, downloadSeries, liveMbps, running, uploadSeries]);

  const ceiling = pickNiceCeiling(maxSample);
  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(ceiling * f));

  // Expected samples per phase (~160ms tick rate)
  const expectedTicks = Math.max(18, Math.round((phaseDurationSeconds * 1000) / 160));
  const dlSlotCount = Math.max(
    running && activePhase === 'download' ? expectedTicks : downloadSeries.length - 1,
    1,
  );
  const ulSlotCount = Math.max(
    running && activePhase === 'upload' ? expectedTicks : uploadSeries.length - 1,
    1,
  );

  const yAt = (mbps: number) =>
    pad.top + plotH - (Math.max(0, Math.min(ceiling, mbps)) / ceiling) * plotH;

  const buildPath = (series: number[], slots: number) => {
    if (series.length === 0) {
      return { line: '', area: '', pts: [] as Array<{ x: number; y: number; v: number }> };
    }
    const pts = series.map((v, idx) => {
      const denom = Math.max(1, slots);
      const frac = series.length === 1 ? 0 : Math.min(1, idx / denom);
      return {
        x: pad.left + frac * plotW,
        y: yAt(v),
        v,
      };
    });
    if (pts.length === 1) {
      return { line: '', area: '', pts };
    }
    const line = pts
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
      .join(' ');
    const baseY = (pad.top + plotH).toFixed(1);
    const area = `${line} L ${pts[pts.length - 1].x.toFixed(1)} ${baseY} L ${pts[0].x.toFixed(1)} ${baseY} Z`;
    return { line, area, pts };
  };

  const dlGeo = useMemo(
    () => buildPath(downloadSeries, dlSlotCount),
    [downloadSeries, dlSlotCount, ceiling, plotW, plotH],
  );
  const ulGeo = useMemo(
    () => buildPath(uploadSeries, ulSlotCount),
    [uploadSeries, ulSlotCount, ceiling, plotW, plotH],
  );

  const dlPeak = downloadSeries.length > 0 ? Math.max(...downloadSeries) : null;
  const ulPeak = uploadSeries.length > 0 ? Math.max(...uploadSeries) : null;

  const maxSeriesLen = Math.max(downloadSeries.length, uploadSeries.length);
  const hoveredDl = hoverIndex !== null ? downloadSeries[hoverIndex] ?? null : null;
  const hoveredUl = hoverIndex !== null ? uploadSeries[hoverIndex] ?? null : null;
  const hoveredX =
    hoverIndex !== null && maxSeriesLen > 1
      ? pad.left +
        Math.min(
          1,
          hoverIndex /
            Math.max(
              1,
              activePhase === 'download'
                ? dlSlotCount
                : activePhase === 'upload'
                  ? ulSlotCount
                  : maxSeriesLen - 1,
            ),
        ) *
          plotW
      : null;

  const dlHead = dlGeo.pts[dlGeo.pts.length - 1] ?? null;
  const ulHead = ulGeo.pts[ulGeo.pts.length - 1] ?? null;

  return (
    <div className="w-full">
      {/* Scope Header Bar */}
      <div className="flex items-center justify-between gap-2 mb-1.5 text-[11px]">
        <div className="flex items-center gap-3.5">
          <span
            className="text-[10px] font-semibold uppercase tracking-[0.07em]"
            style={{ color: 'var(--text-muted)' }}
          >
            Echtzeit-Verlauf
          </span>
          <span className="inline-flex items-center gap-1.5" style={{ color: 'var(--text-secondary)' }}>
            <span className="w-2.5 h-[2px] inline-block" style={{ backgroundColor: 'var(--accent)' }} />
            Download
          </span>
          <span className="inline-flex items-center gap-1.5" style={{ color: 'var(--text-secondary)' }}>
            <span className="w-2.5 h-[2px] inline-block" style={{ backgroundColor: 'var(--violet)' }} />
            Upload
          </span>
        </div>

        <div
          className="font-mono-num flex items-center gap-3 text-[10.5px]"
          style={{ color: 'var(--text-secondary)' }}
        >
          {running && (activePhase === 'download' || activePhase === 'upload') && liveMbps !== null ? (
            <span>
              Live{' '}
              <strong style={{ color: activePhase === 'upload' ? 'var(--violet)' : 'var(--accent)' }}>
                {formatNumDe(liveMbps)} Mbit/s
              </strong>
            </span>
          ) : hoverIndex !== null && (hoveredDl !== null || hoveredUl !== null) ? (
            <>
              {hoveredDl !== null && (
                <span>
                  ↓ <strong style={{ color: 'var(--accent)' }}>{formatNumDe(hoveredDl)}</strong>
                </span>
              )}
              {hoveredUl !== null && (
                <span>
                  ↑ <strong style={{ color: 'var(--violet)' }}>{formatNumDe(hoveredUl)}</strong>
                </span>
              )}
              <span style={{ color: 'var(--text-muted)' }}>Mbit/s</span>
            </>
          ) : dlPeak !== null ? (
            <>
              <span>
                Peak ↓ <strong style={{ color: 'var(--text-primary)' }}>{formatNumDe(dlPeak)}</strong>
              </span>
              {ulPeak !== null && (
                <span>
                  ↑ <strong style={{ color: 'var(--violet)' }}>{formatNumDe(ulPeak)}</strong>
                </span>
              )}
              <span style={{ color: 'var(--text-muted)' }}>Mbit/s</span>
            </>
          ) : (
            <span style={{ color: 'var(--text-muted)' }}>Mbit/s</span>
          )}
        </div>
      </div>

      {/* SVG Oscilloscope */}
      <div className="relative">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-auto block select-none"
          onMouseLeave={() => setHoverIndex(null)}
          onMouseMove={(e) => {
            if (!hasData || maxSeriesLen < 2) return;
            const rect = e.currentTarget.getBoundingClientRect();
            const relX = ((e.clientX - rect.left) / rect.width) * width;
            const clamped = Math.max(pad.left, Math.min(pad.left + plotW, relX));
            const ratio = (clamped - pad.left) / plotW;
            const denom =
              activePhase === 'download'
                ? dlSlotCount
                : activePhase === 'upload'
                  ? ulSlotCount
                  : maxSeriesLen - 1;
            const idx = Math.round(ratio * denom);
            if (idx >= 0 && idx < maxSeriesLen) {
              setHoverIndex(idx);
            } else {
              setHoverIndex(null);
            }
          }}
        >
          <defs>
            <linearGradient id="npSpeedDlFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.18" />
              <stop offset="100%" stopColor="var(--accent)" stopOpacity="0.01" />
            </linearGradient>
            <linearGradient id="npSpeedUlFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--violet)" stopOpacity="0.14" />
              <stop offset="100%" stopColor="var(--violet)" stopOpacity="0.01" />
            </linearGradient>
          </defs>

          {/* Horizontal Gridlines & Y-Axis Ticks */}
          {yTicks.map((tick) => {
            const y = yAt(tick);
            return (
              <g key={tick}>
                <line
                  x1={pad.left}
                  x2={pad.left + plotW}
                  y1={y}
                  y2={y}
                  stroke="var(--grid-line)"
                  strokeWidth="1"
                />
                <text
                  x={pad.left - 8}
                  y={y + 3.5}
                  textAnchor="end"
                  fontSize="9.5"
                  className="font-mono-num"
                  fill="var(--text-muted)"
                >
                  {tick}
                </text>
              </g>
            );
          })}

          {/* Baseline Reference Line */}
          {baselineMbps !== null &&
            baselineMbps !== undefined &&
            baselineMbps > 0 &&
            baselineMbps <= ceiling && (
              <g>
                <line
                  x1={pad.left}
                  x2={pad.left + plotW}
                  y1={yAt(baselineMbps)}
                  y2={yAt(baselineMbps)}
                  stroke="var(--border-strong)"
                  strokeWidth="1"
                  strokeDasharray="4 4"
                />
                <text
                  x={pad.left + plotW}
                  y={yAt(baselineMbps) - 4}
                  textAnchor="end"
                  fontSize="9"
                  className="font-mono-num"
                  fill="var(--text-muted)"
                  stroke="var(--bg-surface)"
                  strokeWidth="3"
                  paintOrder="stroke"
                >
                  Ref {formatNumDe(baselineMbps)}
                </text>
              </g>
            )}

          {/* Upload Area & Line */}
          {ulGeo.area && <path d={ulGeo.area} fill="url(#npSpeedUlFill)" />}
          {ulGeo.line && (
            <path
              d={ulGeo.line}
              fill="none"
              stroke="var(--violet)"
              strokeWidth="1.65"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          )}

          {/* Download Area & Line */}
          {dlGeo.area && <path d={dlGeo.area} fill="url(#npSpeedDlFill)" />}
          {dlGeo.line && (
            <path
              d={dlGeo.line}
              fill="none"
              stroke="var(--accent)"
              strokeWidth="1.9"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          )}

          {/* Active Leading-Edge Dot */}
          {running && activePhase === 'download' && dlHead && (
            <g>
              <circle cx={dlHead.x} cy={dlHead.y} r="6.5" fill="var(--accent)" fillOpacity="0.18" />
              <circle
                cx={dlHead.x}
                cy={dlHead.y}
                r="3.2"
                fill="var(--accent)"
                stroke="var(--bg-surface)"
                strokeWidth="1.5"
              />
            </g>
          )}
          {running && activePhase === 'upload' && ulHead && (
            <g>
              <circle cx={ulHead.x} cy={ulHead.y} r="6.5" fill="var(--violet)" fillOpacity="0.18" />
              <circle
                cx={ulHead.x}
                cy={ulHead.y}
                r="3.2"
                fill="var(--violet)"
                stroke="var(--bg-surface)"
                strokeWidth="1.5"
              />
            </g>
          )}

          {/* Interactive Hover Crosshair */}
          {hoveredX !== null && (hoveredDl !== null || hoveredUl !== null) && (
            <g>
              <line
                x1={hoveredX}
                x2={hoveredX}
                y1={pad.top}
                y2={pad.top + plotH}
                stroke="var(--border-strong)"
                strokeWidth="1"
              />
              {hoveredDl !== null && (
                <circle
                  cx={hoveredX}
                  cy={yAt(hoveredDl)}
                  r="3.2"
                  fill="var(--accent)"
                  stroke="var(--bg-surface)"
                  strokeWidth="1.5"
                />
              )}
              {hoveredUl !== null && (
                <circle
                  cx={hoveredX}
                  cy={yAt(hoveredUl)}
                  r="3.2"
                  fill="var(--violet)"
                  stroke="var(--bg-surface)"
                  strokeWidth="1.5"
                />
              )}
            </g>
          )}

          {/* X-Axis Time Labels */}
          <text
            x={pad.left}
            y={height - 5}
            textAnchor="start"
            fontSize="9.5"
            className="font-mono-num"
            fill="var(--text-muted)"
          >
            0 s
          </text>
          <text
            x={pad.left + plotW / 2}
            y={height - 5}
            textAnchor="middle"
            fontSize="9.5"
            className="font-mono-num"
            fill="var(--text-muted)"
          >
            {Math.round(phaseDurationSeconds / 2)} s
          </text>
          <text
            x={pad.left + plotW}
            y={height - 5}
            textAnchor="end"
            fontSize="9.5"
            className="font-mono-num"
            fill="var(--text-muted)"
          >
            {phaseDurationSeconds} s
          </text>

          {/* Calm Overlay when waiting for samples */}
          {!hasData && (
            <text
              x={pad.left + plotW / 2}
              y={pad.top + plotH / 2 + 3}
              textAnchor="middle"
              fontSize="11"
              fill="var(--text-muted)"
            >
              {running
                ? activePhase === 'ping'
                  ? 'Prüfe Server & Latenz…'
                  : 'Baue parallele Streams auf…'
                : 'Live-Kurve erscheint bei der nächsten Messung'}
            </text>
          )}
        </svg>
      </div>
    </div>
  );
}

export function SpeedtestBench({
  running,
  progress,
  latestRecord,
  baselineMbps = null,
  downloadSeries,
  uploadSeries,
  telemetry,
  router,
  variant = 'full',
  mode = 'pro',
  onStart,
  onCancel,
  footer,
}: SpeedtestBenchProps) {
  const isCompact = variant === 'compact';
  const phase = progress?.phase ?? null;
  const isPingPhase =
    running && (phase === 'gateway-ping' || phase === 'server-select' || phase === 'wan-latency');
  const isDownloadPhase = running && phase === 'download';
  const isUploadPhase = running && phase === 'upload';
  const isSavingPhase = running && phase === 'saving';
  const isError = !running && phase === 'error';

  // Strict zero-reset during active test & error: NEVER show stale old values!
  const displayPingMs = running
    ? (progress?.latencyMs ?? null)
    : isError
      ? null
      : (progress?.result?.latencyMs ?? latestRecord?.latencyMs ?? null);

  const displayGatewayPingMs = running
    ? (progress?.gatewayPingMs ?? null)
    : isError
      ? null
      : (progress?.result?.gatewayPingMs ?? latestRecord?.gatewayPingMs ?? telemetry?.gatewayPingMs ?? null);

  const displayJitterMs = running
    ? (progress?.jitterMs ?? null)
    : isError
      ? null
      : (progress?.result?.jitterMs ?? latestRecord?.jitterMs ?? null);

  const displayDownloadMbps = running
    ? (progress?.downloadMbps ?? 0)
    : isError
      ? 0
      : (progress?.result?.downloadMbps ?? latestRecord?.downloadMbps ?? null);

  const displayUploadMbps = running
    ? (progress?.uploadMbps ?? 0)
    : isError
      ? 0
      : (progress?.result?.uploadMbps ?? latestRecord?.uploadMbps ?? null);

  const downloadLoadedPingMs = running || progress?.phase === 'done' ? (progress?.downloadLoadedPingMs ?? null) : null;
  const uploadLoadedPingMs = running || progress?.phase === 'done' ? (progress?.uploadLoadedPingMs ?? null) : null;

  const dlBytes = running
    ? (progress?.bytesRead ?? 0)
    : isError
      ? null
      : (progress?.result?.bytesTransferred ?? latestRecord?.bytesTransferred ?? null);

  const ulBytes = running
    ? (progress?.uploadBytesTransferred ?? 0)
    : isError
      ? null
      : (progress?.result?.uploadBytesTransferred ?? latestRecord?.uploadBytesTransferred ?? null);

  const phaseDurationSeconds = progress?.phaseDurationSeconds ?? 8;

  // Profi Min / Avg / Max stats (live from SSE or computed from current session series)
  const dlStats = useMemo(() => {
    if (
      progress?.downloadMinMbps !== undefined &&
      progress.downloadMinMbps !== null &&
      progress.downloadMaxMbps !== undefined &&
      progress.downloadMaxMbps !== null
    ) {
      return {
        min: progress.downloadMinMbps,
        avg: progress.downloadAvgMbps ?? displayDownloadMbps,
        max: progress.downloadMaxMbps,
      };
    }
    const valid = downloadSeries.filter((v) => v > 0);
    if (valid.length < 2) return null;
    const min = Math.min(...valid);
    const max = Math.max(...valid);
    const avg = valid.reduce((a, b) => a + b, 0) / valid.length;
    return { min, avg, max };
  }, [displayDownloadMbps, downloadSeries, progress?.downloadAvgMbps, progress?.downloadMaxMbps, progress?.downloadMinMbps]);

  const ulStats = useMemo(() => {
    if (
      progress?.uploadMinMbps !== undefined &&
      progress.uploadMinMbps !== null &&
      progress.uploadMaxMbps !== undefined &&
      progress.uploadMaxMbps !== null
    ) {
      return {
        min: progress.uploadMinMbps,
        avg: progress.uploadAvgMbps ?? displayUploadMbps,
        max: progress.uploadMaxMbps,
      };
    }
    const valid = uploadSeries.filter((v) => v > 0);
    if (valid.length < 2) return null;
    const min = Math.min(...valid);
    const max = Math.max(...valid);
    const avg = valid.reduce((a, b) => a + b, 0) / valid.length;
    return { min, avg, max };
  }, [displayUploadMbps, progress?.uploadAvgMbps, progress?.uploadMaxMbps, progress?.uploadMinMbps, uploadSeries]);

  // Active or recorded server name
  const serverLabel = useMemo(() => {
    if (progress?.serverName) return progress.serverName;
    if (!running && !isError) {
      const ep = progress?.result?.serverEndpoint ?? latestRecord?.serverEndpoint;
      if (ep) return ep;
    }
    return router?.isp.colo ? `Automatisch (${router.isp.colo})` : 'Auto-Auswahl (EU/DE)';
  }, [isError, latestRecord?.serverEndpoint, progress?.result?.serverEndpoint, progress?.serverName, router?.isp.colo, running]);

  const effectiveRecord = !running && !isError ? (progress?.result ?? latestRecord) : null;
  const deltaVsBaselinePct =
    effectiveRecord &&
    baselineMbps !== null &&
    baselineMbps > 0 &&
    !effectiveRecord.isBaseline
      ? ((effectiveRecord.downloadMbps - baselineMbps) / baselineMbps) * 100
      : null;

  const normalVerdict =
    !running && !isError
      ? getNormalVerdict(displayDownloadMbps, displayUploadMbps, displayPingMs)
      : null;

  // Proportional meter scale for Download & Upload bars
  const meterCeiling = pickNiceCeiling(
    Math.max(100, displayDownloadMbps ?? 0, baselineMbps ?? 0, telemetry?.rxRateMbps ?? 0),
  );
  const dlBarPct =
    displayDownloadMbps !== null && displayDownloadMbps > 0
      ? Math.max(2, Math.min(100, (displayDownloadMbps / meterCeiling) * 100))
      : 0;
  const ulBarPct =
    displayUploadMbps !== null && displayUploadMbps > 0
      ? Math.max(2, Math.min(100, (displayUploadMbps / meterCeiling) * 100))
      : 0;
  const baselineTickPct =
    baselineMbps !== null && baselineMbps > 0
      ? Math.min(100, (baselineMbps / meterCeiling) * 100)
      : null;

  // Phase stepper progress
  const pingDone = isDownloadPhase || isUploadPhase || isSavingPhase || (!running && !isError && displayPingMs !== null);
  const dlDone = isUploadPhase || isSavingPhase || (!running && !isError && displayDownloadMbps !== null);
  const ulDone = isSavingPhase || (!running && !isError && displayUploadMbps !== null);

  const pingStepPct = isPingPhase ? (progress?.phaseProgressPercent ?? 45) : pingDone ? 100 : 0;
  const dlStepPct = isDownloadPhase ? (progress?.phaseProgressPercent ?? 8) : dlDone ? 100 : 0;
  const ulStepPct = isUploadPhase ? (progress?.phaseProgressPercent ?? 8) : ulDone ? 100 : 0;

  const activeScopePhase: 'ping' | 'download' | 'upload' | null = isDownloadPhase
    ? 'download'
    : isUploadPhase
      ? 'upload'
      : isPingPhase
        ? 'ping'
        : null;

  const liveScopeMbps = isDownloadPhase
    ? displayDownloadMbps
    : isUploadPhase
      ? displayUploadMbps
      : null;

  const phaseSteps: Array<{
    key: 'ping' | 'download' | 'upload';
    label: string;
    active: boolean;
    done: boolean;
    color: string;
  }> = [
    { key: 'ping', label: 'Ping', active: isPingPhase, done: pingDone, color: 'var(--emerald)' },
    { key: 'download', label: 'Download', active: isDownloadPhase, done: dlDone, color: 'var(--accent)' },
    { key: 'upload', label: 'Upload', active: isUploadPhase, done: ulDone, color: 'var(--violet)' },
  ];

  // ---- COMPACT VARIANT (NormalOverviewView) ----
  if (isCompact) {
    return (
      <div
        className="rounded-lg border overflow-hidden"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
      >
        {/* Top Control Strip: Clean Phase Indicator + Single CTA */}
        <div
          className="px-3.5 py-2.5 border-b flex items-center justify-between gap-2"
          style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-center gap-1.5 text-[11px] min-w-0">
            {phaseSteps.map((st, idx) => (
              <div key={st.key} className="inline-flex items-center gap-1.5">
                {idx > 0 && <span style={{ color: 'var(--border-strong)' }}>→</span>}
                <span
                  className="inline-flex items-center gap-1 font-medium"
                  style={{
                    color: st.active
                      ? 'var(--text-primary)'
                      : st.done
                        ? 'var(--text-secondary)'
                        : 'var(--text-muted)',
                  }}
                >
                  <span
                    className="w-1.5 h-1.5 rounded-full"
                    style={{
                      backgroundColor: st.active || st.done ? st.color : 'var(--border-strong)',
                    }}
                  />
                  {st.label}
                </span>
              </div>
            ))}
          </div>

          {running ? (
            onCancel && (
              <button
                type="button"
                onClick={onCancel}
                className="btn-secondary h-[28px] px-2.5 text-[11.5px] shrink-0"
                style={{ color: 'var(--coral)', borderColor: 'var(--border-strong)' }}
              >
                <Square size={10} fill="currentColor" />
                Abbrechen
              </button>
            )
          ) : (
            <button
              type="button"
              onClick={onStart}
              className="btn-primary h-[28px] px-3 text-[12px] shrink-0"
            >
              {effectiveRecord ? <RotateCcw size={12} /> : <Play size={12} />}
              {effectiveRecord ? 'Neu messen' : 'Test starten'}
            </button>
          )}
        </div>

        {/* Download, Upload & Ping Compact Row */}
        <div
          className="grid grid-cols-3 divide-x border-b"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div
            className="px-3.5 py-3"
            style={{
              borderColor: 'var(--border-subtle)',
              boxShadow: isDownloadPhase ? 'inset 2px 0 0 var(--accent)' : 'none',
            }}
          >
            <div
              className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-[0.06em]"
              style={{ color: 'var(--accent)' }}
            >
              <ArrowDown size={11} />
              Download
            </div>
            <div className="mt-1 flex items-baseline gap-1">
              <span
                className="font-tabular text-[24px] font-semibold leading-none tracking-[-0.03em]"
                style={{ color: displayDownloadMbps !== null ? 'var(--text-primary)' : 'var(--text-muted)' }}
              >
                {formatNumDe(displayDownloadMbps)}
              </span>
              {displayDownloadMbps !== null && (
                <span className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                  Mbit/s
                </span>
              )}
            </div>
          </div>

          <div
            className="px-3.5 py-3"
            style={{
              borderColor: 'var(--border-subtle)',
              boxShadow: isUploadPhase ? 'inset 2px 0 0 var(--violet)' : 'none',
            }}
          >
            <div
              className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-[0.06em]"
              style={{ color: 'var(--violet)' }}
            >
              <ArrowUp size={11} />
              Upload
            </div>
            <div className="mt-1 flex items-baseline gap-1">
              <span
                className="font-tabular text-[24px] font-semibold leading-none tracking-[-0.03em]"
                style={{ color: displayUploadMbps !== null ? 'var(--text-primary)' : 'var(--text-muted)' }}
              >
                {formatNumDe(displayUploadMbps)}
              </span>
              {displayUploadMbps !== null && (
                <span className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                  Mbit/s
                </span>
              )}
            </div>
          </div>

          <div
            className="px-3.5 py-3"
            style={{
              borderColor: 'var(--border-subtle)',
              boxShadow: isPingPhase ? 'inset 2px 0 0 var(--emerald)' : 'none',
            }}
          >
            <div
              className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-[0.06em]"
              style={{ color: 'var(--emerald)' }}
            >
              <Activity size={10} />
              Ping
            </div>
            <div className="mt-1 flex items-baseline gap-1">
              <span
                className="font-tabular text-[24px] font-semibold leading-none tracking-[-0.03em]"
                style={{ color: displayPingMs !== null ? 'var(--text-primary)' : 'var(--text-muted)' }}
              >
                {displayPingMs !== null ? Math.round(displayPingMs) : running ? '0' : '—'}
              </span>
              {(displayPingMs !== null || running) && (
                <span className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                  ms
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Compact Live Oscilloscope */}
        <div className="px-3.5 pt-3 pb-2">
          <ThroughputOscilloscope
            downloadSeries={downloadSeries}
            uploadSeries={uploadSeries}
            baselineMbps={baselineMbps}
            running={running}
            activePhase={activeScopePhase}
            liveMbps={liveScopeMbps}
            phaseDurationSeconds={phaseDurationSeconds}
            height={116}
            compact
          />
        </div>

        {/* Compact Phase Rail & Error / Verdict */}
        <div className="px-3.5 py-2.5 border-t space-y-2" style={{ borderColor: 'var(--border-subtle)' }}>
          <div className="grid grid-cols-3 gap-2">
            <div className="h-[2px] rounded-full overflow-hidden" style={{ backgroundColor: 'var(--bg-elevated)' }}>
              <div
                className="h-full transition-all duration-150"
                style={{ width: `${pingStepPct}%`, backgroundColor: 'var(--emerald)' }}
              />
            </div>
            <div className="h-[2px] rounded-full overflow-hidden" style={{ backgroundColor: 'var(--bg-elevated)' }}>
              <div
                className="h-full transition-all duration-150"
                style={{ width: `${dlStepPct}%`, backgroundColor: 'var(--accent)' }}
              />
            </div>
            <div className="h-[2px] rounded-full overflow-hidden" style={{ backgroundColor: 'var(--bg-elevated)' }}>
              <div
                className="h-full transition-all duration-150"
                style={{ width: `${ulStepPct}%`, backgroundColor: 'var(--violet)' }}
              />
            </div>
          </div>

          {isError && progress?.message ? (
            <div className="text-[11.5px]" style={{ color: 'var(--coral)' }}>
              {progress.message}
            </div>
          ) : normalVerdict ? (
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span
                className="font-semibold px-1.5 py-0.5 rounded shrink-0"
                style={{ backgroundColor: normalVerdict.bg, color: normalVerdict.color }}
              >
                {normalVerdict.label}
              </span>
              <span className="truncate" style={{ color: 'var(--text-secondary)' }}>
                {normalVerdict.detail}
              </span>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-2 text-[11px]" style={{ color: 'var(--text-muted)' }}>
              <span>{running ? progress?.message ?? 'Messung läuft…' : 'Bereit für Echtzeit-Messung'}</span>
              <span className="font-mono-num truncate">{serverLabel}</span>
            </div>
          )}
        </div>
      </div>
    );
  }

  // ---- FULL INSTRUMENTATION BENCH (SpeedView & NormalSpeedView) ----
  return (
    <section className="panel overflow-hidden">
      {/* 1. Calm Top Bar: Clear Phase Stepper (Ping -> Download -> Upload) & Single CTA */}
      <div
        className="px-4 py-3 border-b flex flex-wrap items-center justify-between gap-3"
        style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
      >
        <div className="flex flex-wrap items-center gap-3 min-w-0">
          {/* Clean 3-Phase Stepper */}
          <div className="inline-flex items-center gap-2 text-[11.5px]">
            {phaseSteps.map((st, idx) => (
              <div key={st.key} className="inline-flex items-center gap-2">
                {idx > 0 && (
                  <span className="text-[10px]" style={{ color: 'var(--border-strong)' }}>
                    →
                  </span>
                )}
                <span
                  className="inline-flex items-center gap-1.5 font-medium transition-colors"
                  style={{
                    color: st.active
                      ? 'var(--text-primary)'
                      : st.done
                        ? 'var(--text-secondary)'
                        : 'var(--text-muted)',
                  }}
                >
                  <span
                    className="w-2 h-2 rounded-full"
                    style={{
                      backgroundColor: isError
                        ? 'var(--coral)'
                        : st.active || st.done
                          ? st.color
                          : 'var(--border-strong)',
                    }}
                  />
                  {st.label}
                </span>
              </div>
            ))}
          </div>

          <span
            className="hidden sm:inline-block h-3.5 w-px"
            style={{ backgroundColor: 'var(--border-strong)' }}
          />

          {/* Calm Single Context Label */}
          <span className="font-mono-num text-[11px] truncate" style={{ color: isError ? 'var(--coral)' : 'var(--text-muted)' }}>
            {running
              ? isDownloadPhase || isUploadPhase
                ? `${formatNumDe(progress?.elapsedSeconds ?? 0, 1)} / ${phaseDurationSeconds} s`
                : phase === 'server-select'
                  ? 'Server-Auswahl…'
                  : phase === 'saving'
                    ? 'Speichere…'
                    : 'Latenz-Check…'
              : isError
                ? 'Messung fehlgeschlagen'
                : effectiveRecord
                  ? `Letzter Test · ${new Date(effectiveRecord.createdAt).toLocaleTimeString('de-DE', {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}`
                  : 'Bereit'}
          </span>
        </div>

        {/* Single Clear Action Button */}
        <div className="shrink-0">
          {running ? (
            onCancel && (
              <button
                type="button"
                onClick={onCancel}
                className="btn-secondary h-[32px] px-3.5 text-[12.5px]"
                style={{ color: 'var(--coral)', borderColor: 'var(--border-strong)' }}
              >
                <Square size={10} fill="currentColor" />
                Abbrechen
              </button>
            )
          ) : (
            <button
              type="button"
              onClick={onStart}
              className="btn-primary h-[32px] px-4 text-[12.5px] font-medium"
            >
              {effectiveRecord ? <RotateCcw size={13} /> : <Play size={13} />}
              {effectiveRecord ? 'Neu messen' : 'Test starten'}
            </button>
          )}
        </div>
      </div>

      {/* 2. Main Split Instrumentation Body */}
      <div className="grid grid-cols-1 lg:grid-cols-12">
        {/* LEFT COLUMN (5 cols): Download, Upload & Latency / Verdict */}
        <div
          className="lg:col-span-5 flex flex-col justify-between border-b lg:border-b-0 lg:border-r"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          {/* DOWNLOAD PRIMARY READOUT */}
          <div
            className="px-5 py-4 border-b transition-colors"
            style={{
              borderColor: 'var(--border-subtle)',
              boxShadow: isDownloadPhase ? 'inset 3px 0 0 var(--accent)' : 'none',
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <span
                className="inline-flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.07em]"
                style={{ color: 'var(--accent)' }}
              >
                <ArrowDown size={12} />
                Download
              </span>

              <div className="font-mono-num text-[11px] flex items-center gap-2">
                {mode === 'pro' && formatBytesMb(dlBytes) && (
                  <span style={{ color: 'var(--text-muted)' }}>{formatBytesMb(dlBytes)}</span>
                )}
                {deltaVsBaselinePct !== null && (
                  <span
                    className="px-1.5 py-0.5 rounded text-[10px] font-semibold"
                    style={{
                      backgroundColor:
                        deltaVsBaselinePct >= -10
                          ? 'var(--emerald-soft)'
                          : deltaVsBaselinePct >= -30
                            ? 'var(--amber-soft)'
                            : 'var(--coral-soft)',
                      color:
                        deltaVsBaselinePct >= -10
                          ? 'var(--emerald)'
                          : deltaVsBaselinePct >= -30
                            ? 'var(--amber)'
                            : 'var(--coral)',
                    }}
                  >
                    {deltaVsBaselinePct >= 0 ? '+' : ''}
                    {formatNumDe(deltaVsBaselinePct)}% vs Ref
                  </span>
                )}
                {effectiveRecord?.isBaseline && (
                  <span
                    className="px-1.5 py-0.5 rounded text-[10px] font-semibold"
                    style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                  >
                    REFERENZ
                  </span>
                )}
              </div>
            </div>

            <div className="mt-2 flex items-baseline gap-2">
              <span
                className="font-tabular text-[44px] font-semibold leading-none tracking-[-0.035em]"
                style={{ color: displayDownloadMbps !== null ? 'var(--text-primary)' : 'var(--text-muted)' }}
              >
                {formatNumDe(displayDownloadMbps)}
              </span>
              {displayDownloadMbps !== null && (
                <span className="font-mono-num text-[13px]" style={{ color: 'var(--text-muted)' }}>
                  Mbit/s
                </span>
              )}
            </div>

            {/* Calibrated Linear Meter with Baseline Tick */}
            <div className="mt-3 relative">
              <div
                className="w-full h-[3px] rounded-full overflow-hidden"
                style={{ backgroundColor: 'var(--bg-elevated)' }}
              >
                <div
                  className="h-full transition-all duration-150"
                  style={{ width: `${dlBarPct}%`, backgroundColor: 'var(--accent)' }}
                />
              </div>
              {baselineTickPct !== null && (
                <span
                  className="absolute -top-[3px] w-[1.5px] h-[9px]"
                  style={{
                    left: `${baselineTickPct}%`,
                    backgroundColor: 'var(--text-secondary)',
                  }}
                  title={`Baseline: ${formatNumDe(baselineMbps)} Mbit/s`}
                />
              )}
            </div>
          </div>

          {/* UPLOAD SECONDARY READOUT */}
          <div
            className="px-5 py-3.5 border-b transition-colors"
            style={{
              borderColor: 'var(--border-subtle)',
              boxShadow: isUploadPhase ? 'inset 3px 0 0 var(--violet)' : 'none',
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <span
                className="inline-flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.07em]"
                style={{ color: 'var(--violet)' }}
              >
                <ArrowUp size={12} />
                Upload
              </span>
              {mode === 'pro' && (
                <span className="font-mono-num text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  {formatBytesMb(ulBytes) ?? (isUploadPhase ? 'Läuft…' : '—')}
                </span>
              )}
            </div>

            <div className="mt-1.5 flex items-baseline gap-2">
              <span
                className="font-tabular text-[32px] font-semibold leading-none tracking-[-0.03em]"
                style={{ color: displayUploadMbps !== null ? 'var(--text-primary)' : 'var(--text-muted)' }}
              >
                {formatNumDe(displayUploadMbps)}
              </span>
              {displayUploadMbps !== null && (
                <span className="font-mono-num text-[12px]" style={{ color: 'var(--text-muted)' }}>
                  Mbit/s
                </span>
              )}
            </div>

            <div
              className="mt-2.5 w-full h-[3px] rounded-full overflow-hidden"
              style={{ backgroundColor: 'var(--bg-elevated)' }}
            >
              <div
                className="h-full transition-all duration-150"
                style={{ width: `${ulBarPct}%`, backgroundColor: 'var(--violet)' }}
              />
            </div>
          </div>

          {/* MODE-AWARE BOTTOM LEFT STRIP */}
          {mode === 'normal' ? (
            <div
              className="grid grid-cols-12 divide-x"
              style={{
                borderColor: 'var(--border-subtle)',
                boxShadow: isPingPhase ? 'inset 3px 0 0 var(--emerald)' : 'none',
              }}
            >
              <div className="col-span-4 px-5 py-3.5" style={{ borderColor: 'var(--border-subtle)' }}>
                <div
                  className="text-[10px] font-semibold uppercase tracking-[0.06em] flex items-center gap-1"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <Activity size={10} style={{ color: 'var(--emerald)' }} />
                  Ping
                </div>
                <div className="mt-1 font-tabular text-[19px] font-semibold leading-none" style={{ color: 'var(--text-primary)' }}>
                  {displayPingMs !== null ? Math.round(displayPingMs) : running ? '0' : '—'}
                  {(displayPingMs !== null || running) && (
                    <span className="text-[11px] font-normal ml-1" style={{ color: 'var(--text-muted)' }}>
                      ms
                    </span>
                  )}
                </div>
              </div>

              <div className="col-span-8 px-4 py-3.5 flex flex-col justify-center" style={{ borderColor: 'var(--border-subtle)' }}>
                {running ? (
                  <>
                    <div className="text-[10px] font-semibold uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>
                      Status
                    </div>
                    <div className="mt-1 text-[12px] font-medium truncate" style={{ color: 'var(--text-secondary)' }}>
                      {progress?.message ?? 'Messung läuft…'}
                    </div>
                  </>
                ) : normalVerdict ? (
                  <div className="space-y-1">
                    <span
                      className="inline-block text-[10.5px] font-semibold px-2 py-0.5 rounded"
                      style={{ backgroundColor: normalVerdict.bg, color: normalVerdict.color }}
                    >
                      {normalVerdict.label}
                    </span>
                    <div className="text-[11.5px] leading-snug" style={{ color: 'var(--text-secondary)' }}>
                      {normalVerdict.detail}
                    </div>
                  </div>
                ) : (
                  <div className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                    Klicke auf „Test starten“ für eine neue Messung.
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div
              className="grid grid-cols-4 divide-x"
              style={{
                borderColor: 'var(--border-subtle)',
                boxShadow: isPingPhase ? 'inset 3px 0 0 var(--emerald)' : 'none',
              }}
            >
              <div className="px-3.5 py-3" style={{ borderColor: 'var(--border-subtle)' }}>
                <div
                  className="text-[9.5px] font-semibold uppercase tracking-[0.06em] flex items-center gap-1"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <Activity size={10} style={{ color: 'var(--emerald)' }} />
                  Ping
                </div>
                <div className="mt-1 font-mono-num text-[15px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                  {displayPingMs !== null ? Math.round(displayPingMs) : running ? '0' : '—'}
                  {(displayPingMs !== null || running) && (
                    <span className="text-[10px] font-normal ml-0.5" style={{ color: 'var(--text-muted)' }}>
                      ms
                    </span>
                  )}
                </div>
                {displayGatewayPingMs !== null && (
                  <div className="font-mono-num text-[10px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                    GW {Math.round(displayGatewayPingMs)} ms
                  </div>
                )}
              </div>

              <div className="px-3.5 py-3" style={{ borderColor: 'var(--border-subtle)' }}>
                <div
                  className="text-[9.5px] font-semibold uppercase tracking-[0.06em]"
                  style={{ color: 'var(--text-muted)' }}
                >
                  Jitter
                </div>
                <div className="mt-1 font-mono-num text-[15px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                  {displayJitterMs !== null ? formatNumDe(displayJitterMs) : running ? '0,0' : '—'}
                  {(displayJitterMs !== null || running) && (
                    <span className="text-[10px] font-normal ml-0.5" style={{ color: 'var(--text-muted)' }}>
                      ms
                    </span>
                  )}
                </div>
              </div>

              <div
                className="px-3.5 py-3"
                style={{ borderColor: 'var(--border-subtle)' }}
                title="Latenz unter voller Download-Last (Bufferbloat)"
              >
                <div
                  className="text-[9.5px] font-semibold uppercase tracking-[0.06em]"
                  style={{ color: 'var(--text-muted)' }}
                >
                  ↓ Last
                </div>
                <div
                  className="mt-1 font-mono-num text-[15px] font-semibold"
                  style={{ color: getBufferbloatColor(displayPingMs, downloadLoadedPingMs) }}
                >
                  {downloadLoadedPingMs !== null ? Math.round(downloadLoadedPingMs) : '—'}
                  {downloadLoadedPingMs !== null && (
                    <span className="text-[10px] font-normal ml-0.5" style={{ color: 'var(--text-muted)' }}>
                      ms
                    </span>
                  )}
                </div>
              </div>

              <div
                className="px-3.5 py-3"
                style={{ borderColor: 'var(--border-subtle)' }}
                title="Latenz unter voller Upload-Last (Bufferbloat)"
              >
                <div
                  className="text-[9.5px] font-semibold uppercase tracking-[0.06em]"
                  style={{ color: 'var(--text-muted)' }}
                >
                  ↑ Last
                </div>
                <div
                  className="mt-1 font-mono-num text-[15px] font-semibold"
                  style={{ color: getBufferbloatColor(displayPingMs, uploadLoadedPingMs) }}
                >
                  {uploadLoadedPingMs !== null ? Math.round(uploadLoadedPingMs) : '—'}
                  {uploadLoadedPingMs !== null && (
                    <span className="text-[10px] font-normal ml-0.5" style={{ color: 'var(--text-muted)' }}>
                      ms
                    </span>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* RIGHT COLUMN (7 cols): Live Throughput Oscilloscope + Phase Rail + Profi Telemetry */}
        <div className="lg:col-span-7 flex flex-col justify-between">
          <div className="px-5 pt-4 pb-3 flex-1 flex flex-col justify-center">
            <ThroughputOscilloscope
              downloadSeries={downloadSeries}
              uploadSeries={uploadSeries}
              baselineMbps={baselineMbps}
              running={running}
              activePhase={activeScopePhase}
              liveMbps={liveScopeMbps}
              phaseDurationSeconds={phaseDurationSeconds}
              height={mode === 'pro' ? 174 : 196}
            />
          </div>

          {/* 3-Stage Phase Progress Rail */}
          <div className="px-5 py-3 border-t space-y-2.5" style={{ borderColor: 'var(--border-subtle)' }}>
            {isError && progress?.message ? (
              <div className="text-[12px] font-medium" style={{ color: 'var(--coral)' }}>
                {progress.message}
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-4">
                {[
                  {
                    step: '01',
                    label: 'Ping',
                    pct: pingStepPct,
                    active: isPingPhase,
                    color: 'var(--emerald)',
                    value: displayPingMs !== null ? `${Math.round(displayPingMs)} ms` : running ? '…' : '—',
                  },
                  {
                    step: '02',
                    label: 'Download',
                    pct: dlStepPct,
                    active: isDownloadPhase,
                    color: 'var(--accent)',
                    value: displayDownloadMbps !== null ? `${formatNumDe(displayDownloadMbps)} Mbit/s` : '—',
                  },
                  {
                    step: '03',
                    label: 'Upload',
                    pct: ulStepPct,
                    active: isUploadPhase,
                    color: 'var(--violet)',
                    value: displayUploadMbps !== null ? `${formatNumDe(displayUploadMbps)} Mbit/s` : '—',
                  },
                ].map((stage) => (
                  <div key={stage.step} className="space-y-1.5">
                    <div className="flex items-center justify-between gap-1 text-[10.5px]">
                      <span
                        className="font-medium"
                        style={{ color: stage.active ? 'var(--text-primary)' : 'var(--text-muted)' }}
                      >
                        <span className="font-mono-num opacity-65 mr-1">{stage.step}</span>
                        {stage.label}
                      </span>
                      <span
                        className="font-mono-num truncate"
                        style={{ color: stage.active ? stage.color : 'var(--text-secondary)' }}
                      >
                        {stage.value}
                      </span>
                    </div>
                    <div
                      className="w-full h-[2px] rounded-full overflow-hidden"
                      style={{ backgroundColor: 'var(--bg-elevated)' }}
                    >
                      <div
                        className="h-full transition-all duration-150"
                        style={{ width: `${stage.pct}%`, backgroundColor: stage.color }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Profi Observability Metadata Strip: Server, Active Streams, Min / Avg / Max */}
            {mode === 'pro' && (
              <div
                className="pt-2.5 border-t flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 text-[11px]"
                style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}
              >
                <div className="inline-flex items-center gap-3 min-w-0">
                  <span className="inline-flex items-center gap-1.5 min-w-0">
                    <Server size={11.5} className="shrink-0" />
                    <span className="font-mono-num truncate" style={{ color: 'var(--text-secondary)' }}>
                      {serverLabel}
                    </span>
                  </span>
                  {progress?.activeStreams ? (
                    <span className="font-mono-num shrink-0" style={{ color: 'var(--text-secondary)' }}>
                      {progress.activeStreams} Streams
                    </span>
                  ) : null}
                </div>

                <div className="font-mono-num flex flex-wrap items-center gap-3 text-[10.5px]">
                  {dlStats && (
                    <span>
                      ↓ Min/Ø/Max:{' '}
                      <strong style={{ color: 'var(--text-secondary)' }}>
                        {formatNumDe(dlStats.min)} / {formatNumDe(dlStats.avg)} / {formatNumDe(dlStats.max)}
                      </strong>
                    </span>
                  )}
                  {ulStats && (
                    <span>
                      ↑ Min/Ø/Max:{' '}
                      <strong style={{ color: 'var(--violet)' }}>
                        {formatNumDe(ulStats.min)} / {formatNumDe(ulStats.avg)} / {formatNumDe(ulStats.max)}
                      </strong>
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 3. Optional Integrated Configuration Footer */}
      {footer && (
        <div
          className="px-4 py-3 border-t"
          style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
        >
          {footer}
        </div>
      )}
    </section>
  );
}
