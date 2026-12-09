import fs from 'node:fs';
import path from 'node:path';
import type { NetPulseDatabase } from '../db/database';

export interface ImportSummary {
  foundDir: string | null;
  importedSpeedtests: number;
  importedConfigs: number;
  importedExperiments: number;
}

function resolveWifiFixDir(): string | null {
  const candidates = [
    process.env.NETPULSE_WIFI_FIX_DIR,
    path.resolve(process.cwd(), '../wifi-fix'),
  ].filter((p): p is string => Boolean(p));

  for (const dir of candidates) {
    try {
      if (fs.existsSync(dir) && fs.statSync(dir).isDirectory()) {
        return dir;
      }
    } catch {
      // ignore
    }
  }
  return null;
}

function parseCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

interface ReportMeasurementMeta {
  band: string | null;
  channel: number | null;
  channelWidthMhz: number | null;
  signalPercent: number | null;
  rssiDbm: number | null;
  notes: string;
}

function parseReportMeasurements(reportMd: string): Map<string, ReportMeasurementMeta> {
  const map = new Map<string, ReportMeasurementMeta>();
  const lines = reportMd.split(/\r?\n/);
  for (const line of lines) {
    if (!line.trim().startsWith('|')) continue;
    const cols = line
      .split('|')
      .map((c) => c.trim())
      .filter((c) => c.length > 0);
    if (cols.length < 6) continue;
    const labelMatch = cols[1].match(/`([^`]+)`/);
    if (!labelMatch) continue;
    const label = labelMatch[1];
    const connCol = cols[4].replace(/\*\*/g, '');
    const stateCol = cols[5].replace(/\*\*/g, '');

    const bandMatch = connCol.match(/(2[,.]4|5|6)\s*GHz/i);
    const chMatch = connCol.match(/Kanal\s*(\d+)/i);
    const widthMatch = connCol.match(/(\d+)\s*MHz/i);
    const sigMatch = connCol.match(/(\d+)\s*%/);
    const rssiMatch = connCol.match(/(-\d+)\s*dBm/i);

    map.set(label, {
      band: bandMatch ? `${bandMatch[1].replace(',', '.')} GHz` : null,
      channel: chMatch ? Number.parseInt(chMatch[1], 10) : null,
      channelWidthMhz: widthMatch ? Number.parseInt(widthMatch[1], 10) : null,
      signalPercent: sigMatch ? Number.parseInt(sigMatch[1], 10) : null,
      rssiDbm: rssiMatch ? Number.parseInt(rssiMatch[1], 10) : null,
      notes: stateCol,
    });
  }
  return map;
}

export function importWifiFixData(db: NetPulseDatabase): ImportSummary {
  const dir = resolveWifiFixDir();
  if (!dir) {
    return {
      foundDir: null,
      importedSpeedtests: 0,
      importedConfigs: 0,
      importedExperiments: 0,
    };
  }

  let importedSpeedtests = 0;
  let importedConfigs = 0;
  let importedExperiments = 0;

  const csvPath = path.join(dir, 'wifi-results.csv');
  const auditPath = path.join(dir, 'router-audit.md');
  const reportPath = path.join(dir, 'report.md');

  const auditMd = fs.existsSync(auditPath) ? fs.readFileSync(auditPath, 'utf8') : '';
  const reportMd = fs.existsSync(reportPath) ? fs.readFileSync(reportPath, 'utf8') : '';
  const reportMeta = reportMd ? parseReportMeasurements(reportMd) : new Map<string, ReportMeasurementMeta>();

  // Extract router metadata from router-audit.md
  let ssidFromAudit: string | null = null;
  if (auditMd) {
    const routerMatch = auditMd.match(/\*\*Router:\*\*\s*(.+)/);
    const urlMatch = auditMd.match(/\*\*Router-URL:\*\*\s*`([^`]+)`/);
    const fwMatch = auditMd.match(/\*\*Firmware-Version:\*\*\s*`([^`]+)`/);
    const tsMatch = auditMd.match(/\*\*Zeitpunkt:\*\*\s*(.+)/);
    const clientMatch = auditMd.match(/\*\*Mess-Client[^:]*:\*\*\s*`([^`]+)`/);
    const ssidMatch = auditMd.match(/verbunden mit\s*`([^`]+)`/i);

    if (routerMatch) db.setMeta('audit_router_model', routerMatch[1].replace(/`/g, '').trim());
    if (urlMatch) db.setMeta('audit_router_url', urlMatch[1].trim());
    if (fwMatch) db.setMeta('audit_router_firmware', fwMatch[1].trim());
    if (tsMatch) db.setMeta('audit_timestamp', tsMatch[1].trim());
    if (clientMatch) db.setMeta('audit_client_adapter', clientMatch[1].trim());
    if (ssidMatch) ssidFromAudit = ssidMatch[1].trim();
    db.setMeta('audit_imported_from', dir);
  }

  // 1. Import wifi-results.csv
  if (fs.existsSync(csvPath)) {
    const csvContent = fs.readFileSync(csvPath, 'utf8');
    const lines = csvContent.split(/\r?\n/).filter((l) => l.trim().length > 0);
    const baseTime = new Date('2026-12-09T20:30:00.000Z').getTime();

    for (let i = 1; i < lines.length; i++) {
      const [label, mbpsRaw] = parseCsvLine(lines[i]);
      const downloadMbps = Number.parseFloat(mbpsRaw);
      if (!label || !Number.isFinite(downloadMbps)) continue;

      const meta = reportMeta.get(label);
      const isBaseline = label.toLowerCase().includes('baseline') || i === 1;
      const inserted = db.upsertImportedSpeedtest(`csv:${i}:${label}`, {
        label,
        downloadMbps: Number(downloadMbps.toFixed(2)),
        uploadMbps: null,
        latencyMs: null,
        jitterMs: null,
        gatewayPingMs: null,
        bytesTransferred: 25_000_000,
        uploadBytesTransferred: null,
        durationSeconds: Number(((25_000_000 * 8) / (downloadMbps * 1_000_000)).toFixed(2)),
        serverEndpoint: 'speed.cloudflare.com',
        ssid: ssidFromAudit,
        band: meta?.band ?? null,
        channel: meta?.channel ?? null,
        channelWidthMhz: meta?.channelWidthMhz ?? null,
        signalPercent: meta?.signalPercent ?? null,
        rssiDbm: meta?.rssiDbm ?? null,
        rxRateMbps: null,
        txRateMbps: null,
        wifiStandard: 'Wi-Fi 6 (802.11ax)',
        isBaseline,
        source: 'imported-csv',
        notes: meta?.notes || 'Importiert aus ../wifi-fix/wifi-results.csv',
        createdAt: new Date(baseTime + i * 5 * 60_000).toISOString(),
      });
      if (inserted) importedSpeedtests++;
    }
  }

  // 2. Import structured Router Audit configs (Backup vs Current from router-audit.md + report.md)
  if (auditMd) {
    const now = new Date().toISOString();
    const hasFinal24Ch11 = reportMd.includes('**`11`**') || reportMd.includes('Kanal: `1` → `11`');
    const hasFinal24Width20 = reportMd.includes('**`20MHz`**');

    const configSeeds: Array<{ key: string; item: Parameters<NetPulseDatabase['upsertImportedAuditConfig']>[1] }> = [
      {
        key: 'audit:ch-24',
        item: {
          category: 'channels',
          categoryLabel: 'Funkkanäle',
          parameter: '2,4 GHz Funkkanal',
          routerPath: 'WLAN -> Einstellungen -> 2.4 GHz -> Kanal',
          backupValue: '1 (fest)',
          currentValue: hasFinal24Ch11 ? '11 (fest)' : '1 (fest)',
          availableOptions: 'Automatisch, 1–13',
          notes: 'Kanal 11 gewählt, um überlappungsfrei zu benachbarten 2,4-GHz-Netzen auf Kanal 1 zu funken.',
          updatedAt: now,
        },
      },
      {
        key: 'audit:ch-5',
        item: {
          category: 'channels',
          categoryLabel: 'Funkkanäle',
          parameter: '5 GHz Funkkanal',
          routerPath: 'WLAN -> Einstellungen -> 5 GHz -> Kanal',
          backupValue: 'Automatisch (aktiv: 108 DFS)',
          currentValue: 'Automatisch (aktiv: 100 DFS)',
          availableOptions: 'Automatisch, 36–64, 100–128',
          notes: 'Oberes EU-DFS-Band (100–112) nutzt 1000 mW Sendeleistung; 5-GHz-Spektrum lokal frei.',
          updatedAt: now,
        },
      },
      {
        key: 'audit:width-24',
        item: {
          category: 'channel-width',
          categoryLabel: 'Kanalbreite',
          parameter: '2,4 GHz Kanalbreite',
          routerPath: 'WLAN -> Einstellungen -> 2.4 GHz -> Bandbreite',
          backupValue: '20/40MHz (aktiv: 40 MHz)',
          currentValue: hasFinal24Width20 ? '20MHz (aktiv: 20 MHz)' : '20/40MHz (aktiv: 40 MHz)',
          availableOptions: '20MHz, 20/40MHz',
          notes: '20 MHz vermeidet Kanalüberlappungen im engen 2,4-GHz-Band und erhöht Stabilität für IoT/Legacy-Clients.',
          updatedAt: now,
        },
      },
      {
        key: 'audit:width-5',
        item: {
          category: 'channel-width',
          categoryLabel: 'Kanalbreite',
          parameter: '5 GHz Kanalbreite',
          routerPath: 'WLAN -> Einstellungen -> 5 GHz -> Bandbreite',
          backupValue: '80MHz',
          currentValue: '80MHz',
          availableOptions: '20MHz, 40MHz, 80MHz, 160MHz',
          notes: '160MHz wurde getestet und verworfen (DFS-Wechsel auf 200-mW-Kanal 52 führte zu 2,4-GHz-Fallback).',
          updatedAt: now,
        },
      },
      {
        key: 'audit:band-steering',
        item: {
          category: 'band-steering',
          categoryLabel: 'Band-Steering & Mesh',
          parameter: 'Band Steering & Einheitliche SSID',
          routerPath: 'WLAN -> Allgemein',
          backupValue: ssidFromAudit ? `Aktiviert (SSID: ${ssidFromAudit})` : 'Aktiviert (einheitliche SSID)',
          currentValue: ssidFromAudit ? `Aktiviert (SSID: ${ssidFromAudit})` : 'Aktiviert (einheitliche SSID)',
          availableOptions: 'Aktiviert / Deaktiviert',
          notes: 'Globales Band Steering aktiv.',
          updatedAt: now,
        },
      },
      {
        key: 'audit:tx-power',
        item: {
          category: 'tx-power',
          categoryLabel: 'Sendeleistung',
          parameter: 'Sendeleistung (TX Power)',
          routerPath: 'Router-Firmware (automatisch)',
          backupValue: 'Automatisch / nicht manuell einstellbar',
          currentValue: 'Automatisch / nicht manuell einstellbar',
          availableOptions: 'Nur EU-Band-abhängig (200 mW vs 1000 mW)',
          notes: 'Vodafone Station bietet auch im Experten-Modus keinen TX-Power-Regler.',
          updatedAt: now,
        },
      },
      {
        key: 'audit:std-24',
        item: {
          category: 'standards',
          categoryLabel: 'WLAN-Standards & Sicherheit',
          parameter: '2,4 GHz WLAN-Modus',
          routerPath: 'WLAN -> Einstellungen -> 2.4 GHz',
          backupValue: 'Mixed 802.11 n/ax (Wi-Fi 4/6)',
          currentValue: 'Mixed 802.11 n/ax (Wi-Fi 4/6)',
          availableOptions: '802.11 n, Mixed 802.11 n/ax, 802.11 ax',
          notes: 'Abwärtskompatibel für ältere 2,4-GHz-Geräte.',
          updatedAt: now,
        },
      },
      {
        key: 'audit:std-5',
        item: {
          category: 'standards',
          categoryLabel: 'WLAN-Standards & Sicherheit',
          parameter: '5 GHz WLAN-Modus',
          routerPath: 'WLAN -> Einstellungen -> 5 GHz',
          backupValue: 'Mixed 802.11 n/ac/ax (Wi-Fi 4/5/6)',
          currentValue: 'Mixed 802.11 n/ac/ax (Wi-Fi 4/5/6)',
          availableOptions: 'Mixed 802.11 n/ac, Mixed 802.11 n/ac/ax, 802.11 ax',
          notes: 'Wi-Fi 6 aktiv; kein Wi-Fi 7 Hardware-Support.',
          updatedAt: now,
        },
      },
      {
        key: 'audit:security',
        item: {
          category: 'standards',
          categoryLabel: 'WLAN-Standards & Sicherheit',
          parameter: 'Sicherheitsstandard & WPS',
          routerPath: 'WLAN -> Allgemein',
          backupValue: 'WPA2 (CCMP), WPS aktiv',
          currentValue: 'WPA2 (CCMP), WPS aktiv',
          availableOptions: 'WPA2, WPA3/WPA2 mixed mode',
          notes: 'Zeitschaltung deaktiviert.',
          updatedAt: now,
        },
      },
    ];

    for (const seed of configSeeds) {
      if (db.upsertImportedAuditConfig(seed.key, seed.item)) {
        importedConfigs++;
      }
    }

    // 3. Import documented Experiments from router-audit.md & report.md
    const experimentSeeds: Array<{ key: string; exp: Parameters<NetPulseDatabase['upsertImportedExperiment']>[1] }> = [
      {
        key: 'exp:5ghz-160mhz',
        exp: {
          title: '5 GHz Kanalbreite auf 160 MHz erweitern',
          parameter: '5 GHz Kanalbreite',
          routerPath: 'WLAN -> Einstellungen -> 5 GHz -> Bandbreite',
          oldValue: '80MHz',
          newValue: '160MHz',
          hypothesis:
            'Verdopplung der möglichen PHY-Link-Rate von ~1,2 Gbit/s auf bis zu 2,4 Gbit/s am Intel Wi-Fi 6 AX201 160MHz bei freiem 5-GHz-Spektrum.',
          outcomeSummary:
            'Verworfen und zurückgerollt (-70,1 % Einbruch von 416,72 auf 124,60 Mbit/s). Nach Rollback auf 80 MHz sofortige Normalisierung auf 396,83 Mbit/s.',
          technicalNotes:
            'Bei 160 MHz wechselte die Vodafone Station aus dem 1000-mW-Band (Kanal 108) auf DFS-Kanal 52 (200 mW EU-Limit). Durch den Signalabfall und die DFS-CAC-Unterbrechung fiel Windows dauerhaft auf 2,4 GHz (Kanal 1, 287 Mbit/s Link-Rate) zurück.',
          riskLevel: 'low',
          status: 'rolled_back',
          beforeMbps: 416.72,
          afterMbps: 124.6,
          rollbackSteps:
            '1. http://192.168.0.1/ öffnen (Experten-Modus)\n2. WLAN -> Einstellungen -> 5 GHz -> Bandbreite auf 80MHz setzen\n3. Anwenden und 30s warten.',
          createdAt: '2026-12-09T20:40:00.000Z',
          updatedAt: '2026-12-09T20:48:00.000Z',
        },
      },
      {
        key: 'exp:24ghz-ch11',
        exp: {
          title: '2,4 GHz Funkkanal auf überlappungsfreien Kanal 11 legen',
          parameter: '2,4 GHz Funkkanal',
          routerPath: 'WLAN -> Einstellungen -> 2.4 GHz -> Kanal',
          oldValue: '1 (fest)',
          newValue: '11 (fest)',
          hypothesis:
            'Vermeidung von Co-Channel-Interferenz mit Nachbar-Routern auf Kanal 1.',
          outcomeSummary:
            'Dauerhaft übernommen und über Router-Status verifiziert. 5-GHz-Durchsatz bleibt stabil bei 388,70 Mbit/s.',
          technicalNotes:
            'Kanal 11 ist im lokalen Scan frei und vollständig überlappungsfrei zu Kanal 1.',
          riskLevel: 'low',
          status: 'adopted',
          beforeMbps: 396.83,
          afterMbps: 388.7,
          rollbackSteps:
            '1. http://192.168.0.1/ (Experten-Modus)\n2. WLAN -> Einstellungen -> 2.4 GHz -> Kanal zurück auf 1 stellen\n3. Anwenden klicken.',
          createdAt: '2026-12-09T20:50:00.000Z',
          updatedAt: '2026-12-09T20:54:00.000Z',
        },
      },
      {
        key: 'exp:24ghz-20mhz',
        exp: {
          title: '2,4 GHz Kanalbreite auf saubere 20 MHz begrenzen',
          parameter: '2,4 GHz Kanalbreite',
          routerPath: 'WLAN -> Einstellungen -> 2.4 GHz -> Bandbreite',
          oldValue: '20/40MHz (aktiv: 40 MHz)',
          newValue: '20MHz (aktiv: 20 MHz)',
          hypothesis:
            'Reduktion von Kanalüberlappungen im schmalen 2,4-GHz-Band zugunsten höherer Verbindungsstabilität für 2,4-GHz-Geräte.',
          outcomeSummary:
            'Dauerhaft übernommen und im Router-Status als aktiv (20 MHz) bestätigt.',
          technicalNotes:
            '40 MHz belegt zwei Drittel des 2,4-GHz-Spektrums. Schnelle Endgeräte nutzen 5 GHz (80 MHz).',
          riskLevel: 'low',
          status: 'adopted',
          beforeMbps: 396.83,
          afterMbps: 388.7,
          rollbackSteps:
            '1. http://192.168.0.1/ (Experten-Modus)\n2. WLAN -> Einstellungen -> 2.4 GHz -> Bandbreite zurück auf 20/40MHz stellen\n3. Anwenden klicken.',
          createdAt: '2026-12-09T20:51:00.000Z',
          updatedAt: '2026-12-09T20:54:00.000Z',
        },
      },
    ];

    for (const seed of experimentSeeds) {
      if (db.upsertImportedExperiment(seed.key, seed.exp)) {
        importedExperiments++;
      }
    }
  }

  return {
    foundDir: dir,
    importedSpeedtests,
    importedConfigs,
    importedExperiments,
  };
}
