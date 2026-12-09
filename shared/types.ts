export type WifiBand = '2.4 GHz' | '5 GHz' | '6 GHz' | 'Unknown';

export type UiMode = 'normal' | 'pro';

export interface AppPreferences {
  uiMode: UiMode;
}

export interface WifiInterfaceTelemetry {
  timestamp: string;
  connected: boolean;
  interfaceName: string;
  adapterDescription: string;
  macAddress: string;
  state: string;
  ssid: string;
  bssid: string;
  band: WifiBand;
  channel: number | null;
  channelWidthMhz: number | null;
  channelWidthSource: 'audit' | 'phy-estimate' | 'unknown';
  isDfsChannel: boolean;
  euPowerLimitMw: number | null;
  radioType: string;
  wifiStandard: string; // e.g., "Wi-Fi 6 (802.11ax)"
  authentication: string;
  cipher: string;
  rxRateMbps: number | null;
  txRateMbps: number | null;
  signalPercent: number | null;
  rssiDbm: number | null;
  profile: string;
  gatewayPingMs: number | null;
  error?: string;
}

export interface TelemetryPoint {
  timestamp: string;
  signalPercent: number | null;
  rssiDbm: number | null;
  rxRateMbps: number | null;
  txRateMbps: number | null;
  gatewayPingMs: number | null;
  channel: number | null;
  band: WifiBand;
}

export interface NearbyNetwork {
  ssid: string;
  bssid: string;
  band: WifiBand;
  channel: number;
  signalPercent: number;
  rssiDbm: number;
  radioType: string;
  authentication: string;
  cipher: string;
  isCurrent: boolean;
}

export interface ChannelOccupancy {
  channel: number;
  band: '2.4 GHz' | '5 GHz';
  networkCount: number;
  maxSignalPercent: number;
  congestionScore: number; // 0..100
  isDfs: boolean;
  euPowerLimitMw: number;
  isCurrent: boolean;
  networks: string[];
}

export interface SpectrumScanResult {
  timestamp: string;
  currentSsid: string;
  currentBssid: string;
  currentBand: WifiBand;
  currentChannel: number | null;
  networks: NearbyNetwork[];
  channels24: ChannelOccupancy[];
  channels5: ChannelOccupancy[];
  recommendations: {
    band: '2.4 GHz' | '5 GHz';
    recommendedChannel: number;
    reason: string;
    severity: 'optimal' | 'info' | 'warning';
  }[];
  scanNote?: string;
}

export interface RouterProfile {
  gatewayIp: string | null;
  interfaceAlias: string | null;
  gatewayMac: string | null;
  ouiVendor: string | null;
  detectedModel: string;
  manufacturer: string;
  firmwareVersion: string | null;
  loginUrl: string | null;
  adminPathHint: string;
  wifiSettingsPath: string;
  detectionSources: string[];
  httpStatus: number | null;
  httpTitle: string | null;
  isp: {
    publicIp: string | null;
    asn: string | null;
    organization: string | null;
    city: string | null;
    country: string | null;
    colo: string | null;
    source: string | null;
  };
  detectedAt: string;
}

export interface SpeedtestRecord {
  id: number;
  label: string;
  downloadMbps: number;
  uploadMbps: number | null;
  latencyMs: number | null;
  jitterMs: number | null;
  gatewayPingMs: number | null;
  bytesTransferred: number;
  uploadBytesTransferred: number | null;
  durationSeconds: number | null;
  serverEndpoint: string;
  ssid: string | null;
  band: string | null;
  channel: number | null;
  channelWidthMhz: number | null;
  signalPercent: number | null;
  rssiDbm: number | null;
  rxRateMbps: number | null;
  txRateMbps: number | null;
  wifiStandard: string | null;
  isBaseline: boolean;
  source: 'live' | 'imported-csv';
  notes: string;
  createdAt: string;
}

export interface SpeedtestProgressEvent {
  phase:
    | 'gateway-ping'
    | 'server-select'
    | 'wan-latency'
    | 'download'
    | 'upload'
    | 'saving'
    | 'done'
    | 'error';
  progressPercent: number;
  phaseProgressPercent?: number;
  currentMbps?: number;
  downloadMbps?: number | null;
  uploadMbps?: number | null;
  downloadMinMbps?: number | null;
  downloadMaxMbps?: number | null;
  downloadAvgMbps?: number | null;
  uploadMinMbps?: number | null;
  uploadMaxMbps?: number | null;
  uploadAvgMbps?: number | null;
  bytesRead?: number;
  uploadBytesTransferred?: number;
  totalBytes?: number;
  elapsedSeconds?: number;
  phaseDurationSeconds?: number;
  activeStreams?: number;
  serverName?: string | null;
  serverHost?: string | null;
  serverColo?: string | null;
  gatewayPingMs?: number | null;
  latencyMs?: number | null;
  jitterMs?: number | null;
  downloadLoadedPingMs?: number | null;
  uploadLoadedPingMs?: number | null;
  message: string;
  result?: SpeedtestRecord;
}

export type AuditConfigCategory =
  | 'channels'
  | 'channel-width'
  | 'band-steering'
  | 'tx-power'
  | 'standards';

export interface AuditConfigItem {
  id: number;
  category: AuditConfigCategory;
  categoryLabel: string;
  parameter: string;
  routerPath: string;
  backupValue: string;
  currentValue: string;
  availableOptions: string;
  notes: string;
  updatedAt: string;
}

export type ExperimentStatus = 'planned' | 'active' | 'adopted' | 'rolled_back';

export interface AuditExperiment {
  id: number;
  title: string;
  parameter: string;
  routerPath: string;
  oldValue: string;
  newValue: string;
  hypothesis: string;
  outcomeSummary: string;
  technicalNotes: string;
  riskLevel: 'low' | 'medium' | 'high';
  status: ExperimentStatus;
  beforeMbps: number | null;
  afterMbps: number | null;
  rollbackSteps: string;
  createdAt: string;
  updatedAt: string;
}

export interface AuditOverview {
  routerSummary: {
    model: string;
    url: string;
    firmware: string;
    auditTimestamp: string;
    clientAdapter: string;
    importedFrom: string | null;
  };
  configs: AuditConfigItem[];
  experiments: AuditExperiment[];
  modifiedCount: number;
  rollbackChecklist: {
    parameter: string;
    routerPath: string;
    restoreValue: string;
    currentValue: string;
  }[];
}
