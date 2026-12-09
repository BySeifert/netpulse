import { ExternalLink, Keyboard, Moon, RefreshCw, Sun } from 'lucide-react';
import type { RouterProfile, UiMode, WifiInterfaceTelemetry } from '../../../shared/types';
import { isDesktopApp } from '../api/client';
import { evaluateConnectionHealth } from '../utils/connectionHealth';

interface TitleBarProps {
  uiMode: UiMode;
  onChangeMode: (mode: UiMode) => void;
  telemetry: WifiInterfaceTelemetry | null;
  latestSpeedMbps: number | null;
  router: RouterProfile | null;
  streamConnected: boolean;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onOpenRouter: () => void;
  onRefreshAll: () => void;
  onOpenShortcuts: () => void;
}

export function TitleBar({
  uiMode,
  onChangeMode,
  telemetry,
  latestSpeedMbps,
  router,
  streamConnected,
  theme,
  onToggleTheme,
  onOpenRouter,
  onRefreshAll,
  onOpenShortcuts,
}: TitleBarProps) {
  const desktop = isDesktopApp();
  const health = evaluateConnectionHealth(telemetry, latestSpeedMbps);

  const statusDotColor =
    uiMode === 'normal'
      ? health.tone === 'emerald'
        ? 'var(--emerald)'
        : health.tone === 'amber'
          ? 'var(--amber)'
          : 'var(--coral)'
      : telemetry?.connected && streamConnected
        ? 'var(--emerald)'
        : telemetry?.connected
          ? 'var(--amber)'
          : 'var(--coral)';

  return (
    <header
      className="titlebar-drag h-[38px] shrink-0 flex items-center justify-between px-3 border-b"
      style={{
        backgroundColor: 'var(--bg-sidebar)',
        borderColor: 'var(--border-subtle)',
        paddingRight: desktop ? '144px' : '12px',
      }}
    >
      {/* Left: Brand Mark + Mode-Aware Status Strip */}
      <div className="flex items-center gap-3 min-w-0">
        <div className="flex items-center gap-2 shrink-0">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <rect
              x="1.5"
              y="1.5"
              width="21"
              height="21"
              rx="5"
              fill="var(--bg-elevated)"
              stroke="var(--border-strong)"
              strokeWidth="1.2"
            />
            <path
              d="M6.2 12.6a8.2 8.2 0 0 1 11.6 0"
              stroke="var(--text-muted)"
              strokeWidth="1.7"
              strokeLinecap="round"
            />
            <path
              d="M8.6 15a4.8 4.8 0 0 1 6.8 0"
              stroke="var(--accent)"
              strokeWidth="1.8"
              strokeLinecap="round"
            />
            <circle cx="12" cy="17.8" r="1.8" fill="var(--emerald)" />
          </svg>
          <span className="text-[13px] font-semibold tracking-tight" style={{ color: 'var(--text-primary)' }}>
            NetPulse
          </span>
        </div>

        <span className="h-3.5 w-px shrink-0" style={{ backgroundColor: 'var(--border-subtle)' }} />

        {/* Live Telemetry / Status Pill */}
        <div className="flex items-center gap-2 text-[11px] truncate">
          <span
            className="w-2 h-2 rounded-full shrink-0"
            style={{ backgroundColor: statusDotColor }}
            title={streamConnected ? 'Live-Aktualisierung aktiv' : 'Verbindung wird hergestellt'}
          />
          {uiMode === 'normal' ? (
            telemetry?.connected ? (
              <span className="truncate" style={{ color: 'var(--text-secondary)' }}>
                <strong style={{ color: 'var(--text-primary)' }}>{telemetry.ssid}</strong>
                {' · '}
                <span>{health.statusLabel}</span>
              </span>
            ) : (
              <span style={{ color: 'var(--text-muted)' }}>Nicht verbunden</span>
            )
          ) : telemetry?.connected ? (
            <span className="font-mono-num truncate" style={{ color: 'var(--text-secondary)' }}>
              <strong style={{ color: 'var(--text-primary)' }}>{telemetry.ssid}</strong>
              {' · '}
              {telemetry.band}
              {telemetry.channel !== null ? ` · Ch ${telemetry.channel}` : ''}
              {telemetry.channelWidthMhz ? ` (${telemetry.channelWidthMhz} MHz)` : ''}
              {telemetry.rssiDbm !== null ? ` · ${telemetry.rssiDbm} dBm` : ''}
            </span>
          ) : (
            <span className="font-mono-num" style={{ color: 'var(--text-muted)' }}>
              Kein aktives WLAN
            </span>
          )}
        </div>
      </div>

      {/* Right: Segmented Experience Mode Toggle + Utility Controls */}
      <div className="titlebar-no-drag flex items-center gap-2 shrink-0">
        {/* Unobtrusive Segmented Mode Toggle (Normal | Profi) */}
        <div
          role="group"
          aria-label="Ansichtsmodus"
          title="Ansichtsmodus wechseln (Ctrl+M)"
          className="h-[26px] p-[2px] rounded-md border inline-flex items-center"
          style={{
            backgroundColor: 'var(--bg-canvas)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          {(['normal', 'pro'] as const).map((mode) => {
            const active = uiMode === mode;
            return (
              <button
                key={mode}
                type="button"
                aria-pressed={active}
                onClick={() => onChangeMode(mode)}
                className="h-[20px] px-2.5 rounded-[4px] text-[11px] font-medium cursor-pointer transition-colors"
                style={{
                  backgroundColor: active ? 'var(--bg-elevated)' : 'transparent',
                  color: active ? 'var(--text-primary)' : 'var(--text-muted)',
                  border: active ? '1px solid var(--border-subtle)' : '1px solid transparent',
                }}
              >
                {mode === 'normal' ? 'Normal' : 'Profi'}
              </button>
            );
          })}
        </div>

        {router?.loginUrl && (
          <button
            type="button"
            onClick={onOpenRouter}
            className="h-[26px] px-2.5 rounded text-[11px] font-medium inline-flex items-center gap-1.5 cursor-pointer border transition-colors"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-primary)',
            }}
            title={`Router-Oberfläche im Browser öffnen (${router.loginUrl}) [O]`}
          >
            <ExternalLink size={12} style={{ color: 'var(--accent)' }} />
            <span className="hidden sm:inline">Router öffnen</span>
            {uiMode === 'pro' && (
              <span className="font-mono-num hidden md:inline" style={{ color: 'var(--text-muted)' }}>
                {router.gatewayIp}
              </span>
            )}
          </button>
        )}

        <button
          type="button"
          onClick={onRefreshAll}
          className="h-[26px] w-[26px] rounded inline-flex items-center justify-center cursor-pointer border"
          style={{
            backgroundColor: 'transparent',
            borderColor: 'transparent',
            color: 'var(--text-secondary)',
          }}
          title="Daten aktualisieren [R]"
        >
          <RefreshCw size={13} />
        </button>

        <button
          type="button"
          onClick={onOpenShortcuts}
          className="h-[26px] w-[26px] rounded inline-flex items-center justify-center cursor-pointer border"
          style={{
            backgroundColor: 'transparent',
            borderColor: 'transparent',
            color: 'var(--text-secondary)',
          }}
          title="Tastatur-Shortcuts [?]"
        >
          <Keyboard size={13} />
        </button>

        <button
          type="button"
          onClick={onToggleTheme}
          className="h-[26px] w-[26px] rounded inline-flex items-center justify-center cursor-pointer border"
          style={{
            backgroundColor: 'transparent',
            borderColor: 'transparent',
            color: 'var(--text-secondary)',
          }}
          title="Dark / Light Theme umschalten [T]"
        >
          {theme === 'dark' ? <Sun size={13} /> : <Moon size={13} />}
        </button>
      </div>
    </header>
  );
}
