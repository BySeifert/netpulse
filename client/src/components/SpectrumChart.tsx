import type { ChannelOccupancy, NearbyNetwork } from '../../../shared/types';

interface SpectrumChartProps {
  band: '2.4 GHz' | '5 GHz';
  channels: ChannelOccupancy[];
  networks: NearbyNetwork[];
  currentChannel: number | null;
}

export function SpectrumChart({ band, channels, networks, currentChannel }: SpectrumChartProps) {
  const width = 760;
  const height = 236;
  const pad = { top: 28, right: 20, bottom: 38, left: 46 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const bandNets = networks.filter((n) => n.band === band);

  // RSSI scale: -100 dBm (bottom) to -30 dBm (top)
  const yRssi = (dbm: number) => {
    const clamped = Math.max(-100, Math.min(-30, dbm));
    const ratio = (clamped - -100) / 70;
    return pad.top + plotH - ratio * plotH;
  };

  const xForChannel = (ch: number) => {
    if (band === '2.4 GHz') {
      // Channels 1..13 mapped with margin -1..15 so Ch 1 and 13 spectral skirts fit
      return pad.left + ((ch + 1) / 16) * plotW;
    }
    const idx = channels.findIndex((c) => c.channel === ch);
    if (idx === -1) return pad.left;
    return pad.left + ((idx + 0.5) / channels.length) * plotW;
  };

  const rssiTicks = [-30, -50, -70, -90];

  return (
    <div className="w-full">
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-auto block select-none">
        {/* 5 GHz EU Regulatory Power Band Background Markers */}
        {band === '5 GHz' && channels.length > 0 && (
          <g>
            {/* UNII-1: 36-48 (200 mW non-DFS) */}
            <rect
              x={pad.left}
              y={pad.top}
              width={(4 / channels.length) * plotW}
              height={plotH}
              fill="var(--accent)"
              fillOpacity="0.04"
            />
            <text
              x={pad.left + (2 / channels.length) * plotW}
              y={pad.top - 9}
              textAnchor="middle"
              fontSize="9.5"
              className="font-mono-num"
              fill="var(--text-muted)"
            >
              UNII-1 · 200 mW
            </text>

            {/* UNII-2A: 52-64 (DFS 200 mW) */}
            <rect
              x={pad.left + (4 / channels.length) * plotW}
              y={pad.top}
              width={(4 / channels.length) * plotW}
              height={plotH}
              fill="var(--amber)"
              fillOpacity="0.06"
            />
            <text
              x={pad.left + (6 / channels.length) * plotW}
              y={pad.top - 9}
              textAnchor="middle"
              fontSize="9.5"
              className="font-mono-num"
              fill="var(--amber)"
            >
              DFS · 200 mW
            </text>

            {/* UNII-2C: 100-140 (DFS 1000 mW) */}
            <rect
              x={pad.left + (8 / channels.length) * plotW}
              y={pad.top}
              width={((channels.length - 8) / channels.length) * plotW}
              height={plotH}
              fill="var(--emerald)"
              fillOpacity="0.05"
            />
            <text
              x={pad.left + (13.5 / channels.length) * plotW}
              y={pad.top - 9}
              textAnchor="middle"
              fontSize="9.5"
              className="font-mono-num"
              fill="var(--emerald)"
            >
              UNII-2C DFS · 1000 mW (EU High Power)
            </text>
          </g>
        )}

        {/* 2.4 GHz Non-overlapping markers (1, 6, 11) */}
        {band === '2.4 GHz' &&
          [1, 6, 11].map((ch) => (
            <line
              key={`ref-${ch}`}
              x1={xForChannel(ch)}
              x2={xForChannel(ch)}
              y1={pad.top}
              y2={pad.top + plotH}
              stroke="var(--emerald)"
              strokeOpacity="0.2"
              strokeDasharray="3 4"
            />
          ))}

        {/* Horizontal Gridlines */}
        {rssiTicks.map((tick) => {
          const y = yRssi(tick);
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
            </g>
          );
        })}

        {/* Active channel vertical indicator */}
        {currentChannel !== null && channels.some((c) => c.channel === currentChannel) && (
          <line
            x1={xForChannel(currentChannel)}
            x2={xForChannel(currentChannel)}
            y1={pad.top}
            y2={pad.top + plotH}
            stroke="var(--accent)"
            strokeWidth="1.5"
            strokeOpacity="0.6"
          />
        )}

        {/* Spectral Trapezoids for detected BSSIDs */}
        {bandNets.map((net, idx) => {
          const cx = xForChannel(net.channel);
          const topY = yRssi(net.rssiDbm);
          const baseY = pad.top + plotH;
          const halfBase = band === '2.4 GHz' ? (2.2 / 16) * plotW : (1.7 / channels.length) * plotW;
          const halfTop = halfBase * 0.52;
          const strokeCol = net.isCurrent
            ? 'var(--emerald)'
            : idx % 2 === 0
              ? 'var(--amber)'
              : 'var(--coral)';
          const d = `M ${(cx - halfBase).toFixed(1)} ${baseY.toFixed(1)} L ${(cx - halfTop).toFixed(1)} ${topY.toFixed(1)} L ${(cx + halfTop).toFixed(1)} ${topY.toFixed(1)} L ${(cx + halfBase).toFixed(1)} ${baseY.toFixed(1)} Z`;

          return (
            <g key={`${net.bssid}-${idx}`}>
              <path d={d} fill={strokeCol} fillOpacity={net.isCurrent ? 0.22 : 0.14} stroke={strokeCol} strokeWidth="1.75" />
              <text
                x={cx}
                y={Math.max(pad.top + 11, topY - 5)}
                textAnchor="middle"
                fontSize="10"
                fontWeight={net.isCurrent ? '600' : '500'}
                className="font-mono-num"
                fill={strokeCol}
              >
                {net.ssid.length > 14 ? `${net.ssid.slice(0, 13)}…` : net.ssid} ({net.rssiDbm} dBm)
              </text>
            </g>
          );
        })}

        {/* Empty spectrum notice */}
        {bandNets.length === 0 && (
          <text
            x={pad.left + plotW / 2}
            y={pad.top + plotH / 2}
            textAnchor="middle"
            fontSize="12"
            fill="var(--text-muted)"
          >
            Keine {band}-Netzwerke im aktuellen Windows-Scan sichtbar
          </text>
        )}

        {/* X-Axis Channel Labels */}
        {channels.map((c) => {
          const cx = xForChannel(c.channel);
          const isCurr = c.channel === currentChannel;
          const isNonOverlap24 = band === '2.4 GHz' && (c.channel === 1 || c.channel === 6 || c.channel === 11);
          return (
            <g key={c.channel}>
              <text
                x={cx}
                y={pad.top + plotH + 17}
                textAnchor="middle"
                fontSize="10"
                fontWeight={isCurr || isNonOverlap24 ? '600' : '400'}
                className="font-mono-num"
                fill={
                  isCurr
                    ? 'var(--emerald)'
                    : isNonOverlap24
                      ? 'var(--text-primary)'
                      : 'var(--text-muted)'
                }
              >
                {c.channel}
              </text>
              {isCurr && (
                <circle cx={cx} cy={pad.top + plotH + 26} r="2.5" fill="var(--emerald)" />
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
