import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { RouterProfile } from '../../../shared/types';

const execFileAsync = promisify(execFile);

interface OuiEntry {
  vendor: string;
  likelyModel: string;
  adminPathHint: string;
  wifiSettingsPath: string;
}

// Curated OUI prefix table (first 6 hex chars, uppercase) for common DACH/European & prosumer routers
const OUI_TABLE: Record<string, OuiEntry> = {
  '641B85': {
    vendor: 'Arris / CommScope (Vodafone)',
    likelyModel: 'Vodafone Station (DOCSIS 3.1)',
    adminPathHint: 'Oben rechts Experten-Modus aktivieren',
    wifiSettingsPath: 'WLAN -> Einstellungen -> 2.4 GHz / 5 GHz',
  },
  '905C44': {
    vendor: 'Compal / Vodafone',
    likelyModel: 'Vodafone Station',
    adminPathHint: 'Experten-Modus aktivieren',
    wifiSettingsPath: 'WLAN -> Einstellungen',
  },
  '3C8994': {
    vendor: 'Arris / Vodafone',
    likelyModel: 'Vodafone Station',
    adminPathHint: 'Experten-Modus aktivieren',
    wifiSettingsPath: 'WLAN -> Einstellungen',
  },
  'C80E14': {
    vendor: 'AVM GmbH',
    likelyModel: 'FRITZ!Box',
    adminPathHint: 'Anmeldung über fritz.box oder Gateway-IP',
    wifiSettingsPath: 'WLAN -> Funkkanal -> Funkkanal-Einstellungen anpassen',
  },
  'E0286D': {
    vendor: 'AVM GmbH',
    likelyModel: 'FRITZ!Box',
    adminPathHint: 'Anmeldung über fritz.box oder Gateway-IP',
    wifiSettingsPath: 'WLAN -> Funkkanal',
  },
  'DC396F': {
    vendor: 'AVM GmbH',
    likelyModel: 'FRITZ!Box',
    adminPathHint: 'Anmeldung über fritz.box oder Gateway-IP',
    wifiSettingsPath: 'WLAN -> Funkkanal',
  },
  '74427F': {
    vendor: 'AVM GmbH',
    likelyModel: 'FRITZ!Box',
    adminPathHint: 'Anmeldung über fritz.box oder Gateway-IP',
    wifiSettingsPath: 'WLAN -> Funkkanal',
  },
  'B0F208': {
    vendor: 'AVM GmbH',
    likelyModel: 'FRITZ!Box',
    adminPathHint: 'Anmeldung über fritz.box oder Gateway-IP',
    wifiSettingsPath: 'WLAN -> Funkkanal',
  },
  '7483C2': {
    vendor: 'Ubiquiti Inc.',
    likelyModel: 'Ubiquiti UniFi Gateway / Dream Machine',
    adminPathHint: 'UniFi OS Network Console',
    wifiSettingsPath: 'Settings -> WiFi / Radios -> Channel & Width',
  },
  'F492BF': {
    vendor: 'Ubiquiti Inc.',
    likelyModel: 'Ubiquiti UniFi',
    adminPathHint: 'UniFi OS Network Console',
    wifiSettingsPath: 'Settings -> WiFi / Radios',
  },
  '245A4C': {
    vendor: 'Ubiquiti Inc.',
    likelyModel: 'Ubiquiti UniFi',
    adminPathHint: 'UniFi OS Network Console',
    wifiSettingsPath: 'Settings -> WiFi / Radios',
  },
  '880355': {
    vendor: 'Arcadyan / Telekom',
    likelyModel: 'Telekom Speedport',
    adminPathHint: 'Anmeldung über speedport.ip mit Gerätepasswort',
    wifiSettingsPath: 'Netzwerk -> WLAN -> Funkkanal & Modus',
  },
  '00264D': {
    vendor: 'Arcadyan / Telekom',
    likelyModel: 'Telekom Speedport',
    adminPathHint: 'Anmeldung über speedport.ip',
    wifiSettingsPath: 'Netzwerk -> WLAN',
  },
  '50C7BF': {
    vendor: 'TP-Link',
    likelyModel: 'TP-Link Archer / Deco Router',
    adminPathHint: 'Erweiterte Einstellungen (Advanced)',
    wifiSettingsPath: 'Wireless -> Wireless Settings',
  },
  '18D6C7': {
    vendor: 'TP-Link',
    likelyModel: 'TP-Link Router',
    adminPathHint: 'Advanced -> Wireless',
    wifiSettingsPath: 'Wireless -> Channel & Channel Width',
  },
  '04D4C4': {
    vendor: 'ASUSTeK Computer',
    likelyModel: 'ASUS Wireless Router',
    adminPathHint: 'router.asus.com oder Gateway-IP',
    wifiSettingsPath: 'Wireless -> General -> Control Channel & Bandwidth',
  },
  'C40415': {
    vendor: 'Netgear',
    likelyModel: 'Netgear Router',
    adminPathHint: 'routerlogin.net oder Gateway-IP',
    wifiSettingsPath: 'Advanced -> Setup -> Wireless Setup',
  },
};

interface GatewayInfo {
  gatewayIp: string | null;
  interfaceAlias: string | null;
  gatewayMac: string | null;
}

async function discoverWindowsGateway(): Promise<GatewayInfo> {
  // Primary: PowerShell Get-NetRoute + Get-NetNeighbor (preferring WLAN/lowest metric)
  const psCmd = `
$routes = Get-NetRoute -DestinationPrefix '0.0.0.0/0' -ErrorAction SilentlyContinue | Sort-Object RouteMetric, InterfaceMetric
$wlan = $routes | Where-Object { $_.InterfaceAlias -match 'Wi-?Fi|WLAN' } | Select-Object -First 1
$chosen = if ($wlan) { $wlan } else { $routes | Select-Object -First 1 }
if ($chosen) {
  $gw = $chosen.NextHop
  $nbr = Get-NetNeighbor -IPAddress $gw -InterfaceIndex $chosen.InterfaceIndex -ErrorAction SilentlyContinue | Select-Object -First 1
  if (-not $nbr) { $nbr = Get-NetNeighbor -IPAddress $gw -ErrorAction SilentlyContinue | Where-Object { $_.LinkLayerAddress } | Select-Object -First 1 }
  [PSCustomObject]@{
    gatewayIp = $gw
    interfaceAlias = $chosen.InterfaceAlias
    gatewayMac = if ($nbr) { $nbr.LinkLayerAddress } else { $null }
  } | ConvertTo-Json -Compress
}
`;
  try {
    const { stdout } = await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psCmd], {
      timeout: 5000,
      windowsHide: true,
      encoding: 'utf8',
    });
    const trimmed = stdout.trim();
    if (trimmed.startsWith('{')) {
      const parsed = JSON.parse(trimmed) as Partial<GatewayInfo>;
      if (parsed.gatewayIp) {
        return {
          gatewayIp: parsed.gatewayIp,
          interfaceAlias: parsed.interfaceAlias ?? null,
          gatewayMac: parsed.gatewayMac ? normalizeMac(parsed.gatewayMac) : null,
        };
      }
    }
  } catch {
    // Fallback below
  }

  // Fallback: ipconfig + arp -a
  try {
    const { stdout: ipcfg } = await execFileAsync('ipconfig.exe', [], {
      timeout: 4000,
      windowsHide: true,
      encoding: 'utf8',
    });
    const gwMatch = ipcfg.match(/(?:Standardgateway|Default Gateway)[\s.]+:\s*([0-9]{1,3}(?:\.[0-9]{1,3}){3})/i);
    const gatewayIp = gwMatch ? gwMatch[1] : null;
    let gatewayMac: string | null = null;

    if (gatewayIp) {
      const { stdout: arpOut } = await execFileAsync('arp.exe', ['-a', gatewayIp], {
        timeout: 4000,
        windowsHide: true,
        encoding: 'utf8',
      });
      const macMatch = arpOut.match(/([0-9a-f]{2}[:-]){5}[0-9a-f]{2}/i);
      if (macMatch) gatewayMac = normalizeMac(macMatch[0]);
    }
    return { gatewayIp, interfaceAlias: null, gatewayMac };
  } catch {
    return { gatewayIp: null, interfaceAlias: null, gatewayMac: null };
  }
}

function normalizeMac(mac: string): string {
  return mac.replace(/-/g, ':').toUpperCase();
}

interface HttpFingerprint {
  status: number | null;
  title: string | null;
  serverHeader: string | null;
  detectedModel: string | null;
  manufacturer: string | null;
  adminPathHint: string | null;
  wifiSettingsPath: string | null;
  loginUrl: string;
}

async function fingerprintRouterHttp(gatewayIp: string): Promise<HttpFingerprint> {
  const defaultUrl = `http://${gatewayIp}/`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2500);

  try {
    const res = await fetch(defaultUrl, {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent': 'NetPulse-RouterDiscovery/1.0',
        Accept: 'text/html,application/xhtml+xml,*/*',
      },
    });
    const serverHeader = res.headers.get('server');
    const html = (await res.text()).slice(0, 24000);
    const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const title = titleMatch ? titleMatch[1].replace(/\s+/g, ' ').trim() : null;
    const combined = `${title ?? ''} ${serverHeader ?? ''} ${html}`.toLowerCase();

    let detectedModel: string | null = null;
    let manufacturer: string | null = null;
    let adminPathHint: string | null = null;
    let wifiSettingsPath: string | null = null;
    let loginUrl = res.url || defaultUrl;

    if (
      combined.includes('vodafone station') ||
      combined.includes('vodafone.de') ||
      combined.includes('arras') ||
      combined.includes('tg3442') ||
      combined.includes('cgi-bin/luci') === false && combined.includes('vodafone')
    ) {
      manufacturer = 'Vodafone / Arris';
      detectedModel = 'Vodafone Station (DOCSIS 3.1)';
      adminPathHint = 'Login mit Gerätepasswort -> oben rechts Experten-Modus aktivieren';
      wifiSettingsPath = 'WLAN -> Einstellungen -> 2.4 GHz / 5 GHz';
      loginUrl = `http://${gatewayIp}/`;
    } else if (combined.includes('fritz!box') || combined.includes('avm')) {
      manufacturer = 'AVM';
      detectedModel = title && title.toLowerCase().includes('fritz') ? title : 'AVM FRITZ!Box';
      adminPathHint = 'Anmeldung über fritz.box oder Gateway-IP';
      wifiSettingsPath = 'WLAN -> Funkkanal -> Funkkanal-Einstellungen anpassen';
      loginUrl = `http://${gatewayIp}/`;
    } else if (combined.includes('speedport') || combined.includes('telekom')) {
      manufacturer = 'Deutsche Telekom';
      detectedModel = title || 'Telekom Speedport';
      adminPathHint = 'Anmeldung über speedport.ip mit Gerätepasswort';
      wifiSettingsPath = 'Netzwerk -> WLAN -> Funkkanal';
      loginUrl = `http://${gatewayIp}/`;
    } else if (combined.includes('unifi') || combined.includes('ubiquiti')) {
      manufacturer = 'Ubiquiti';
      detectedModel = 'Ubiquiti UniFi Console';
      adminPathHint = 'UniFi Network Console öffnen';
      wifiSettingsPath = 'Settings -> WiFi / Radios';
      loginUrl = `https://${gatewayIp}/`;
    } else if (combined.includes('openwrt') || combined.includes('luci')) {
      manufacturer = 'OpenWrt';
      detectedModel = 'OpenWrt (LuCI)';
      adminPathHint = 'LuCI Webinterface öffnen';
      wifiSettingsPath = 'Network -> Wireless';
    } else if (combined.includes('tp-link') || combined.includes('tplink')) {
      manufacturer = 'TP-Link';
      detectedModel = title || 'TP-Link Router';
      adminPathHint = 'Erweiterte Ansicht öffnen';
      wifiSettingsPath = 'Advanced -> Wireless -> Wireless Settings';
    } else if (combined.includes('asus')) {
      manufacturer = 'ASUS';
      detectedModel = title || 'ASUS Wireless Router';
      adminPathHint = 'ASUSWRT Oberfläche öffnen';
      wifiSettingsPath = 'Wireless -> General';
    }

    return {
      status: res.status,
      title,
      serverHeader,
      detectedModel,
      manufacturer,
      adminPathHint,
      wifiSettingsPath,
      loginUrl,
    };
  } catch {
    return {
      status: null,
      title: null,
      serverHeader: null,
      detectedModel: null,
      manufacturer: null,
      adminPathHint: null,
      wifiSettingsPath: null,
      loginUrl: defaultUrl,
    };
  } finally {
    clearTimeout(timer);
  }
}

async function detectIspInfo(): Promise<RouterProfile['isp']> {
  // Primary: Cloudflare speed meta (fast, reliable, includes ASN + Org + IP + Colo)
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const res = await fetch('https://speed.cloudflare.com/meta', {
      signal: controller.signal,
      headers: { 'User-Agent': 'NetPulse/1.0' },
    });
    clearTimeout(timer);
    if (res.ok) {
      const data = (await res.json()) as {
        clientIp?: string;
        asn?: number | string;
        asOrganization?: string;
        city?: string;
        country?: string;
        colo?: string;
      };
      if (data.clientIp) {
        return {
          publicIp: data.clientIp,
          asn: data.asn ? `AS${data.asn}` : null,
          organization: data.asOrganization || null,
          city: data.city || null,
          country: data.country || null,
          colo: data.colo || null,
          source: 'Cloudflare Edge Meta',
        };
      }
    }
  } catch {
    // Try RDAP / ipwho.is fallback
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const res = await fetch('https://ipwho.is/', {
      signal: controller.signal,
      headers: { 'User-Agent': 'NetPulse/1.0' },
    });
    clearTimeout(timer);
    if (res.ok) {
      const data = (await res.json()) as {
        ip?: string;
        city?: string;
        country_code?: string;
        connection?: { asn?: number; isp?: string; org?: string };
      };
      if (data.ip) {
        return {
          publicIp: data.ip,
          asn: data.connection?.asn ? `AS${data.connection.asn}` : null,
          organization: data.connection?.isp || data.connection?.org || null,
          city: data.city || null,
          country: data.country_code || null,
          colo: null,
          source: 'ipwho.is',
        };
      }
    }
  } catch {
    // Offline or blocked
  }

  return {
    publicIp: null,
    asn: null,
    organization: null,
    city: null,
    country: null,
    colo: null,
    source: null,
  };
}

let cachedProfile: RouterProfile | null = null;
let cachedAtMs = 0;

export async function detectRouterProfile(
  forceRefresh = false,
  auditRouterHint?: { model?: string; firmware?: string; url?: string },
): Promise<RouterProfile> {
  const now = Date.now();
  if (!forceRefresh && cachedProfile && now - cachedAtMs < 60_000) {
    return cachedProfile;
  }

  const gw = await discoverWindowsGateway();
  const sources: string[] = [];
  if (gw.gatewayIp) sources.push('Windows Routing Table');
  if (gw.gatewayMac) sources.push('ARP Neighbor Cache');

  const [httpFp, isp] = await Promise.all([
    gw.gatewayIp ? fingerprintRouterHttp(gw.gatewayIp) : Promise.resolve(null),
    detectIspInfo(),
  ]);

  if (httpFp?.status !== null && httpFp) {
    sources.push(`HTTP Fingerprint (${httpFp.status})`);
  }

  const ouiPrefix = gw.gatewayMac ? gw.gatewayMac.replace(/:/g, '').slice(0, 6) : '';
  const ouiMatch = ouiPrefix ? OUI_TABLE[ouiPrefix] : undefined;
  if (ouiMatch) {
    sources.push(`OUI Lookup (${ouiPrefix.slice(0, 2)}:${ouiPrefix.slice(2, 4)}:${ouiPrefix.slice(4, 6)})`);
  }

  // Fallback heuristics by standard German gateway IPs
  let ipHintModel: string | null = null;
  let ipHintVendor: string | null = null;
  let ipHintPath = 'WLAN -> Einstellungen';
  let ipHintAdmin = 'Router-Weboberfläche über Standard-Gateway öffnen';

  if (gw.gatewayIp === '192.168.178.1') {
    ipHintModel = 'AVM FRITZ!Box (vermutet via 192.168.178.1)';
    ipHintVendor = 'AVM';
    ipHintPath = 'WLAN -> Funkkanal';
    ipHintAdmin = 'Anmeldung über http://fritz.box oder 192.168.178.1';
  } else if (gw.gatewayIp === '192.168.2.1') {
    ipHintModel = 'Telekom Speedport (vermutet via 192.168.2.1)';
    ipHintVendor = 'Deutsche Telekom';
    ipHintPath = 'Netzwerk -> WLAN';
    ipHintAdmin = 'Anmeldung über http://speedport.ip oder 192.168.2.1';
  }

  const detectedModel =
    httpFp?.detectedModel ||
    ouiMatch?.likelyModel ||
    auditRouterHint?.model ||
    ipHintModel ||
    (gw.gatewayIp ? `Router (${gw.gatewayIp})` : 'Kein Standard-Gateway erkannt');

  const manufacturer =
    httpFp?.manufacturer ||
    ouiMatch?.vendor ||
    ipHintVendor ||
    'Unbekannter Hersteller';

  const loginUrl = httpFp?.loginUrl || auditRouterHint?.url || (gw.gatewayIp ? `http://${gw.gatewayIp}/` : null);
  const adminPathHint = httpFp?.adminPathHint || ouiMatch?.adminPathHint || ipHintAdmin;
  const wifiSettingsPath = httpFp?.wifiSettingsPath || ouiMatch?.wifiSettingsPath || ipHintPath;

  if (isp.source) sources.push(isp.source);

  const profile: RouterProfile = {
    gatewayIp: gw.gatewayIp,
    interfaceAlias: gw.interfaceAlias,
    gatewayMac: gw.gatewayMac,
    ouiVendor: ouiMatch?.vendor ?? null,
    detectedModel,
    manufacturer,
    firmwareVersion: auditRouterHint?.firmware ?? null,
    loginUrl,
    adminPathHint,
    wifiSettingsPath,
    detectionSources: sources,
    httpStatus: httpFp?.status ?? null,
    httpTitle: httpFp?.title ?? null,
    isp,
    detectedAt: new Date().toISOString(),
  };

  cachedProfile = profile;
  cachedAtMs = now;
  return profile;
}

export async function openUrlInBrowser(url: string): Promise<void> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error('Ungültige Router-URL.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Nur http:// und https:// URLs sind erlaubt.');
  }
  await execFileAsync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', `Start-Process '${parsed.toString().replace(/'/g, "''")}'`],
    {
      timeout: 5000,
      windowsHide: true,
    },
  );
}
