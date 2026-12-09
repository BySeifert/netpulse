import { Activity, ExternalLink, Gauge, Radio, ShieldCheck } from 'lucide-react';
import { APP_VERSION, GITHUB_ISSUES_URL, GITHUB_RELEASES_URL } from '../../../shared/appInfo';
import type { RouterProfile, UiMode, WifiInterfaceTelemetry } from '../../../shared/types';
import { api } from '../api/client';
import { evaluateConnectionHealth, getFriendlyRouterName } from '../utils/connectionHealth';

export type NavTab = 'overview' | 'speed' | 'spectrum' | 'audit';

interface SidebarProps {
  uiMode: UiMode;
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  telemetry: WifiInterfaceTelemetry | null;
  latestSpeedMbps: number | null;
  router: RouterProfile | null;
  modifiedAuditCount: number;
  speedtestRunning: boolean;
}

const PRO_NAV_ITEMS: Array<{
  id: NavTab;
  label: string;
  shortcut: string;
  icon: typeof Activity;
}> = [
  { id: 'overview', label: 'Übersicht', shortcut: '1', icon: Activity },
  { id: 'speed', label: 'Speed & Verlauf', shortcut: '2', icon: Gauge },
  { id: 'spectrum', label: 'Spektrum & Kanäle', shortcut: '3', icon: Radio },
  { id: 'audit', label: 'Audit & Rollback', shortcut: '4', icon: ShieldCheck },
];

const NORMAL_NAV_ITEMS: Array<{
  id: NavTab;
  label: string;
  shortcut: string;
  icon: typeof Activity;
}> = [
  { id: 'overview', label: 'WLAN-Status', shortcut: '1', icon: Activity },
  { id: 'speed', label: 'Speedtest', shortcut: '2', icon: Gauge },
];

export function Sidebar({
  uiMode,
  activeTab,
  onSelectTab,
  telemetry,
  latestSpeedMbps,
  router,
  modifiedAuditCount,
  speedtestRunning,
}: SidebarProps) {
  const navItems = uiMode === 'pro' ? PRO_NAV_ITEMS : NORMAL_NAV_ITEMS;
  const health = evaluateConnectionHealth(telemetry, latestSpeedMbps);

  return (
    <aside
      className="w-[216px] shrink-0 border-r flex flex-col justify-between p-2.5 select-none"
      style={{
        backgroundColor: 'var(--bg-sidebar)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      <div className="space-y-1">
        <div
          className="px-2.5 pt-1.5 pb-1 text-[10px] font-semibold uppercase tracking-[0.08em]"
          style={{ color: 'var(--text-muted)' }}
        >
          {uiMode === 'pro' ? 'Monitoring & Audit' : 'WLAN-Assistent'}
        </div>

        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className="w-full flex items-center justify-between px-2.5 py-2 rounded-md text-[13px] font-medium cursor-pointer transition-colors"
              style={{
                backgroundColor: active ? 'var(--bg-elevated)' : 'transparent',
                color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                border: active ? '1px solid var(--border-subtle)' : '1px solid transparent',
              }}
            >
              <span className="flex items-center gap-2.5 truncate">
                <Icon size={15} style={{ color: active ? 'var(--accent)' : 'var(--text-muted)' }} />
                <span className="truncate">{item.label}</span>
              </span>
              <span className="flex items-center gap-1.5 shrink-0">
                {item.id === 'speed' && speedtestRunning && (
                  <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: 'var(--accent)' }} />
                )}
                {uiMode === 'pro' && item.id === 'audit' && modifiedAuditCount > 0 && (
                  <span
                    className="font-mono-num text-[10px] px-1.5 py-0.5 rounded"
                    style={{ backgroundColor: 'var(--amber-soft)', color: 'var(--amber)' }}
                  >
                    {modifiedAuditCount}
                  </span>
                )}
                <span className="kbd">{item.shortcut}</span>
              </span>
            </button>
          );
        })}
      </div>

      {/* Bottom Compact Status Card (Mode-Aware) + Subtle Version & GitHub Footer */}
      <div className="space-y-2.5">
        {uiMode === 'normal' ? (
          <div className="panel-elevated p-3 space-y-2 text-[11.5px]">
            <div className="flex items-center justify-between gap-2">
              <span style={{ color: 'var(--text-muted)' }}>Verbindung</span>
              <span
                className="text-[10.5px] font-semibold px-1.5 py-0.5 rounded"
                style={{
                  backgroundColor:
                    health.tone === 'emerald'
                      ? 'var(--emerald-soft)'
                      : health.tone === 'amber'
                        ? 'var(--amber-soft)'
                        : 'var(--coral-soft)',
                  color:
                    health.tone === 'emerald'
                      ? 'var(--emerald)'
                      : health.tone === 'amber'
                        ? 'var(--amber)'
                        : 'var(--coral)',
                }}
              >
                {health.statusLabel}
              </span>
            </div>
            <div className="font-medium truncate" style={{ color: 'var(--text-primary)' }}>
              {telemetry?.connected ? telemetry.ssid : 'Kein WLAN aktiv'}
            </div>
            <div
              className="pt-2 border-t text-[11px] flex items-center justify-between gap-2"
              style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
            >
              <span style={{ color: 'var(--text-muted)' }}>Router</span>
              <span className="truncate text-right">{getFriendlyRouterName(router?.detectedModel)}</span>
            </div>
          </div>
        ) : (
          <div className="panel-elevated p-2.5 space-y-2 text-[11px]">
            <div className="flex items-center justify-between">
              <span style={{ color: 'var(--text-muted)' }}>Adapter</span>
              <span
                className="font-mono-num text-[10px] px-1.5 py-0.5 rounded"
                style={{
                  backgroundColor: telemetry?.connected ? 'var(--emerald-soft)' : 'var(--coral-soft)',
                  color: telemetry?.connected ? 'var(--emerald)' : 'var(--coral)',
                }}
              >
                {telemetry?.connected ? 'ONLINE' : 'OFFLINE'}
              </span>
            </div>
            <div
              className="font-medium truncate"
              style={{ color: 'var(--text-primary)' }}
              title={telemetry?.adapterDescription}
            >
              {telemetry?.adapterDescription || 'Windows WLAN'}
            </div>
            <div className="pt-1.5 border-t space-y-1" style={{ borderColor: 'var(--border-subtle)' }}>
              <div className="flex items-center justify-between gap-2">
                <span style={{ color: 'var(--text-muted)' }}>Gateway</span>
                <span className="font-mono-num" style={{ color: 'var(--text-secondary)' }}>
                  {router?.gatewayIp || '—'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span style={{ color: 'var(--text-muted)' }}>ISP</span>
                <span
                  className="truncate text-right"
                  style={{ color: 'var(--text-secondary)' }}
                  title={router?.isp.organization || ''}
                >
                  {router?.isp.organization || '—'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span style={{ color: 'var(--text-muted)' }}>GW Ping</span>
                <span className="font-mono-num" style={{ color: 'var(--text-secondary)' }}>
                  {telemetry?.gatewayPingMs !== null && telemetry?.gatewayPingMs !== undefined
                    ? `${telemetry.gatewayPingMs} ms`
                    : '—'}
                </span>
              </div>
            </div>
          </div>
        )}

        {/* Understated Version & GitHub Releases / Feedback Footer */}
        <div
          className="px-1 pt-2 border-t flex items-center justify-between gap-2 text-[10.5px]"
          style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}
        >
          <span className="font-mono-num">v{APP_VERSION}</span>
          <div className="inline-flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => void api.openExternalUrl(GITHUB_RELEASES_URL)}
              className="inline-flex items-center gap-1 cursor-pointer hover:underline bg-transparent border-0 p-0 text-[10.5px]"
              style={{ color: 'var(--text-muted)' }}
              title="GitHub Releases öffnen"
            >
              GitHub
              <ExternalLink size={9.5} />
            </button>
            <span style={{ color: 'var(--border-strong)' }}>·</span>
            <button
              type="button"
              onClick={() => void api.openExternalUrl(GITHUB_ISSUES_URL)}
              className="cursor-pointer hover:underline bg-transparent border-0 p-0 text-[10.5px]"
              style={{ color: 'var(--text-muted)' }}
              title="Feedback & Probleme auf GitHub melden"
            >
              Feedback
            </button>
          </div>
        </div>
      </div>
    </aside>
  );
}
