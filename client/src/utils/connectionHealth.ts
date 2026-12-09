import type { WifiInterfaceTelemetry } from '../../../shared/types';

export type HealthTone = 'emerald' | 'amber' | 'coral';

export interface EverydayRating {
  label: string;
  status: string;
  tone: HealthTone;
}

export interface ConnectionHealthSummary {
  statusLabel: 'Sehr gut' | 'Stabil' | 'Ausbaufähig' | 'Nicht verbunden';
  tone: HealthTone;
  headline: string;
  everydayContext: string;
  ratings: EverydayRating[];
}

export function evaluateConnectionHealth(
  telemetry: WifiInterfaceTelemetry | null,
  latestSpeedMbps: number | null,
): ConnectionHealthSummary {
  if (!telemetry || !telemetry.connected) {
    return {
      statusLabel: 'Nicht verbunden',
      tone: 'coral',
      headline: 'Aktuell besteht keine aktive WLAN-Verbindung.',
      everydayContext: 'Aktiviere WLAN in den Windows-Einstellungen oder prüfe, ob dein Router eingeschaltet ist.',
      ratings: [
        { label: '4K-Streaming', status: 'Offline', tone: 'coral' },
        { label: 'Video-Calls & Homeoffice', status: 'Offline', tone: 'coral' },
        { label: 'Downloads & Updates', status: 'Offline', tone: 'coral' },
      ],
    };
  }

  const rssi = telemetry.rssiDbm;
  const sig = telemetry.signalPercent;
  const rx = telemetry.rxRateMbps;
  const ping = telemetry.gatewayPingMs;

  const strongSignal = (rssi !== null && rssi >= -63) || (rssi === null && sig !== null && sig >= 75);
  const mediumSignal = (rssi !== null && rssi >= -73) || (rssi === null && sig !== null && sig >= 50);
  const fastLink = rx === null || rx >= 300;
  const okLink = rx === null || rx >= 100;
  const lowPing = ping === null || ping <= 15;

  const effectiveSpeed = latestSpeedMbps ?? (rx !== null ? rx * 0.55 : null);

  if (strongSignal && fastLink && lowPing) {
    return {
      statusLabel: 'Sehr gut',
      tone: 'emerald',
      headline: 'Dein WLAN läuft schnell und stabil.',
      everydayContext: 'Ideal für 4K-Streaming, störungsfreie Video-Calls und große Downloads.',
      ratings: [
        { label: '4K-Streaming', status: 'Optimal', tone: 'emerald' },
        { label: 'Video-Calls & Homeoffice', status: 'Sehr stabil', tone: 'emerald' },
        {
          label: 'Downloads & Updates',
          status: effectiveSpeed !== null && effectiveSpeed >= 200 ? 'Sehr schnell' : 'Schnell',
          tone: 'emerald',
        },
      ],
    };
  }

  if (mediumSignal && okLink) {
    return {
      statusLabel: 'Stabil',
      tone: 'amber',
      headline: 'Deine WLAN-Verbindung ist zuverlässig.',
      everydayContext: 'Gut geeignet für Alltag, Homeoffice, Video-Calls und HD-/4K-Streaming.',
      ratings: [
        {
          label: '4K-Streaming',
          status: effectiveSpeed !== null && effectiveSpeed >= 50 ? 'Gut möglich' : 'HD empfohlen',
          tone: effectiveSpeed !== null && effectiveSpeed >= 50 ? 'emerald' : 'amber',
        },
        {
          label: 'Video-Calls & Homeoffice',
          status: lowPing ? 'Stabil' : 'Leichte Verzögerung',
          tone: lowPing ? 'emerald' : 'amber',
        },
        {
          label: 'Downloads & Updates',
          status: effectiveSpeed !== null && effectiveSpeed >= 100 ? 'Zügig' : 'Normal',
          tone: 'amber',
        },
      ],
    };
  }

  return {
    statusLabel: 'Ausbaufähig',
    tone: 'coral',
    headline: 'Das WLAN-Signal ist schwach oder gebremst.',
    everydayContext: 'Bei Video-Calls oder hochauflösenden Streams kann es zu Stockern kommen. Nutze die 3 Schritte rechts zur schnellen Verbesserung.',
    ratings: [
      { label: '4K-Streaming', status: 'Eingeschränkt', tone: 'coral' },
      { label: 'Video-Calls & Homeoffice', status: 'Anfällig', tone: 'amber' },
      { label: 'Downloads & Updates', status: 'Langsam', tone: 'coral' },
    ],
  };
}

export interface SpeedComparisonVerdict {
  badge: string;
  tone: HealthTone;
  explanation: string;
}

export function evaluateSpeedComparison(
  currentMbps: number,
  baselineMbps: number | null,
  isBaseline: boolean,
): SpeedComparisonVerdict {
  if (isBaseline || baselineMbps === null || baselineMbps <= 0) {
    return {
      badge: 'Referenzwert',
      tone: 'emerald',
      explanation:
        currentMbps >= 200
          ? 'Sehr hohe Geschwindigkeit — dieser Wert dient als Vergleichsmaßstab für spätere Tests.'
          : currentMbps >= 50
            ? 'Solide Alltagsgeschwindigkeit — dient als Referenz für spätere Messungen.'
            : 'Ausgangswert gespeichert — nutze die Optimierungstipps für eine mögliche Steigerung.',
    };
  }

  const deltaPct = ((currentMbps - baselineMbps) / baselineMbps) * 100;

  if (deltaPct >= 8) {
    return {
      badge: `${Math.round(deltaPct)} % schneller`,
      tone: 'emerald',
      explanation: 'Spürbare Verbesserung gegenüber deiner bisherigen Referenzmessung.',
    };
  }
  if (deltaPct >= -12) {
    return {
      badge: 'Auf Ausgangsniveau',
      tone: 'emerald',
      explanation: 'Die Geschwindigkeit liegt im normalen Bereich deiner Referenzmessung.',
    };
  }
  if (deltaPct >= -30) {
    return {
      badge: `${Math.abs(Math.round(deltaPct))} % langsamer`,
      tone: 'amber',
      explanation: 'Etwas langsamer als gewohnt — meist durch vorübergehende Auslastung oder größeren Abstand.',
    };
  }
  return {
    badge: 'Deutlich langsamer',
    tone: 'coral',
    explanation: `Deutlicher Einbruch (${Math.abs(Math.round(deltaPct))} % unter Referenz). Prüfe den Router-Neustart oder den Abstand zum Router.`,
  };
}

export function getFriendlyRouterName(detectedModel: string | undefined): string {
  if (!detectedModel) return 'Dein WLAN-Router';
  // Remove technical parentheses like "(DOCSIS 3.1)" or "(vermutet via ...)"
  return detectedModel.replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim() || 'Dein WLAN-Router';
}
