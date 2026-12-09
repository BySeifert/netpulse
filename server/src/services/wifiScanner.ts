import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type {
  ChannelOccupancy,
  NearbyNetwork,
  SpectrumScanResult,
  WifiBand,
  WifiInterfaceTelemetry,
} from '../../../shared/types';

const execFileAsync = promisify(execFile);

const CHANNELS_24 = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13];
const CHANNELS_5 = [36, 40, 44, 48, 52, 56, 60, 64, 100, 104, 108, 112, 116, 120, 124, 128, 132, 136, 140];

export function isDfsChannel(channel: number | null, band: WifiBand): boolean {
  if (channel === null || band !== '5 GHz') return false;
  return (channel >= 52 && channel <= 64) || (channel >= 100 && channel <= 144);
}

export function getEuPowerLimitMw(channel: number | null, band: WifiBand): number | null {
  if (channel === null) return null;
  if (band === '2.4 GHz') return 100;
  if (band === '5 GHz') {
    if (channel >= 36 && channel <= 64) return 200;
    if (channel >= 100 && channel <= 140) return 1000;
    if (channel >= 149) return 25;
  }
  if (band === '6 GHz') return 200;
  return null;
}

export function mapRadioTypeToStandard(radioType: string): string {
  const rt = radioType.toLowerCase().trim();
  if (rt.includes('802.11be')) return 'Wi-Fi 7 (802.11be)';
  if (rt.includes('802.11ax')) return 'Wi-Fi 6 (802.11ax)';
  if (rt.includes('802.11ac')) return 'Wi-Fi 5 (802.11ac)';
  if (rt.includes('802.11n')) return 'Wi-Fi 4 (802.11n)';
  if (rt.includes('802.11a')) return '802.11a';
  if (rt.includes('802.11g')) return '802.11g';
  if (rt.includes('802.11b')) return '802.11b';
  return radioType || 'Unknown';
}

export function parseBand(rawBand: string, channel: number | null): WifiBand {
  const b = rawBand.toLowerCase().replace(',', '.');
  if (b.includes('6 ghz')) return '6 GHz';
  if (b.includes('5 ghz')) return '5 GHz';
  if (b.includes('2.4 ghz') || b.includes('2,4 ghz')) return '2.4 GHz';
  if (channel !== null) {
    if (channel >= 1 && channel <= 14) return '2.4 GHz';
    if (channel >= 32 && channel <= 177) return '5 GHz';
  }
  return 'Unknown';
}

export function estimateRssiFromPercent(signalPercent: number | null): number | null {
  if (signalPercent === null) return null;
  const clamped = Math.max(0, Math.min(100, signalPercent));
  return Math.round(clamped / 2 - 100);
}

export function estimateChannelWidth(
  band: WifiBand,
  radioType: string,
  rxMbps: number | null,
  txMbps: number | null,
  auditKnownWidths?: Partial<Record<WifiBand, number>>,
): { width: number | null; source: 'audit' | 'phy-estimate' | 'unknown' } {
  if (auditKnownWidths && auditKnownWidths[band]) {
    return { width: auditKnownWidths[band] ?? null, source: 'audit' };
  }

  const maxRate = Math.max(rxMbps ?? 0, txMbps ?? 0);
  if (maxRate <= 0) return { width: null, source: 'unknown' };

  const rt = radioType.toLowerCase();
  if (band === '2.4 GHz') {
    if (rt.includes('ax')) {
      return { width: maxRate > 287 ? 40 : 20, source: 'phy-estimate' };
    }
    return { width: maxRate > 150 ? 40 : 20, source: 'phy-estimate' };
  }

  if (band === '5 GHz' || band === '6 GHz') {
    if (rt.includes('ax') || rt.includes('be')) {
      if (maxRate > 1201) return { width: 160, source: 'phy-estimate' };
      if (maxRate > 574) return { width: 80, source: 'phy-estimate' };
      if (maxRate > 287) return { width: 40, source: 'phy-estimate' };
      return { width: 20, source: 'phy-estimate' };
    }
    if (rt.includes('ac')) {
      if (maxRate > 867) return { width: 160, source: 'phy-estimate' };
      if (maxRate > 400) return { width: 80, source: 'phy-estimate' };
      if (maxRate > 200) return { width: 40, source: 'phy-estimate' };
      return { width: 20, source: 'phy-estimate' };
    }
  }

  return { width: null, source: 'unknown' };
}

async function runNetsh(args: string[]): Promise<string> {
  const command = `chcp 65001 >nul && netsh ${args.join(' ')}`;
  const { stdout } = await execFileAsync('cmd.exe', ['/d', '/s', '/c', command], {
    timeout: 6000,
    windowsHide: true,
    encoding: 'utf8',
    maxBuffer: 4 * 1024 * 1024,
  });
  return stdout;
}

export async function pingHostOnce(host: string): Promise<number | null> {
  if (!host || !/^[a-zA-Z0-9.:-]+$/.test(host)) return null;
  try {
    const { stdout } = await execFileAsync('ping.exe', ['-n', '1', '-w', '800', host], {
      timeout: 2500,
      windowsHide: true,
      encoding: 'utf8',
    });
    // Match German "Zeit=2ms" / "Zeit<1ms" and English "time=2ms" / "time<1ms"
    const match = stdout.match(/(?:Zeit|time)\s*([=<])\s*(\d+)\s*ms/i);
    if (!match) return null;
    const op = match[1];
    const val = Number.parseInt(match[2], 10);
    if (Number.isNaN(val)) return null;
    return op === '<' ? 0.5 : val;
  } catch {
    return null;
  }
}

export async function pingHostAverage(host: string, count = 4): Promise<{ avgMs: number | null; samples: number[] }> {
  if (!host || !/^[a-zA-Z0-9.:-]+$/.test(host)) return { avgMs: null, samples: [] };
  try {
    const { stdout } = await execFileAsync('ping.exe', ['-n', String(count), '-w', '1000', host], {
      timeout: 6000,
      windowsHide: true,
      encoding: 'utf8',
    });
    const samples: number[] = [];
    const regex = /(?:Zeit|time)\s*([=<])\s*(\d+)\s*ms/gi;
    let m: RegExpExecArray | null;
    while ((m = regex.exec(stdout)) !== null) {
      const val = Number.parseInt(m[2], 10);
      if (!Number.isNaN(val)) {
        samples.push(m[1] === '<' ? 0.5 : val);
      }
    }
    if (samples.length === 0) return { avgMs: null, samples: [] };
    const avg = samples.reduce((a, b) => a + b, 0) / samples.length;
    return { avgMs: Number(avg.toFixed(1)), samples };
  } catch {
    return { avgMs: null, samples: [] };
  }
}

function normalizeKey(rawKey: string): string {
  return rawKey
    .trim()
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/\s+/g, ' ');
}

function parseNumber(val: string | undefined): number | null {
  if (!val) return null;
  const cleaned = val.replace(',', '.').match(/-?\d+(?:\.\d+)?/);
  if (!cleaned) return null;
  const num = Number.parseFloat(cleaned[0]);
  return Number.isFinite(num) ? num : null;
}

export async function getLiveWifiTelemetry(
  gatewayIp?: string | null,
  auditKnownWidths?: Partial<Record<WifiBand, number>>,
): Promise<WifiInterfaceTelemetry> {
  const timestamp = new Date().toISOString();
  try {
    const [raw, gatewayPingMs] = await Promise.all([
      runNetsh(['wlan', 'show', 'interfaces']),
      gatewayIp ? pingHostOnce(gatewayIp) : Promise.resolve(null),
    ]);

    const lines = raw.split(/\r?\n/);
    const kv = new Map<string, string>();

    for (const line of lines) {
      const idx = line.indexOf(':');
      if (idx === -1) continue;
      const key = normalizeKey(line.slice(0, idx));
      const val = line.slice(idx + 1).trim();
      if (!key) continue;
      // Keep first interface block if multiple exist
      if (key === 'name' && kv.has('name') && kv.has('status')) {
        break;
      }
      kv.set(key, val);
    }

    const getField = (...candidates: string[]): string => {
      for (const c of candidates) {
        if (kv.has(c)) return kv.get(c)!;
      }
      for (const c of candidates) {
        for (const [k, v] of kv.entries()) {
          if (k.startsWith(c)) return v;
        }
      }
      for (const c of candidates) {
        for (const [k, v] of kv.entries()) {
          if (k.includes(c)) return v;
        }
      }
      return '';
    };

    const interfaceName = getField('name') || 'WLAN';
    const adapterDescription = getField('beschreibung', 'description') || 'Unknown Adapter';
    const macAddress = getField('physische adresse', 'physical address');
    const state = getField('status', 'state') || 'Unknown';
    const connected = /verbunden|connected/i.test(state) && !/nicht verbunden|disconnected|getrennt/i.test(state);

    const ssid = getField('ssid');
    const bssid = getField('ap bssid', 'bssid');
    const rawBand = getField('bereich', 'band');
    const channel = parseNumber(getField('kanal', 'channel'));
    const band = parseBand(rawBand, channel);
    const radioType = getField('funktyp', 'radio type');
    const authentication = getField('authentifizierung', 'authentication');
    const cipher = getField('verschluesselungsverfahren', 'chiffre', 'cipher');
    const rxRateMbps = parseNumber(getField('empfangsrate', 'receive rate'));
    const txRateMbps = parseNumber(getField('uebertragungsrate', 'bertragungsrate', 'transmit rate'));
    const signalPercent = parseNumber(getField('signal'));
    const rssiParsed = parseNumber(getField('rssi'));
    const rssiDbm = rssiParsed !== null ? rssiParsed : estimateRssiFromPercent(signalPercent);
    const profile = getField('profil', 'profile');

    const { width: channelWidthMhz, source: channelWidthSource } = estimateChannelWidth(
      band,
      radioType,
      rxRateMbps,
      txRateMbps,
      auditKnownWidths,
    );

    return {
      timestamp,
      connected,
      interfaceName,
      adapterDescription,
      macAddress,
      state,
      ssid,
      bssid,
      band,
      channel,
      channelWidthMhz,
      channelWidthSource,
      isDfsChannel: isDfsChannel(channel, band),
      euPowerLimitMw: getEuPowerLimitMw(channel, band),
      radioType,
      wifiStandard: mapRadioTypeToStandard(radioType),
      authentication,
      cipher,
      rxRateMbps,
      txRateMbps,
      signalPercent,
      rssiDbm,
      profile,
      gatewayPingMs,
    };
  } catch (err) {
    return {
      timestamp,
      connected: false,
      interfaceName: 'WLAN',
      adapterDescription: 'Nicht verfügbar',
      macAddress: '',
      state: 'Fehler',
      ssid: '',
      bssid: '',
      band: 'Unknown',
      channel: null,
      channelWidthMhz: null,
      channelWidthSource: 'unknown',
      isDfsChannel: false,
      euPowerLimitMw: null,
      radioType: '',
      wifiStandard: 'Unknown',
      authentication: '',
      cipher: '',
      rxRateMbps: null,
      txRateMbps: null,
      signalPercent: null,
      rssiDbm: null,
      profile: '',
      gatewayPingMs: null,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

async function triggerWindowsWlanScan(): Promise<void> {
  // Uses documented Windows WLAN API (Wlanapi.dll WlanScan) to refresh cached BSSIDs if permitted
  const psScript = `
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public class WlanScanner {
  [DllImport("wlanapi.dll")] public static extern uint WlanOpenHandle(uint ver, IntPtr r, out uint neg, out IntPtr h);
  [DllImport("wlanapi.dll")] public static extern uint WlanCloseHandle(IntPtr h, IntPtr r);
  [DllImport("wlanapi.dll")] public static extern uint WlanEnumInterfaces(IntPtr h, IntPtr r, out IntPtr list);
  [DllImport("wlanapi.dll")] public static extern uint WlanScan(IntPtr h, ref Guid g, IntPtr ssid, IntPtr raw, IntPtr r);
  [DllImport("wlanapi.dll")] public static extern void WlanFreeMemory(IntPtr p);
  public static void Scan() {
    uint neg; IntPtr h;
    if (WlanOpenHandle(2, IntPtr.Zero, out neg, out h) != 0) return;
    try {
      IntPtr list;
      if (WlanEnumInterfaces(h, IntPtr.Zero, out list) == 0) {
        try {
          int count = Marshal.ReadInt32(list, 0);
          for (int i = 0; i < count; i++) {
            Guid g = (Guid)Marshal.PtrToStructure(IntPtr.Add(list, 8 + i * 532), typeof(Guid));
            WlanScan(h, ref g, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero);
          }
        } finally { WlanFreeMemory(list); }
      }
    } finally { WlanCloseHandle(h, IntPtr.Zero); }
  }
}
"@
[WlanScanner]::Scan()
Start-Sleep -Milliseconds 1200
`;
  try {
    await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psScript], {
      timeout: 5000,
      windowsHide: true,
    });
  } catch {
    // Non-fatal: fall back to cached netsh scan output
  }
}

export async function scanWifiSpectrum(activeRefresh = false): Promise<SpectrumScanResult> {
  const timestamp = new Date().toISOString();
  if (activeRefresh) {
    await triggerWindowsWlanScan();
  }

  const [iface, rawNetworks] = await Promise.all([
    getLiveWifiTelemetry(),
    runNetsh(['wlan', 'show', 'networks', 'mode=bssid']).catch(() => ''),
  ]);

  const networks: NearbyNetwork[] = [];
  const lines = rawNetworks.split(/\r?\n/);

  let currentSsid = '';
  let currentAuth = '';
  let currentCipher = '';
  let activeBssid: Partial<NearbyNetwork> | null = null;

  const commitBssid = () => {
    if (activeBssid && activeBssid.bssid) {
      const ch = activeBssid.channel ?? 0;
      const band = activeBssid.band && activeBssid.band !== 'Unknown' ? activeBssid.band : parseBand('', ch || null);
      const sig = activeBssid.signalPercent ?? 0;
      const isCurrent =
        iface.bssid.length > 0 && activeBssid.bssid.toLowerCase() === iface.bssid.toLowerCase();
      networks.push({
        ssid: currentSsid || '(Versteckte SSID)',
        bssid: activeBssid.bssid,
        band,
        channel: ch,
        signalPercent: sig,
        rssiDbm: estimateRssiFromPercent(sig) ?? -90,
        radioType: activeBssid.radioType || 'Unknown',
        authentication: currentAuth,
        cipher: currentCipher,
        isCurrent,
      });
    }
    activeBssid = null;
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    const ssidMatch = line.match(/^SSID\s+\d+\s*:\s*(.*)$/i);
    if (ssidMatch) {
      commitBssid();
      currentSsid = ssidMatch[1].trim();
      currentAuth = '';
      currentCipher = '';
      continue;
    }

    const bssidMatch = line.match(/^BSSID\s+\d+\s*:\s*([0-9a-f:]{17})$/i);
    if (bssidMatch) {
      commitBssid();
      activeBssid = { bssid: bssidMatch[1].toLowerCase() };
      continue;
    }

    const idx = line.indexOf(':');
    if (idx === -1) continue;
    const key = normalizeKey(line.slice(0, idx));
    const val = line.slice(idx + 1).trim();

    if (!activeBssid) {
      if (key.includes('authentifizierung') || key.includes('authentication')) {
        currentAuth = val;
      } else if (key.includes('verschluesselung') || key.includes('encryption')) {
        currentCipher = val;
      }
    } else {
      if (key === 'signal') {
        activeBssid.signalPercent = parseNumber(val) ?? 0;
      } else if (key.includes('funktyp') || key.includes('radio type')) {
        activeBssid.radioType = val;
      } else if (key === 'band' || key.includes('bereich')) {
        activeBssid.band = parseBand(val, null);
      } else if (key === 'kanal' || key === 'channel') {
        activeBssid.channel = parseNumber(val) ?? 0;
      }
    }
  }
  commitBssid();

  // Compute channel occupancy for 2.4 GHz (including adjacent-channel overlap!)
  const channels24: ChannelOccupancy[] = CHANNELS_24.map((ch) => {
    const direct = networks.filter((n) => n.band === '2.4 GHz' && n.channel === ch);
    let score = 0;
    for (const n of networks.filter((net) => net.band === '2.4 GHz')) {
      const dist = Math.abs(n.channel - ch);
      if (dist === 0) score += Math.max(18, n.signalPercent * 0.7);
      else if (dist === 1) score += n.signalPercent * 0.45;
      else if (dist === 2) score += n.signalPercent * 0.25;
      else if (dist === 3) score += n.signalPercent * 0.1;
    }
    return {
      channel: ch,
      band: '2.4 GHz',
      networkCount: direct.length,
      maxSignalPercent: direct.reduce((m, n) => Math.max(m, n.signalPercent), 0),
      congestionScore: Math.min(100, Math.round(score)),
      isDfs: false,
      euPowerLimitMw: 100,
      isCurrent: iface.band === '2.4 GHz' && iface.channel === ch,
      networks: direct.map((n) => n.ssid),
    };
  });

  // Compute channel occupancy for 5 GHz
  const channels5: ChannelOccupancy[] = CHANNELS_5.map((ch) => {
    const direct = networks.filter((n) => n.band === '5 GHz' && n.channel === ch);
    const others = direct.filter((n) => !n.isCurrent);
    const score = others.reduce((acc, n) => acc + Math.max(20, n.signalPercent * 0.8), 0);
    return {
      channel: ch,
      band: '5 GHz',
      networkCount: direct.length,
      maxSignalPercent: direct.reduce((m, n) => Math.max(m, n.signalPercent), 0),
      congestionScore: Math.min(100, Math.round(score)),
      isDfs: isDfsChannel(ch, '5 GHz'),
      euPowerLimitMw: getEuPowerLimitMw(ch, '5 GHz') ?? 200,
      isCurrent: iface.band === '5 GHz' && iface.channel === ch,
      networks: direct.map((n) => n.ssid),
    };
  });

  // Generate deterministic engineering recommendations
  const recommendations: SpectrumScanResult['recommendations'] = [];

  const nonOverlapping24 = [1, 6, 11].map((c) => channels24.find((x) => x.channel === c)!);
  nonOverlapping24.sort((a, b) => a.congestionScore - b.congestionScore);
  const best24 = nonOverlapping24[0];
  recommendations.push({
    band: '2.4 GHz',
    recommendedChannel: best24.channel,
    reason:
      best24.congestionScore === 0
        ? `Kanal ${best24.channel} (überlappungsfrei, 20 MHz empfohlen) ist im aktuellen Scan frei.`
        : `Kanal ${best24.channel} weist unter den überlappungsfreien Kanälen (1/6/11) die geringste Belegung auf (Score ${best24.congestionScore}/100).`,
    severity: best24.congestionScore <= 15 ? 'optimal' : 'info',
  });

  // For 5 GHz, prefer 1000 mW EU band (100-112) if free, avoiding TDWR weather radar 120-128
  const preferredHighPower5 = [100, 104, 108, 112]
    .map((c) => channels5.find((x) => x.channel === c)!)
    .sort((a, b) => a.congestionScore - b.congestionScore);
  const best5 = preferredHighPower5[0];
  const current5IsLowPowerDfs = iface.band === '5 GHz' && iface.channel !== null && iface.channel >= 52 && iface.channel <= 64;
  recommendations.push({
    band: '5 GHz',
    recommendedChannel: best5.channel,
    reason: current5IsLowPowerDfs
      ? `Aktuell auf DFS-Kanal ${iface.channel} (200 mW EU-Limit). Kanal ${best5.channel} (80 MHz) erlaubt bis zu 1000 mW Sendeleistung für deutlich stabileres Signal.`
      : `Kanal ${best5.channel} im oberen 5-GHz-Band (1000 mW EU-Sendeleistung, 80 MHz) ist frei und vermeidet Wetterradar-Kanäle (120–128).`,
    severity: current5IsLowPowerDfs ? 'warning' : 'optimal',
  });

  const scanNote =
    networks.length <= 1
      ? 'Windows hat nur das aktuell verbundene Netzwerk aus dem Scan-Cache gemeldet. Ein aktiver Scan oder aktivierte Windows-Standortberechtigung für WLAN-Scans liefert alle Nachbar-APs.'
      : undefined;

  return {
    timestamp,
    currentSsid: iface.ssid,
    currentBssid: iface.bssid,
    currentBand: iface.band,
    currentChannel: iface.channel,
    networks,
    channels24,
    channels5,
    recommendations,
    scanNote,
  };
}
