import type {
  AppPreferences,
  AuditConfigItem,
  AuditExperiment,
  AuditOverview,
  RouterProfile,
  SpectrumScanResult,
  SpeedtestProgressEvent,
  SpeedtestRecord,
  TelemetryPoint,
  UiMode,
  WifiInterfaceTelemetry,
} from '../../../shared/types';

export interface DesktopBridge {
  isDesktop: boolean;
  platform: string;
  openExternal: (url: string) => Promise<{ ok: boolean; error?: string }>;
  setTitleBarTheme: (theme: 'dark' | 'light') => void;
  onTrayAction: (callback: (action: string) => void) => () => void;
}

declare global {
  interface Window {
    netpulseDesktop?: DesktopBridge;
  }
}

export function isDesktopApp(): boolean {
  return Boolean(window.netpulseDesktop?.isDesktop);
}

async function apiJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init?.headers ?? {}),
    },
  });
  if (!res.ok) {
    let msg = `HTTP ${res.status}`;
    try {
      const errBody = (await res.json()) as { error?: string };
      if (errBody.error) msg = errBody.error;
    } catch {
      // ignore
    }
    throw new Error(msg);
  }
  return (await res.json()) as T;
}

export const api = {
  getPreferences: () => apiJson<AppPreferences>('/api/preferences'),

  updatePreferences: (patch: { uiMode: UiMode }) =>
    apiJson<AppPreferences>('/api/preferences', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  getTelemetryLive: () =>
    apiJson<{ current: WifiInterfaceTelemetry; history: TelemetryPoint[] }>('/api/telemetry/live'),

  scanSpectrum: (active = false) =>
    apiJson<SpectrumScanResult>(`/api/telemetry/networks?active=${active ? 'true' : 'false'}`),

  getRouter: (refresh = false) =>
    apiJson<RouterProfile>(`/api/router?refresh=${refresh ? 'true' : 'false'}`),

  openRouterExternal: async (url: string): Promise<void> => {
    if (window.netpulseDesktop?.openExternal) {
      const res = await window.netpulseDesktop.openExternal(url);
      if (!res.ok) {
        throw new Error(res.error || 'Router-URL konnte nicht im Browser geöffnet werden.');
      }
      return;
    }
    await apiJson('/api/router/open', {
      method: 'POST',
      body: JSON.stringify({ url }),
    });
  },

  openExternalUrl: async (url: string): Promise<void> => {
    if (window.netpulseDesktop?.openExternal) {
      await window.netpulseDesktop.openExternal(url);
      return;
    }
    window.open(url, '_blank', 'noopener,noreferrer');
  },

  getSpeedtests: () =>
    apiJson<{
      records: SpeedtestRecord[];
      baselineId: number | null;
      baselineMbps: number | null;
      running: boolean;
    }>('/api/speedtests'),

  updateSpeedtest: (id: number, patch: { label?: string; notes?: string; isBaseline?: boolean }) =>
    apiJson<SpeedtestRecord>(`/api/speedtests/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  deleteSpeedtest: (id: number) =>
    apiJson<{ ok: boolean }>(`/api/speedtests/${id}`, {
      method: 'DELETE',
    }),

  cancelSpeedtest: () =>
    apiJson<{ ok: boolean; cancelled: boolean }>('/api/speedtests/cancel', {
      method: 'POST',
    }),

  getAudit: () => apiJson<AuditOverview>('/api/audit'),

  updateAuditConfig: (
    id: number,
    patch: Partial<Pick<AuditConfigItem, 'currentValue' | 'backupValue' | 'routerPath' | 'notes'>>,
  ) =>
    apiJson<AuditConfigItem>(`/api/audit/configs/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  createAuditConfig: (item: Omit<AuditConfigItem, 'id' | 'updatedAt'>) =>
    apiJson<AuditConfigItem>('/api/audit/configs', {
      method: 'POST',
      body: JSON.stringify(item),
    }),

  createExperiment: (exp: Omit<AuditExperiment, 'id' | 'createdAt' | 'updatedAt'>) =>
    apiJson<AuditExperiment>('/api/audit/experiments', {
      method: 'POST',
      body: JSON.stringify(exp),
    }),

  updateExperiment: (id: number, patch: Partial<AuditExperiment>) =>
    apiJson<AuditExperiment>(`/api/audit/experiments/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  deleteExperiment: (id: number) =>
    apiJson<{ ok: boolean }>(`/api/audit/experiments/${id}`, {
      method: 'DELETE',
    }),

  reimportAuditData: () =>
    apiJson<{
      foundDir: string | null;
      importedSpeedtests: number;
      importedConfigs: number;
      importedExperiments: number;
    }>('/api/audit/import', { method: 'POST' }),
};

export function streamSpeedtest(
  params: { label: string; durationSeconds?: number; notes?: string },
  onEvent: (event: SpeedtestProgressEvent) => void,
): () => void {
  const qs = new URLSearchParams({
    label: params.label,
    ...(params.durationSeconds ? { duration: String(params.durationSeconds) } : {}),
    ...(params.notes ? { notes: params.notes } : {}),
  });
  const es = new EventSource(`/api/speedtests/stream-run?${qs.toString()}`);
  let finished = false;

  es.addEventListener('progress', (ev) => {
    try {
      const parsed = JSON.parse((ev as MessageEvent).data) as SpeedtestProgressEvent;
      if (parsed.phase === 'done' || parsed.phase === 'error') {
        finished = true;
        es.close();
      }
      onEvent(parsed);
    } catch {
      // ignore malformed event
    }
  });

  es.onerror = () => {
    es.close();
    if (!finished) {
      finished = true;
      onEvent({
        phase: 'error',
        progressPercent: 0,
        message: 'Verbindung zum Speedtest-Stream wurde unterbrochen.',
      });
    }
  };

  return () => {
    finished = true;
    es.close();
  };
}
