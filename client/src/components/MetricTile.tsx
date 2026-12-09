import type { ReactNode } from 'react';

interface MetricTileProps {
  label: string;
  value: string;
  unit?: string;
  sublabel?: string;
  tone?: 'neutral' | 'emerald' | 'amber' | 'coral' | 'accent';
  badge?: string;
  icon?: ReactNode;
}

const TONE_MAP = {
  neutral: 'var(--text-primary)',
  emerald: 'var(--emerald)',
  amber: 'var(--amber)',
  coral: 'var(--coral)',
  accent: 'var(--accent)',
};

const BADGE_BG = {
  neutral: 'var(--bg-elevated)',
  emerald: 'var(--emerald-soft)',
  amber: 'var(--amber-soft)',
  coral: 'var(--coral-soft)',
  accent: 'var(--accent-soft)',
};

export function MetricTile({
  label,
  value,
  unit,
  sublabel,
  tone = 'neutral',
  badge,
  icon,
}: MetricTileProps) {
  return (
    <div className="panel px-4 py-3.5 flex flex-col justify-between gap-2 min-w-0">
      <div className="flex items-center justify-between gap-2">
        <span
          className="text-[11px] font-medium uppercase tracking-[0.06em] truncate"
          style={{ color: 'var(--text-muted)' }}
        >
          {label}
        </span>
        <div className="flex items-center gap-1.5 shrink-0">
          {badge && (
            <span
              className="font-mono-num text-[10px] font-medium px-1.5 py-0.5 rounded"
              style={{
                backgroundColor: BADGE_BG[tone],
                color: TONE_MAP[tone],
              }}
            >
              {badge}
            </span>
          )}
          {icon && <span style={{ color: 'var(--text-muted)' }}>{icon}</span>}
        </div>
      </div>

      <div className="flex items-baseline gap-1.5 min-w-0">
        <span
          className="font-mono-num text-[22px] font-semibold leading-none tracking-tight truncate"
          style={{ color: tone === 'neutral' ? 'var(--text-primary)' : TONE_MAP[tone] }}
        >
          {value}
        </span>
        {unit && (
          <span
            className="font-mono-num text-[12px] font-medium shrink-0"
            style={{ color: 'var(--text-secondary)' }}
          >
            {unit}
          </span>
        )}
      </div>

      {sublabel && (
        <div
          className="text-[11px] truncate"
          style={{ color: 'var(--text-secondary)' }}
          title={sublabel}
        >
          {sublabel}
        </div>
      )}
    </div>
  );
}
