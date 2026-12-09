import { useMemo, useState } from 'react';
import type { TelemetryPoint } from '../../../shared/types';

interface SignalChartProps {
  history: TelemetryPoint[];
  height?: number;
}

export function SignalChart({ history, height = 196 }: SignalChartProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const width = 680;
  const pad = { top: 14, right: 54, bottom: 26, left: 46 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const points = useMemo(() => history.slice(-60), [history]);

  // RSSI scale: -90 dBm (bottom) to -30 dBm (top)
  const rssiMin = -90;
  const rssiMax = -30;
  const rssiTicks = [-30, -45, -60, -75, -90];

  // Link rate dynamic ceiling
  const maxRate = useMemo(() => {
    const highest = points.reduce((m, p) => Math.max(m, p.rxRateMbps ?? 0, p.txRateMbps ?? 0), 300);
    return Math.ceil(highest / 300) * 300;
  }, [points]);

  const xAt = (i: number) => {
    if (points.length <= 1) return pad.left + plotW;
    return pad.left + (i / (points.length - 1)) * plotW;
  };

  const yRssi = (dbm: number) => {
    const clamped = Math.max(rssiMin, Math.min(rssiMax, dbm));
    const ratio = (clamped - rssiMin) / (rssiMax - rssiMin);
    return pad.top + plotH - ratio * plotH;
  };

  const yRate = (mbps: number) => {
    const clamped = Math.max(0, Math.min(maxRate, mbps));
    const ratio = clamped / maxRate;
    return pad.top + plotH - ratio * plotH;
  };

  const rssiPath = useMemo(() => {
    let d = '';
    points.forEach((p, i) => {
      if (p.rssiDbm === null) return;
      d += `${d ? ' L ' : 'M '}${xAt(i).toFixed(1)} ${yRssi(p.rssiDbm).toFixed(1)}`;
    });
    return d;
  }, [points, plotW, plotH]);

  const rssiArea = useMemo(() => {
    const valid = points
      .map((p, i) => (p.rssiDbm !== null ? { x: xAt(i), y: yRssi(p.rssiDbm) } : null))
      .filter((v): v is { x: number; y: number } => v !== null);
    if (valid.length < 2) return '';
    const line = valid.map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`).join(' ');
    const baseY = (pad.top + plotH).toFixed(1);
    return `${line} L ${valid[valid.length - 1].x.toFixed(1)} ${baseY} L ${valid[0].x.toFixed(1)} ${baseY} Z`;
  }, [points, plotW, plotH]);

  const ratePath = useMemo(() => {
    let d = '';
    points.forEach((p, i) => {
      if (p.rxRateMbps === null) return;
      d += `${d ? ' L ' : 'M '}${xAt(i).toFixed(1)} ${yRate(p.rxRateMbps).toFixed(1)}`;
    });
    return d;
  }, [points, maxRate, plotW, plotH]);

  const hovered = hoverIdx !== null ? points[hoverIdx] : points[points.length - 1] ?? null;

  return (
    <div className="w-full">
      <div className="flex items-center justify-between gap-4 mb-2 text-[11px]">
        <div className="flex items-center gap-4">
          <span className="inline-flex items-center gap-1.5" style={{ color: 'var(--text-secondary)' }}>
            <span className="w-2.5 h-0.5 inline-block rounded" style={{ backgroundColor: 'var(--emerald)' }} />
            RSSI (dBm)
          </span>
          <span className="inline-flex items-center gap-1.5" style={{ color: 'var(--text-secondary)' }}>
            <span className="w-2.5 h-0.5 inline-block rounded" style={{ backgroundColor: 'var(--accent)' }} />
            PHY Rx-Rate (Mbit/s)
          </span>
        </div>

        {hovered && (
          <div className="font-mono-num flex items-center gap-3" style={{ color: 'var(--text-secondary)' }}>
            <span>
              <strong style={{ color: 'var(--emerald)' }}>
                {hovered.rssiDbm !== null ? `${hovered.rssiDbm} dBm` : '—'}
              </strong>{' '}
              ({hovered.signalPercent !== null ? `${hovered.signalPercent}%` : '—'})
            </span>
            <span>
              <strong style={{ color: 'var(--accent)' }}>
                {hovered.rxRateMbps !== null ? `${hovered.rxRateMbps} Mbit/s` : '—'}
              </strong>
            </span>
            <span>
              GW:{' '}
              <strong style={{ color: 'var(--text-primary)' }}>
                {hovered.gatewayPingMs !== null ? `${hovered.gatewayPingMs} ms` : '—'}
              </strong>
            </span>
            <span style={{ color: 'var(--text-muted)' }}>
              {new Date(hovered.timestamp).toLocaleTimeString('de-DE')}
            </span>
          </div>
        )}
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-auto block select-none"
        onMouseLeave={() => setHoverIdx(null)}
        onMouseMove={(e) => {
          if (points.length === 0) return;
          const rect = e.currentTarget.getBoundingClientRect();
          const relX = ((e.clientX - rect.left) / rect.width) * width;
          const clamped = Math.max(pad.left, Math.min(pad.left + plotW, relX));
          const ratio = (clamped - pad.left) / plotW;
          const idx = Math.round(ratio * (points.length - 1));
          setHoverIdx(Math.max(0, Math.min(points.length - 1, idx)));
        }}
      >
        <defs>
          <linearGradient id="npRssiFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--emerald)" stopOpacity="0.18" />
            <stop offset="100%" stopColor="var(--emerald)" stopOpacity="0.01" />
          </linearGradient>
        </defs>

        {/* Horizontal gridlines + Left RSSI axis + Right Rate axis */}
        {rssiTicks.map((tick, idx) => {
          const y = yRssi(tick);
          const rateLabel = Math.round(((rssiTicks.length - 1 - idx) / (rssiTicks.length - 1)) * maxRate);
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
                fontSize="10"
                className="font-mono-num"
                fill="var(--text-muted)"
              >
                {tick}
              </text>
              <text
                x={pad.left + plotW + 8}
                y={y + 3.5}
                textAnchor="start"
                fontSize="10"
                className="font-mono-num"
                fill="var(--text-muted)"
              >
                {rateLabel}
              </text>
            </g>
          );
        })}

        {/* -70 dBm caution threshold dashed line */}
        <line
          x1={pad.left}
          x2={pad.left + plotW}
          y1={yRssi(-70)}
          y2={yRssi(-70)}
          stroke="var(--amber)"
          strokeOpacity="0.35"
          strokeDasharray="3 4"
          strokeWidth="1"
        />

        {/* RSSI area & line */}
        {rssiArea && <path d={rssiArea} fill="url(#npRssiFill)" />}
        {rssiPath && (
          <path
            d={rssiPath}
            fill="none"
            stroke="var(--emerald)"
            strokeWidth="1.75"
            strokeLinejoin="round"
          />
        )}

        {/* PHY Rate line */}
        {ratePath && (
          <path
            d={ratePath}
            fill="none"
            stroke="var(--accent)"
            strokeWidth="1.5"
            strokeLinejoin="round"
            strokeDasharray="4 2"
          />
        )}

        {/* Hover crosshair */}
        {hoverIdx !== null && points[hoverIdx] && (
          <g>
            <line
              x1={xAt(hoverIdx)}
              x2={xAt(hoverIdx)}
              y1={pad.top}
              y2={pad.top + plotH}
              stroke="var(--border-strong)"
              strokeWidth="1"
            />
            {points[hoverIdx].rssiDbm !== null && (
              <circle
                cx={xAt(hoverIdx)}
                cy={yRssi(points[hoverIdx].rssiDbm!)}
                r="3.5"
                fill="var(--emerald)"
                stroke="var(--bg-surface)"
                strokeWidth="1.5"
              />
            )}
            {points[hoverIdx].rxRateMbps !== null && (
              <circle
                cx={xAt(hoverIdx)}
                cy={yRate(points[hoverIdx].rxRateMbps!)}
                r="3.5"
                fill="var(--accent)"
                stroke="var(--bg-surface)"
                strokeWidth="1.5"
              />
            )}
          </g>
        )}

        {/* Bottom time ticks */}
        {points.length > 0 && (
          <>
            <text
              x={pad.left}
              y={height - 6}
              textAnchor="start"
              fontSize="10"
              className="font-mono-num"
              fill="var(--text-muted)"
            >
              {new Date(points[0].timestamp).toLocaleTimeString('de-DE')}
            </text>
            <text
              x={pad.left + plotW}
              y={height - 6}
              textAnchor="end"
              fontSize="10"
              className="font-mono-num"
              fill="var(--text-muted)"
            >
              Jetzt ({points.length} Samples)
            </text>
          </>
        )}
      </svg>
    </div>
  );
}
