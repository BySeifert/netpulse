import { useState } from 'react';
import type { SpeedtestRecord } from '../../../shared/types';

interface SpeedChartProps {
  records: SpeedtestRecord[];
  baselineMbps: number | null;
  selectedId: number | null;
  onSelect: (record: SpeedtestRecord) => void;
}

export function SpeedChart({ records, baselineMbps, selectedId, onSelect }: SpeedChartProps) {
  const [hoverId, setHoverId] = useState<number | null>(null);

  if (records.length === 0) {
    return (
      <div className="py-12 text-center text-[13px]" style={{ color: 'var(--text-muted)' }}>
        Noch keine Messreihen vorhanden. Starte deinen ersten Speedtest oben.
      </div>
    );
  }

  const shown = records.slice(-12);
  const maxVal = Math.max(
    100,
    ...shown.map((r) => Math.max(r.downloadMbps, r.uploadMbps ?? 0)),
    baselineMbps ?? 0,
  );
  const ceiling = Math.ceil((maxVal * 1.1) / 100) * 100;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(ceiling * f));

  const width = 760;
  const height = 240;
  const pad = { top: 24, right: 66, bottom: 50, left: 44 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const yAt = (val: number) => pad.top + plotH - (val / ceiling) * plotH;
  const slotW = plotW / shown.length;
  const barW = Math.min(48, Math.max(16, slotW * 0.52));

  const getBarColor = (r: SpeedtestRecord): string => {
    if (r.isBaseline) return 'var(--accent)';
    if (!baselineMbps) return 'var(--emerald)';
    const deltaPct = ((r.downloadMbps - baselineMbps) / baselineMbps) * 100;
    if (deltaPct >= -10) return 'var(--emerald)';
    if (deltaPct >= -30) return 'var(--amber)';
    return 'var(--coral)';
  };

  const activeRecord =
    shown.find((r) => r.id === hoverId) ??
    shown.find((r) => r.id === selectedId) ??
    shown[shown.length - 1];

  return (
    <div className="w-full space-y-2">
      {/* Compact Interactive Inspection Strip */}
      {activeRecord && (
        <div
          className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 rounded text-[11px]"
          style={{ backgroundColor: 'var(--bg-elevated)', border: '1px solid var(--border-subtle)' }}
        >
          <div className="flex items-center gap-2 min-w-0">
            <span className="font-mono-num font-medium truncate" style={{ color: 'var(--text-primary)' }}>
              {activeRecord.label}
            </span>
            <span className="font-mono-num text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
              {new Date(activeRecord.createdAt).toLocaleString('de-DE', {
                day: '2-digit',
                month: '2-digit',
                hour: '2-digit',
                minute: '2-digit',
              })}
            </span>
          </div>

          <div className="font-mono-num flex flex-wrap items-center gap-3.5 text-[11px]">
            <span>
              ↓{' '}
              <strong style={{ color: 'var(--text-primary)' }}>
                {activeRecord.downloadMbps.toFixed(1).replace('.', ',')} Mbit/s
              </strong>
            </span>
            {activeRecord.uploadMbps !== null && (
              <span>
                ↑{' '}
                <strong style={{ color: 'var(--violet)' }}>
                  {activeRecord.uploadMbps.toFixed(1).replace('.', ',')} Mbit/s
                </strong>
              </span>
            )}
            {activeRecord.latencyMs !== null && (
              <span style={{ color: 'var(--text-secondary)' }}>
                Ping <strong style={{ color: 'var(--text-primary)' }}>{Math.round(activeRecord.latencyMs)} ms</strong>
              </span>
            )}
            {activeRecord.channel && (
              <span style={{ color: 'var(--text-muted)' }}>
                Ch {activeRecord.channel}
                {activeRecord.channelWidthMhz ? ` · ${activeRecord.channelWidthMhz} MHz` : ''}
              </span>
            )}
          </div>
        </div>
      )}

      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-auto block select-none">
        {/* Horizontal Gridlines */}
        {ticks.map((tick) => {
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
        {baselineMbps !== null && (
          <g>
            <line
              x1={pad.left}
              x2={pad.left + plotW}
              y1={yAt(baselineMbps)}
              y2={yAt(baselineMbps)}
              stroke="var(--accent)"
              strokeWidth="1.15"
              strokeDasharray="4 4"
              strokeOpacity="0.75"
            />
            <text
              x={pad.left + plotW + 6}
              y={yAt(baselineMbps) + 3.5}
              textAnchor="start"
              fontSize="9.5"
              className="font-mono-num"
              fill="var(--accent)"
            >
              Ref {Math.round(baselineMbps)}
            </text>
          </g>
        )}

        {/* Bars */}
        {shown.map((r, i) => {
          const cx = pad.left + slotW * i + slotW / 2;
          const hasUpload = r.uploadMbps !== null && r.uploadMbps > 0;
          const dlBarW = hasUpload ? Math.max(10, Math.min(30, barW * 0.62)) : barW;
          const ulBarW = hasUpload ? Math.max(7, Math.min(18, barW * 0.36)) : 0;
          const gap = hasUpload ? 2.5 : 0;
          const groupW = dlBarW + gap + ulBarW;
          const dlX = cx - groupW / 2;
          const ulX = dlX + dlBarW + gap;

          const y = yAt(r.downloadMbps);
          const h = Math.max(2, pad.top + plotH - y);
          const ulY = hasUpload ? yAt(r.uploadMbps!) : pad.top + plotH;
          const ulH = hasUpload ? Math.max(2, pad.top + plotH - ulY) : 0;
          const color = getBarColor(r);
          const isSelected = r.id === selectedId || r.id === hoverId;
          const deltaPct =
            baselineMbps && !r.isBaseline
              ? ((r.downloadMbps - baselineMbps) / baselineMbps) * 100
              : null;

          const maxChars = shown.length > 9 ? 10 : 14;
          const shortLabel = r.label.length > maxChars ? `${r.label.slice(0, maxChars - 1)}…` : r.label;

          return (
            <g
              key={r.id}
              className="cursor-pointer"
              onMouseEnter={() => setHoverId(r.id)}
              onMouseLeave={() => setHoverId(null)}
              onClick={() => onSelect(r)}
            >
              {/* Hover column backdrop */}
              {isSelected && (
                <rect
                  x={pad.left + slotW * i + 2}
                  y={pad.top}
                  width={slotW - 4}
                  height={plotH}
                  fill="var(--bg-hover)"
                  fillOpacity="0.45"
                  rx="3"
                />
              )}

              {/* Download Bar */}
              <rect
                x={dlX}
                y={y}
                width={dlBarW}
                height={h}
                fill={color}
                fillOpacity={isSelected ? 0.96 : 0.78}
                rx="2"
              />

              {/* Paired Upload Bar */}
              {hasUpload && (
                <rect
                  x={ulX}
                  y={ulY}
                  width={ulBarW}
                  height={ulH}
                  fill="var(--violet)"
                  fillOpacity={isSelected ? 0.95 : 0.72}
                  rx="2"
                />
              )}

              {/* Clean Download Value Label above bar (no colliding dual-text) */}
              <text
                x={cx}
                y={Math.min(y, ulY) - 6}
                textAnchor="middle"
                fontSize="9.5"
                fontWeight="600"
                className="font-mono-num"
                fill={isSelected ? 'var(--text-primary)' : 'var(--text-secondary)'}
              >
                {Math.round(r.downloadMbps)}
              </text>

              {/* X-Axis label */}
              <text
                x={cx}
                y={pad.top + plotH + 17}
                textAnchor="middle"
                fontSize="9.5"
                className="font-mono-num"
                fill={isSelected ? 'var(--text-primary)' : 'var(--text-secondary)'}
              >
                {shortLabel}
              </text>

              {/* Delta % */}
              {deltaPct !== null && (
                <text
                  x={cx}
                  y={pad.top + plotH + 32}
                  textAnchor="middle"
                  fontSize="9"
                  className="font-mono-num"
                  fill={deltaPct >= -10 ? 'var(--emerald)' : deltaPct >= -30 ? 'var(--amber)' : 'var(--coral)'}
                >
                  {deltaPct >= 0 ? '+' : ''}
                  {deltaPct.toFixed(0)}%
                </text>
              )}
              {r.isBaseline && (
                <text
                  x={cx}
                  y={pad.top + plotH + 32}
                  textAnchor="middle"
                  fontSize="9"
                  className="font-mono-num"
                  fill="var(--accent)"
                >
                  REF
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
