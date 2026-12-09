import http from 'node:http';
import https from 'node:https';
import { performance } from 'node:perf_hooks';
import type { SpeedtestProgressEvent, SpeedtestRecord } from '../../../shared/types';
import type { NetPulseDatabase } from '../db/database';
import { getLiveWifiTelemetry, pingHostAverage } from './wifiScanner';

export interface RunSpeedtestOptions {
  label: string;
  durationSeconds?: number;
  notes?: string;
  gatewayIp?: string | null;
  signal?: AbortSignal;
  onProgress?: (event: SpeedtestProgressEvent) => void;
}

interface SpeedtestMirror {
  id: string;
  name: string;
  protocol: 'https' | 'http';
  host: string;
  port: number;
  pingPath: string;
  pingRange?: string;
  downloadPath: string;
  uploadPath?: string;
  extraHeaders?: Record<string, string>;
}

interface HealthyMirror {
  mirror: SpeedtestMirror;
  rttMs: number;
  colo: string | null;
}

const DEFAULT_PHASE_DURATION_SEC = 8;
const MIN_PHASE_DURATION_SEC = 5;
const MAX_PHASE_DURATION_SEC = 12;

const BASE_DOWNLOAD_STREAMS = 4;
const MAX_DOWNLOAD_STREAMS = 6;
const BASE_UPLOAD_STREAMS = 4;
const MAX_UPLOAD_STREAMS = 6;

const TICK_INTERVAL_MS = 160;

// Clean browser-like headers prevent WAF/bot-protection 403s on public speedtest edges
const BROWSER_HEADERS: Record<string, string> = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36',
  Accept: '*/*',
  'Accept-Language': 'de-DE,de;q=0.9,en;q=0.8',
  'Accept-Encoding': 'identity',
  'Cache-Control': 'no-cache',
  Connection: 'keep-alive',
};

// European / German multi-mirror pool ordered by typical backbone proximity;
// dynamically ranked by live RTT & health check before every test.
const SPEEDTEST_MIRRORS: SpeedtestMirror[] = [
  {
    id: 'clouvider-fra',
    name: 'Clouvider Frankfurt (DE)',
    protocol: 'https',
    host: 'fra.speedtest.clouvider.net',
    port: 443,
    pingPath: '/backend/empty.php',
    downloadPath: '/backend/garbage.php?ckSize=32',
    uploadPath: '/backend/empty.php',
  },
  {
    id: 'cloudflare-edge',
    name: 'Cloudflare Edge',
    protocol: 'https',
    host: 'speed.cloudflare.com',
    port: 443,
    pingPath: '/__down?bytes=0',
    downloadPath: '/__down?bytes=50000000',
    uploadPath: '/__up',
    extraHeaders: {
      Origin: 'https://speed.cloudflare.com',
      Referer: 'https://speed.cloudflare.com/',
    },
  },
  {
    id: 'ovh-eu',
    name: 'OVH Europe',
    protocol: 'https',
    host: 'proof.ovh.net',
    port: 443,
    pingPath: '/files/10Mb.dat',
    pingRange: 'bytes=0-4095',
    downloadPath: '/files/100Mb.dat',
  },
  {
    id: 'clouvider-ams',
    name: 'Clouvider Amsterdam (NL)',
    protocol: 'https',
    host: 'ams.speedtest.clouvider.net',
    port: 443,
    pingPath: '/backend/empty.php',
    downloadPath: '/backend/garbage.php?ckSize=32',
    uploadPath: '/backend/empty.php',
  },
  {
    id: 'hetzner-fsn1',
    name: 'Hetzner Falkenstein (DE)',
    protocol: 'https',
    host: 'fsn1-speed.hetzner.com',
    port: 443,
    pingPath: '/100MB.bin',
    pingRange: 'bytes=0-4095',
    downloadPath: '/100MB.bin',
  },
  {
    id: 'tele2-eu',
    name: 'Tele2 Europe',
    protocol: 'http',
    host: 'speedtest.tele2.net',
    port: 80,
    pingPath: '/100MB.zip',
    pingRange: 'bytes=0-4095',
    downloadPath: '/100MB.zip',
    uploadPath: '/upload.php',
  },
];

// Pre-allocated incompressible upload buffer (4 MB) reused across upload POSTs
const UPLOAD_BUFFER_SIZE = 4 * 1024 * 1024;
const UPLOAD_PAYLOAD_POOL = (() => {
  const buf = Buffer.allocUnsafe(UPLOAD_BUFFER_SIZE);
  for (let i = 0; i < buf.length; i++) {
    buf[i] = ((i * 73 + 19) ^ (i >> 3)) & 0xff;
  }
  return buf;
})();

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new Error('Speedtest abgebrochen.');
  }
}

function combineSignals(parent: AbortSignal | undefined, child: AbortController): () => void {
  if (!parent) return () => {};
  if (parent.aborted) {
    child.abort();
    return () => {};
  }
  const onAbort = () => child.abort();
  parent.addEventListener('abort', onAbort, { once: true });
  return () => parent.removeEventListener('abort', onAbort);
}

function extractColoFromRay(cfRayHeader: string | string[] | undefined): string | null {
  const raw = Array.isArray(cfRayHeader) ? cfRayHeader[0] : cfRayHeader;
  if (!raw) return null;
  const parts = raw.trim().split('-');
  const colo = parts[parts.length - 1];
  return colo && /^[A-Z]{3}$/.test(colo) ? colo : null;
}

function appendCacheBuster(urlPath: string, token: string): string {
  return urlPath.includes('?') ? `${urlPath}&r=${token}` : `${urlPath}?r=${token}`;
}

function formatMirrorDisplayName(mirror: SpeedtestMirror, colo: string | null): string {
  return colo ? `${mirror.name} (${colo})` : mirror.name;
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

// Ookla-aligned steady-state scoring: drop bottom 20% (ramp-up / brief Wi-Fi retry dips)
// and top 5% (instantaneous socket-buffer bursts) across steady-state buckets.
function steadyStateMean(values: number[]): number {
  if (values.length === 0) return 0;
  if (values.length < 5) {
    return values.reduce((a, b) => a + b, 0) / values.length;
  }
  const sorted = [...values].sort((a, b) => a - b);
  const dropLow = Math.floor(sorted.length * 0.2);
  const dropHigh = Math.floor(sorted.length * 0.05);
  const endIdx = Math.max(dropLow + 1, sorted.length - dropHigh);
  const slice = sorted.slice(dropLow, endIdx);
  if (slice.length === 0) return sorted[Math.floor(sorted.length / 2)];
  return slice.reduce((a, b) => a + b, 0) / slice.length;
}

function computeStats(samples: number[]): { min: number | null; max: number | null; avg: number | null } {
  const valid = samples.filter((v) => Number.isFinite(v) && v > 0);
  if (valid.length === 0) return { min: null, max: null, avg: null };
  let min = valid[0];
  let max = valid[0];
  let sum = 0;
  for (const v of valid) {
    if (v < min) min = v;
    if (v > max) max = v;
    sum += v;
  }
  return {
    min: Number(min.toFixed(1)),
    max: Number(max.toFixed(1)),
    avg: Number((sum / valid.length).toFixed(1)),
  };
}

interface AgentPair {
  https: https.Agent;
  http: http.Agent;
}

function openRequest(
  mirror: SpeedtestMirror,
  agents: AgentPair,
  path: string,
  method: 'GET' | 'POST',
  extraHeaders: Record<string, string | number>,
  onResponse: (res: http.IncomingMessage) => void,
): http.ClientRequest {
  const headers: Record<string, string | number> = {
    ...BROWSER_HEADERS,
    ...(mirror.extraHeaders ?? {}),
    ...extraHeaders,
  };
  if (mirror.protocol === 'https') {
    return https.request(
      {
        hostname: mirror.host,
        port: mirror.port,
        path,
        method,
        agent: agents.https,
        headers,
      },
      onResponse,
    );
  }
  return http.request(
    {
      hostname: mirror.host,
      port: mirror.port,
      path,
      method,
      agent: agents.http,
      headers,
    },
    onResponse,
  );
}

// Verify a download mirror actually serves HTTP 200/206 with real payload bytes (> 32 KB)
function probeDownloadMirror(
  mirror: SpeedtestMirror,
  agents: AgentPair,
  timeoutMs = 2600,
  signal?: AbortSignal,
): Promise<HealthyMirror | null> {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve(null);
      return;
    }

    const start = performance.now();
    let settled = false;
    let bytes = 0;

    const finish = (result: HealthyMirror | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      resolve(result);
    };

    const req = openRequest(
      mirror,
      agents,
      appendCacheBuster(mirror.downloadPath, `probe-${Date.now()}`),
      'GET',
      mirror.id === 'ovh-eu' || mirror.id === 'hetzner-fsn1' || mirror.id === 'tele2-eu'
        ? { Range: 'bytes=0-65535' }
        : {},
      (res) => {
        const status = res.statusCode ?? 0;
        const colo = extractColoFromRay(res.headers['cf-ray']);
        const ttfbMs = performance.now() - start;

        if (status !== 200 && status !== 206) {
          res.resume();
          finish(null);
          return;
        }

        res.on('data', (chunk: Buffer) => {
          bytes += chunk.length;
          if (bytes >= 32_768 && !settled) {
            finish({ mirror, rttMs: ttfbMs, colo });
            req.destroy();
          }
        });
        res.once('end', () => {
          if (bytes >= 4096) {
            finish({ mirror, rttMs: ttfbMs, colo });
          } else {
            finish(null);
          }
        });
        res.once('error', () => finish(null));
      },
    );

    const onAbort = () => {
      req.destroy();
      finish(null);
    };

    const timer = setTimeout(() => {
      req.destroy();
      finish(null);
    }, timeoutMs);

    signal?.addEventListener('abort', onAbort, { once: true });
    req.once('error', () => finish(null));
    req.end();
  });
}

// Verify an upload mirror accepts POST payloads and returns HTTP 2xx
function probeUploadMirror(
  mirror: SpeedtestMirror,
  agents: AgentPair,
  timeoutMs = 2600,
  signal?: AbortSignal,
): Promise<HealthyMirror | null> {
  if (!mirror.uploadPath) return Promise.resolve(null);

  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve(null);
      return;
    }

    const payload = UPLOAD_PAYLOAD_POOL.subarray(0, 16_384);
    const start = performance.now();
    let settled = false;

    const finish = (result: HealthyMirror | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      resolve(result);
    };

    const req = openRequest(
      mirror,
      agents,
      appendCacheBuster(mirror.uploadPath!, `upprobe-${Date.now()}`),
      'POST',
      {
        'Content-Type': 'application/octet-stream',
        'Content-Length': payload.length,
      },
      (res) => {
        const status = res.statusCode ?? 0;
        const colo = extractColoFromRay(res.headers['cf-ray']);
        res.resume();
        res.once('end', () => {
          if (status >= 200 && status < 300) {
            finish({ mirror, rttMs: performance.now() - start, colo });
          } else {
            finish(null);
          }
        });
        res.once('error', () => finish(null));
      },
    );

    const onAbort = () => {
      req.destroy();
      finish(null);
    };

    const timer = setTimeout(() => {
      req.destroy();
      finish(null);
    }, timeoutMs);

    signal?.addEventListener('abort', onAbort, { once: true });
    req.once('error', () => finish(null));
    req.end(payload);
  });
}

async function selectWorkingMirrors(
  agents: AgentPair,
  signal?: AbortSignal,
): Promise<{ downloadMirrors: HealthyMirror[]; uploadMirrors: HealthyMirror[] }> {
  const [dlResults, ulResults] = await Promise.all([
    Promise.all(SPEEDTEST_MIRRORS.map((m) => probeDownloadMirror(m, agents, 2600, signal))),
    Promise.all(
      SPEEDTEST_MIRRORS.filter((m) => Boolean(m.uploadPath)).map((m) =>
        probeUploadMirror(m, agents, 2600, signal),
      ),
    ),
  ]);

  throwIfAborted(signal);

  const downloadMirrors = dlResults
    .filter((r): r is HealthyMirror => r !== null)
    .sort((a, b) => a.rttMs - b.rttMs);

  const uploadMirrors = ulResults
    .filter((r): r is HealthyMirror => r !== null)
    .sort((a, b) => a.rttMs - b.rttMs);

  return { downloadMirrors, uploadMirrors };
}

function singlePingProbe(
  mirror: SpeedtestMirror,
  agents: AgentPair,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<{ rttMs: number; colo: string | null }> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error('Speedtest abgebrochen.'));
      return;
    }

    const start = performance.now();
    let settled = false;

    const finish = (err: Error | null, result?: { rttMs: number; colo: string | null }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      if (err) reject(err);
      else resolve(result!);
    };

    const req = openRequest(
      mirror,
      agents,
      appendCacheBuster(mirror.pingPath, `p-${Date.now()}-${Math.floor(Math.random() * 10000)}`),
      'GET',
      mirror.pingRange ? { Range: mirror.pingRange } : {},
      (res) => {
        const colo = extractColoFromRay(res.headers['cf-ray']);
        res.resume();
        res.once('end', () => {
          finish(null, { rttMs: performance.now() - start, colo });
        });
        res.once('error', (err) => finish(err));
      },
    );

    const onAbort = () => {
      req.destroy();
      finish(new Error('Speedtest abgebrochen.'));
    };

    const timer = setTimeout(() => {
      req.destroy();
      finish(new Error('Probe-Timeout'));
    }, timeoutMs);

    signal?.addEventListener('abort', onAbort, { once: true });
    req.once('error', (err) => finish(err));
    req.end();
  });
}

async function measureWanLatencyAndJitter(
  mirror: SpeedtestMirror,
  pingAgents: AgentPair,
  probes = 7,
  signal?: AbortSignal,
): Promise<{ latencyMs: number | null; jitterMs: number | null; serverColo: string | null }> {
  const samples: number[] = [];
  let serverColo: string | null = null;

  for (let i = 0; i < probes; i++) {
    throwIfAborted(signal);
    try {
      const { rttMs, colo } = await singlePingProbe(mirror, pingAgents, 3500, signal);
      if (colo && !serverColo) serverColo = colo;
      // Discard first probe (TCP + TLS handshake warmup)
      if (i > 0 || probes === 1) {
        samples.push(rttMs);
      }
    } catch {
      if (signal?.aborted) throw new Error('Speedtest abgebrochen.');
    }
  }

  if (samples.length === 0) return { latencyMs: null, jitterMs: null, serverColo };

  const med = median(samples) ?? samples[0];
  let jitter = 0;
  if (samples.length > 1) {
    let diffs = 0;
    for (let i = 1; i < samples.length; i++) {
      diffs += Math.abs(samples[i] - samples[i - 1]);
    }
    jitter = diffs / (samples.length - 1);
  }
  return {
    latencyMs: Number(med.toFixed(1)),
    jitterMs: Number(jitter.toFixed(1)),
    serverColo,
  };
}

function startLoadedPingLoop(
  mirror: SpeedtestMirror,
  pingAgents: AgentPair,
  phaseSignal: AbortSignal,
  onSample: (medianMs: number) => void,
): void {
  const samples: number[] = [];
  void (async () => {
    await new Promise((r) => setTimeout(r, 600));
    while (!phaseSignal.aborted) {
      try {
        const { rttMs } = await singlePingProbe(mirror, pingAgents, 2800, phaseSignal);
        if (!phaseSignal.aborted) {
          samples.push(rttMs);
          const med = median(samples);
          if (med !== null) {
            onSample(Number(med.toFixed(1)));
          }
        }
      } catch {
        if (phaseSignal.aborted) break;
      }
      await new Promise((r) => setTimeout(r, 450));
    }
  })();
}

interface PhaseTransferResult {
  mbps: number;
  minMbps: number | null;
  maxMbps: number | null;
  avgMbps: number | null;
  bytesTransferred: number;
  durationSeconds: number;
  loadedPingMs: number | null;
  peakStreams: number;
  usedMirror: SpeedtestMirror;
  usedColo: string | null;
}

async function measureDownloadOnMirror(
  mirror: SpeedtestMirror,
  initialColo: string | null,
  transferAgents: AgentPair,
  pingAgents: AgentPair,
  durationSeconds: number,
  onTick: (info: {
    currentMbps: number;
    minMbps: number | null;
    maxMbps: number | null;
    avgMbps: number | null;
    bytesRead: number;
    elapsedSeconds: number;
    phaseProgressPercent: number;
    activeStreams: number;
    loadedPingMs: number | null;
  }) => void,
  parentSignal?: AbortSignal,
  earlyFailMs = 2000,
): Promise<PhaseTransferResult> {
  const durationMs = durationSeconds * 1000;
  const phaseController = new AbortController();
  const unlink = combineSignals(parentSignal, phaseController);

  let totalBytes = 0;
  let smoothedMbps = 0;
  let reqSeq = 0;
  let loadedPingMs: number | null = null;
  let detectedColo = initialColo;
  let consecutiveErrors = 0;
  let earlyFailed = false;
  const activeRequests = new Set<http.ClientRequest>();
  const workerPromises: Array<Promise<void>> = [];
  const steadyTickSamples: number[] = [];

  const startMs = performance.now();
  const snapshots: Array<{ tMs: number; bytes: number }> = [{ tMs: startMs, bytes: 0 }];

  const abortAllRequests = () => {
    for (const req of activeRequests) {
      req.destroy();
    }
    activeRequests.clear();
  };

  phaseController.signal.addEventListener('abort', abortAllRequests, { once: true });

  const computeWindowMbps = (nowMs: number, windowMs: number): number => {
    const targetStart = Math.max(startMs, nowMs - windowMs);
    let base = snapshots[0];
    for (let i = snapshots.length - 1; i >= 0; i--) {
      if (snapshots[i].tMs <= targetStart) {
        base = snapshots[i];
        break;
      }
    }
    const dtSec = (nowMs - base.tMs) / 1000;
    if (dtSec <= 0.05) return 0;
    const dBytes = totalBytes - base.bytes;
    return Math.max(0, (dBytes * 8) / dtSec / 1_000_000);
  };

  const runSingleStream = (): Promise<boolean> => {
    return new Promise((resolve) => {
      if (phaseController.signal.aborted) {
        resolve(false);
        return;
      }
      const id = ++reqSeq;
      let streamGotData = false;
      const req = openRequest(
        mirror,
        transferAgents,
        appendCacheBuster(mirror.downloadPath, `${Date.now()}-${id}`),
        'GET',
        {},
        (res) => {
          const colo = extractColoFromRay(res.headers['cf-ray']);
          if (colo && !detectedColo) detectedColo = colo;

          if (!res.statusCode || res.statusCode >= 400) {
            res.resume();
            activeRequests.delete(req);
            resolve(false);
            return;
          }
          res.on('data', (chunk: Buffer) => {
            if (!phaseController.signal.aborted) {
              totalBytes += chunk.length;
              streamGotData = true;
            }
          });
          res.once('end', () => {
            activeRequests.delete(req);
            resolve(streamGotData);
          });
          res.once('error', () => {
            activeRequests.delete(req);
            resolve(streamGotData);
          });
        },
      );

      activeRequests.add(req);
      req.once('error', () => {
        activeRequests.delete(req);
        resolve(false);
      });
      req.end();
    });
  };

  const spawnWorker = () => {
    const p = (async () => {
      while (!phaseController.signal.aborted) {
        const remainingMs = durationMs - (performance.now() - startMs);
        if (remainingMs <= 120) break;
        const ok = await runSingleStream();
        if (!ok && !phaseController.signal.aborted) {
          consecutiveErrors++;
          // Back off slightly on HTTP error so we never busy-spin against a rate-limited server
          await new Promise((r) => setTimeout(r, Math.min(400, 80 * consecutiveErrors)));
          if (consecutiveErrors >= 8 && totalBytes === 0) {
            earlyFailed = true;
            phaseController.abort();
            break;
          }
        } else {
          consecutiveErrors = 0;
        }
      }
    })();
    workerPromises.push(p);
  };

  // Start with 4 parallel HTTP/HTTPS streams
  for (let i = 0; i < BASE_DOWNLOAD_STREAMS; i++) {
    spawnWorker();
  }

  startLoadedPingLoop(mirror, pingAgents, phaseController.signal, (ms) => {
    loadedPingMs = ms;
  });

  let scaledUp = false;

  const ticker = setInterval(() => {
    const nowMs = performance.now();
    const elapsedMs = nowMs - startMs;
    snapshots.push({ tMs: nowMs, bytes: totalBytes });

    // Watchdog: if zero bytes after earlyFailMs, abort quickly so fallback mirror takes over
    if (elapsedMs >= earlyFailMs && totalBytes === 0) {
      earlyFailed = true;
      phaseController.abort();
      return;
    }

    const rawMbps = computeWindowMbps(nowMs, 900);
    smoothedMbps = smoothedMbps === 0 ? rawMbps : smoothedMbps * 0.4 + rawMbps * 0.6;

    // Scale from 4 to 6 parallel connections on fast links (> 50 Mbit/s)
    if (!scaledUp && elapsedMs >= 550 && smoothedMbps >= 50) {
      scaledUp = true;
      for (let i = BASE_DOWNLOAD_STREAMS; i < MAX_DOWNLOAD_STREAMS; i++) {
        spawnWorker();
      }
    }

    if (elapsedMs >= 650 && smoothedMbps > 0) {
      steadyTickSamples.push(smoothedMbps);
    }

    const stats = computeStats(steadyTickSamples);
    const phaseProgressPercent = Math.min(100, Math.round((elapsedMs / durationMs) * 100));
    onTick({
      currentMbps: Number(smoothedMbps.toFixed(2)),
      minMbps: stats.min,
      maxMbps: stats.max,
      avgMbps: stats.avg,
      bytesRead: totalBytes,
      elapsedSeconds: Number((elapsedMs / 1000).toFixed(2)),
      phaseProgressPercent,
      activeStreams: workerPromises.length,
      loadedPingMs,
    });

    if (elapsedMs >= durationMs) {
      phaseController.abort();
    }
  }, TICK_INTERVAL_MS);

  const hardStopTimer = setTimeout(() => phaseController.abort(), durationMs + 450);

  try {
    await new Promise<void>((resolve) => {
      if (phaseController.signal.aborted) {
        resolve();
        return;
      }
      phaseController.signal.addEventListener('abort', () => resolve(), { once: true });
    });
    await Promise.allSettled(workerPromises);
  } finally {
    clearInterval(ticker);
    clearTimeout(hardStopTimer);
    abortAllRequests();
    unlink();
  }

  throwIfAborted(parentSignal);

  const endMs = performance.now();
  snapshots.push({ tMs: endMs, bytes: totalBytes });
  const totalSec = Math.max(0.1, (endMs - startMs) / 1000);

  if (earlyFailed || totalBytes <= 0) {
    throw new Error(`Keine Download-Daten von ${mirror.host} empfangen.`);
  }

  // Steady-state download throughput (skip initial ~1.2 s TCP slow-start)
  const warmupMs = totalSec >= 4 ? 1200 : totalSec * 200;
  const steadyIntervals: number[] = [];
  let prev = snapshots.find((s) => s.tMs - startMs >= warmupMs) ?? snapshots[0];

  for (const snap of snapshots) {
    if (snap.tMs - prev.tMs >= 280) {
      const dt = (snap.tMs - prev.tMs) / 1000;
      const dBytes = snap.bytes - prev.bytes;
      if (dt > 0 && dBytes >= 0) {
        steadyIntervals.push((dBytes * 8) / dt / 1_000_000);
      }
      prev = snap;
    }
  }

  const finalMbps =
    steadyIntervals.length >= 4
      ? steadyStateMean(steadyIntervals)
      : (totalBytes * 8) / totalSec / 1_000_000;

  const finalStats = computeStats(steadyIntervals.length >= 2 ? steadyIntervals : steadyTickSamples);

  return {
    mbps: Number(finalMbps.toFixed(2)),
    minMbps: finalStats.min,
    maxMbps: finalStats.max,
    avgMbps: finalStats.avg ?? Number(finalMbps.toFixed(1)),
    bytesTransferred: totalBytes,
    durationSeconds: Number(totalSec.toFixed(2)),
    loadedPingMs,
    peakStreams: workerPromises.length,
    usedMirror: mirror,
    usedColo: detectedColo,
  };
}

interface CompletedUploadChunk {
  startMs: number;
  endMs: number;
  bytes: number;
}

async function measureUploadOnMirror(
  mirror: SpeedtestMirror,
  initialColo: string | null,
  transferAgents: AgentPair,
  pingAgents: AgentPair,
  durationSeconds: number,
  initialHintMbps: number,
  onTick: (info: {
    currentMbps: number;
    minMbps: number | null;
    maxMbps: number | null;
    avgMbps: number | null;
    bytesTransferred: number;
    elapsedSeconds: number;
    phaseProgressPercent: number;
    activeStreams: number;
    loadedPingMs: number | null;
  }) => void,
  parentSignal?: AbortSignal,
  earlyFailMs = 2200,
): Promise<PhaseTransferResult> {
  const durationMs = durationSeconds * 1000;
  const phaseController = new AbortController();
  const unlink = combineSignals(parentSignal, phaseController);

  const streamCount = initialHintMbps >= 150 ? MAX_UPLOAD_STREAMS : BASE_UPLOAD_STREAMS;
  const completedChunks: CompletedUploadChunk[] = [];
  const steadyTickSamples: number[] = [];
  let confirmedBytes = 0;
  let smoothedMbps = 0;
  let stopSpawning = false;
  let earlyFailed = false;
  let consecutiveErrors = 0;
  let reqSeq = 0;
  let loadedPingMs: number | null = null;
  let detectedColo = initialColo;
  const activeRequests = new Set<http.ClientRequest>();

  let activeChunkBytes = initialHintMbps > 200 ? 512_000 : 256_000;
  const startMs = performance.now();

  const abortAllRequests = () => {
    for (const req of activeRequests) {
      req.destroy();
    }
    activeRequests.clear();
  };

  phaseController.signal.addEventListener('abort', abortAllRequests, { once: true });

  const computeWindowMbps = (winStart: number, winEnd: number): number => {
    const dtSec = (winEnd - winStart) / 1000;
    if (dtSec <= 0.05) return 0;
    let windowBytes = 0;
    for (const c of completedChunks) {
      const overlapStart = Math.max(winStart, c.startMs);
      const overlapEnd = Math.min(winEnd, c.endMs);
      if (overlapEnd > overlapStart) {
        const chunkDur = Math.max(1, c.endMs - c.startMs);
        windowBytes += c.bytes * ((overlapEnd - overlapStart) / chunkDur);
      }
    }
    return Math.max(0, (windowBytes * 8) / dtSec / 1_000_000);
  };

  const sendUploadChunk = (chunkSize: number): Promise<boolean> => {
    return new Promise((resolve) => {
      if (phaseController.signal.aborted || !mirror.uploadPath) {
        resolve(false);
        return;
      }
      const payload = UPLOAD_PAYLOAD_POOL.subarray(0, chunkSize);
      const id = ++reqSeq;
      const chunkStart = performance.now();

      const req = openRequest(
        mirror,
        transferAgents,
        appendCacheBuster(mirror.uploadPath, `${Date.now()}-${id}`),
        'POST',
        {
          'Content-Type': 'application/octet-stream',
          'Content-Length': chunkSize,
        },
        (res) => {
          const colo = extractColoFromRay(res.headers['cf-ray']);
          if (colo && !detectedColo) detectedColo = colo;

          res.resume();
          res.once('end', () => {
            activeRequests.delete(req);
            if (!res.statusCode || res.statusCode >= 400) {
              resolve(false);
              return;
            }
            const chunkEnd = performance.now();
            confirmedBytes += chunkSize;
            completedChunks.push({
              startMs: chunkStart,
              endMs: chunkEnd,
              bytes: chunkSize,
            });
            resolve(true);
          });
          res.once('error', () => {
            activeRequests.delete(req);
            resolve(false);
          });
        },
      );

      activeRequests.add(req);
      req.once('error', () => {
        activeRequests.delete(req);
        resolve(false);
      });
      req.end(payload);
    });
  };

  startLoadedPingLoop(mirror, pingAgents, phaseController.signal, (ms) => {
    loadedPingMs = ms;
  });

  const ticker = setInterval(() => {
    const nowMs = performance.now();
    const elapsedMs = nowMs - startMs;

    if (elapsedMs >= earlyFailMs && confirmedBytes === 0 && activeRequests.size === 0) {
      earlyFailed = true;
      stopSpawning = true;
      phaseController.abort();
      return;
    }

    if (completedChunks.length > 0) {
      const latestEnd = completedChunks[completedChunks.length - 1].endMs;
      const winEnd = Math.min(nowMs, latestEnd);
      const winStart = Math.max(startMs, winEnd - 1400);
      const rawMbps = computeWindowMbps(winStart, winEnd);
      if (rawMbps > 0) {
        smoothedMbps = smoothedMbps === 0 ? rawMbps : smoothedMbps * 0.45 + rawMbps * 0.55;
      }

      if (elapsedMs >= 700 && smoothedMbps > 0) {
        steadyTickSamples.push(smoothedMbps);
      }

      // Adapt chunk size to target ~450 ms per worker POST (192 KB .. 3 MB)
      if (smoothedMbps > 0.5) {
        const perWorkerBytesPerSec = (smoothedMbps * 1_000_000) / 8 / streamCount;
        const target = Math.round(perWorkerBytesPerSec * 0.45);
        activeChunkBytes = Math.max(192_000, Math.min(3 * 1024 * 1024, target));
      }
    }

    const stats = computeStats(steadyTickSamples);
    const phaseProgressPercent = Math.min(100, Math.round((elapsedMs / durationMs) * 100));
    onTick({
      currentMbps: Number(smoothedMbps.toFixed(2)),
      minMbps: stats.min,
      maxMbps: stats.max,
      avgMbps: stats.avg,
      bytesTransferred: confirmedBytes,
      elapsedSeconds: Number((elapsedMs / 1000).toFixed(2)),
      phaseProgressPercent,
      activeStreams: streamCount,
      loadedPingMs,
    });

    if (elapsedMs >= durationMs) {
      stopSpawning = true;
    }
  }, TICK_INTERVAL_MS);

  const hardStopTimer = setTimeout(() => {
    stopSpawning = true;
    phaseController.abort();
  }, durationMs + 700);

  const worker = async (workerIdx: number) => {
    if (workerIdx > 0) {
      await new Promise((r) => setTimeout(r, workerIdx * 70));
    }
    while (!stopSpawning && !phaseController.signal.aborted) {
      const elapsedMs = performance.now() - startMs;
      if (elapsedMs >= durationMs) {
        stopSpawning = true;
        break;
      }
      const chunkSize = Math.min(UPLOAD_BUFFER_SIZE, activeChunkBytes);
      const ok = await sendUploadChunk(chunkSize);
      if (!ok && !phaseController.signal.aborted && !stopSpawning) {
        consecutiveErrors++;
        await new Promise((r) => setTimeout(r, Math.min(350, 80 * consecutiveErrors)));
        if (consecutiveErrors >= 8 && confirmedBytes === 0) {
          earlyFailed = true;
          stopSpawning = true;
          phaseController.abort();
          break;
        }
      } else {
        consecutiveErrors = 0;
      }
    }
  };

  try {
    await Promise.all(Array.from({ length: streamCount }, (_, idx) => worker(idx)));
  } finally {
    clearInterval(ticker);
    clearTimeout(hardStopTimer);
    abortAllRequests();
    unlink();
  }

  throwIfAborted(parentSignal);

  const endMs = performance.now();
  const totalSec = Math.max(0.1, (endMs - startMs) / 1000);

  if (earlyFailed || completedChunks.length === 0 || confirmedBytes <= 0) {
    throw new Error(`Upload-Messung zu ${mirror.host} lieferte keine bestätigten Daten.`);
  }

  const lastChunkEnd = Math.max(...completedChunks.map((c) => c.endMs));
  const activeEnd = Math.min(endMs, lastChunkEnd);
  const activeSpanMs = Math.max(200, activeEnd - startMs);
  const warmupMs = activeSpanMs >= 3200 ? 1200 : activeSpanMs * 0.2;

  const bucketRates: number[] = [];
  for (let t = startMs + warmupMs; t + 450 <= activeEnd; t += 450) {
    const rate = computeWindowMbps(t, t + 450);
    if (rate > 0) bucketRates.push(rate);
  }

  const finalMbps =
    bucketRates.length >= 3
      ? steadyStateMean(bucketRates)
      : computeWindowMbps(startMs + warmupMs * 0.5, activeEnd);

  const finalStats = computeStats(bucketRates.length >= 2 ? bucketRates : steadyTickSamples);

  return {
    mbps: Number(finalMbps.toFixed(2)),
    minMbps: finalStats.min,
    maxMbps: finalStats.max,
    avgMbps: finalStats.avg ?? Number(finalMbps.toFixed(1)),
    bytesTransferred: confirmedBytes,
    durationSeconds: Number(totalSec.toFixed(2)),
    loadedPingMs,
    peakStreams: streamCount,
    usedMirror: mirror,
    usedColo: detectedColo,
  };
}

export async function runLiveSpeedtest(
  db: NetPulseDatabase,
  options: RunSpeedtestOptions,
): Promise<SpeedtestRecord> {
  const phaseDuration = Math.max(
    MIN_PHASE_DURATION_SEC,
    Math.min(MAX_PHASE_DURATION_SEC, Math.round(options.durationSeconds ?? DEFAULT_PHASE_DURATION_SEC)),
  );
  // Upload runs 6..8s on default 8s tests (scales cleanly with 5s or 12s selection)
  const uploadDuration = Math.max(5, Math.min(phaseDuration, 8));
  const label =
    options.label.trim() ||
    `Messung ${new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}`;
  const emit = options.onProgress ?? (() => {});
  const signal = options.signal;

  const transferAgents: AgentPair = {
    https: new https.Agent({ keepAlive: true, keepAliveMsecs: 15_000, maxSockets: 16, maxFreeSockets: 12 }),
    http: new http.Agent({ keepAlive: true, keepAliveMsecs: 15_000, maxSockets: 16, maxFreeSockets: 12 }),
  };

  const pingAgents: AgentPair = {
    https: new https.Agent({ keepAlive: true, keepAliveMsecs: 15_000, maxSockets: 4, maxFreeSockets: 4 }),
    http: new http.Agent({ keepAlive: true, keepAliveMsecs: 15_000, maxSockets: 4, maxFreeSockets: 4 }),
  };

  try {
    // 1. Gateway ICMP ping, Wi-Fi snapshot & parallel EU/DE mirror health check
    throwIfAborted(signal);
    emit({
      phase: 'server-select',
      progressPercent: 4,
      phaseProgressPercent: 20,
      downloadMbps: 0,
      uploadMbps: 0,
      currentMbps: 0,
      bytesRead: 0,
      uploadBytesTransferred: 0,
      elapsedSeconds: 0,
      phaseDurationSeconds: phaseDuration,
      message: 'Prüfe europäische Test-Server & wähle schnellsten Endpunkt…',
    });

    const knownWidths = db.getKnownAuditChannelWidths();
    const [gwPing, wifi, mirrors] = await Promise.all([
      options.gatewayIp ? pingHostAverage(options.gatewayIp, 4) : Promise.resolve({ avgMs: null, samples: [] }),
      getLiveWifiTelemetry(null, knownWidths),
      selectWorkingMirrors(pingAgents, signal),
    ]);

    if (mirrors.downloadMirrors.length === 0) {
      throw new Error(
        'Kein Test-Server erreichbar. Bitte Internetverbindung oder Firewall prüfen.',
      );
    }

    const primaryDl = mirrors.downloadMirrors[0];
    let activeServerName = formatMirrorDisplayName(primaryDl.mirror, primaryDl.colo);
    let activeServerHost = primaryDl.mirror.host;
    let activeServerColo = primaryDl.colo;

    // 2. Idle Ping & Jitter against selected lowest-RTT server
    throwIfAborted(signal);
    emit({
      phase: 'wan-latency',
      progressPercent: 10,
      phaseProgressPercent: 55,
      gatewayPingMs: gwPing.avgMs,
      downloadMbps: 0,
      uploadMbps: 0,
      currentMbps: 0,
      serverName: activeServerName,
      serverHost: activeServerHost,
      serverColo: activeServerColo,
      phaseDurationSeconds: phaseDuration,
      message: `Messe Ping & Jitter über ${activeServerName}…`,
    });

    const { latencyMs, jitterMs, serverColo: pingColo } = await measureWanLatencyAndJitter(
      primaryDl.mirror,
      pingAgents,
      7,
      signal,
    );
    if (pingColo) {
      activeServerColo = pingColo;
      activeServerName = formatMirrorDisplayName(primaryDl.mirror, pingColo);
    }

    // 3. Multi-Stream Download (4..6 connections) with automatic mirror failover
    throwIfAborted(signal);
    emit({
      phase: 'download',
      progressPercent: 15,
      phaseProgressPercent: 0,
      gatewayPingMs: gwPing.avgMs,
      latencyMs,
      jitterMs,
      serverName: activeServerName,
      serverHost: activeServerHost,
      serverColo: activeServerColo,
      activeStreams: BASE_DOWNLOAD_STREAMS,
      currentMbps: 0,
      downloadMbps: 0,
      uploadMbps: 0,
      bytesRead: 0,
      uploadBytesTransferred: 0,
      elapsedSeconds: 0,
      phaseDurationSeconds: phaseDuration,
      message: `Starte Multi-Stream Download (${activeServerName})…`,
    });

    let downloadRes: PhaseTransferResult | null = null;
    let lastDownloadErr: unknown = null;

    for (let idx = 0; idx < mirrors.downloadMirrors.length; idx++) {
      const candidate = mirrors.downloadMirrors[idx];
      const candName = formatMirrorDisplayName(candidate.mirror, candidate.colo);
      activeServerName = candName;
      activeServerHost = candidate.mirror.host;
      activeServerColo = candidate.colo;

      try {
        downloadRes = await measureDownloadOnMirror(
          candidate.mirror,
          candidate.colo,
          transferAgents,
          pingAgents,
          phaseDuration,
          (tick) => {
            const overallPct = Math.min(54, 15 + Math.round(tick.phaseProgressPercent * 0.39));
            emit({
              phase: 'download',
              progressPercent: overallPct,
              phaseProgressPercent: tick.phaseProgressPercent,
              currentMbps: tick.currentMbps,
              downloadMbps: tick.currentMbps,
              uploadMbps: 0,
              downloadMinMbps: tick.minMbps,
              downloadMaxMbps: tick.maxMbps,
              downloadAvgMbps: tick.avgMbps,
              bytesRead: tick.bytesRead,
              uploadBytesTransferred: 0,
              elapsedSeconds: tick.elapsedSeconds,
              phaseDurationSeconds: phaseDuration,
              activeStreams: tick.activeStreams,
              serverName: activeServerName,
              serverHost: activeServerHost,
              serverColo: activeServerColo,
              gatewayPingMs: gwPing.avgMs,
              latencyMs,
              jitterMs,
              downloadLoadedPingMs: tick.loadedPingMs,
              message: `Download: ${tick.currentMbps.toFixed(1)} Mbit/s · ${tick.activeStreams} Streams`,
            });
          },
          signal,
        );
        activeServerColo = downloadRes.usedColo;
        activeServerName = formatMirrorDisplayName(downloadRes.usedMirror, downloadRes.usedColo);
        activeServerHost = downloadRes.usedMirror.host;
        break;
      } catch (err) {
        if (signal?.aborted) throw err;
        lastDownloadErr = err;
        // Automatically fail over to next healthy mirror
      }
    }

    if (!downloadRes) {
      throw lastDownloadErr instanceof Error
        ? lastDownloadErr
        : new Error('Download-Messung auf allen Test-Servern fehlgeschlagen.');
    }

    // 4. Multi-Stream Upload (4..6 connections) with automatic upload-mirror failover
    throwIfAborted(signal);
    const orderedUploadMirrors = [...mirrors.uploadMirrors].sort((a, b) => {
      // Prefer the same mirror used for download if it supports upload
      if (a.mirror.id === downloadRes!.usedMirror.id) return -1;
      if (b.mirror.id === downloadRes!.usedMirror.id) return 1;
      return a.rttMs - b.rttMs;
    });

    const initialUploadStreams = downloadRes.mbps >= 150 ? MAX_UPLOAD_STREAMS : BASE_UPLOAD_STREAMS;
    emit({
      phase: 'upload',
      progressPercent: 55,
      phaseProgressPercent: 0,
      gatewayPingMs: gwPing.avgMs,
      latencyMs,
      jitterMs,
      serverName: activeServerName,
      serverHost: activeServerHost,
      serverColo: activeServerColo,
      downloadLoadedPingMs: downloadRes.loadedPingMs,
      downloadMinMbps: downloadRes.minMbps,
      downloadMaxMbps: downloadRes.maxMbps,
      downloadAvgMbps: downloadRes.avgMbps,
      activeStreams: initialUploadStreams,
      currentMbps: 0,
      downloadMbps: downloadRes.mbps,
      uploadMbps: 0,
      bytesRead: downloadRes.bytesTransferred,
      uploadBytesTransferred: 0,
      elapsedSeconds: 0,
      phaseDurationSeconds: uploadDuration,
      message: 'Starte Multi-Stream Upload…',
    });

    let uploadRes: PhaseTransferResult | null = null;
    for (const candidate of orderedUploadMirrors) {
      try {
        uploadRes = await measureUploadOnMirror(
          candidate.mirror,
          candidate.colo,
          transferAgents,
          pingAgents,
          uploadDuration,
          downloadRes.mbps,
          (tick) => {
            const overallPct = Math.min(95, 55 + Math.round(tick.phaseProgressPercent * 0.4));
            emit({
              phase: 'upload',
              progressPercent: overallPct,
              phaseProgressPercent: tick.phaseProgressPercent,
              currentMbps: tick.currentMbps,
              downloadMbps: downloadRes!.mbps,
              uploadMbps: tick.currentMbps,
              downloadMinMbps: downloadRes!.minMbps,
              downloadMaxMbps: downloadRes!.maxMbps,
              downloadAvgMbps: downloadRes!.avgMbps,
              uploadMinMbps: tick.minMbps,
              uploadMaxMbps: tick.maxMbps,
              uploadAvgMbps: tick.avgMbps,
              bytesRead: downloadRes!.bytesTransferred,
              uploadBytesTransferred: tick.bytesTransferred,
              elapsedSeconds: tick.elapsedSeconds,
              phaseDurationSeconds: uploadDuration,
              activeStreams: tick.activeStreams,
              serverName: activeServerName,
              serverHost: activeServerHost,
              serverColo: activeServerColo,
              gatewayPingMs: gwPing.avgMs,
              latencyMs,
              jitterMs,
              downloadLoadedPingMs: downloadRes!.loadedPingMs,
              uploadLoadedPingMs: tick.loadedPingMs,
              message: `Upload: ${tick.currentMbps.toFixed(1)} Mbit/s · ${tick.activeStreams} Streams`,
            });
          },
          signal,
        );
        break;
      } catch (err) {
        if (signal?.aborted) throw err;
        // Try next healthy upload mirror
      }
    }

    const uploadMbps = uploadRes?.mbps ?? null;
    const uploadBytesTransferred = uploadRes?.bytesTransferred ?? null;
    const uploadDurationSec = uploadRes?.durationSeconds ?? 0;
    const uploadLoadedPingMs = uploadRes?.loadedPingMs ?? null;

    // 5. Save to SQLite
    throwIfAborted(signal);
    emit({
      phase: 'saving',
      progressPercent: 98,
      phaseProgressPercent: 100,
      currentMbps: uploadMbps ?? downloadRes.mbps,
      downloadMbps: downloadRes.mbps,
      uploadMbps,
      downloadMinMbps: downloadRes.minMbps,
      downloadMaxMbps: downloadRes.maxMbps,
      downloadAvgMbps: downloadRes.avgMbps,
      uploadMinMbps: uploadRes?.minMbps ?? null,
      uploadMaxMbps: uploadRes?.maxMbps ?? null,
      uploadAvgMbps: uploadRes?.avgMbps ?? null,
      bytesRead: downloadRes.bytesTransferred,
      uploadBytesTransferred: uploadBytesTransferred ?? undefined,
      serverName: activeServerName,
      serverHost: activeServerHost,
      serverColo: activeServerColo,
      activeStreams: downloadRes.peakStreams,
      gatewayPingMs: gwPing.avgMs,
      latencyMs,
      jitterMs,
      downloadLoadedPingMs: downloadRes.loadedPingMs,
      uploadLoadedPingMs,
      message: 'Speichere Messergebnis…',
    });

    const existingTests = db.listSpeedtests();
    const hasBaseline = existingTests.some((t) => t.isBaseline);
    const serverEndpoint = activeServerName;

    const record = db.insertSpeedtest({
      label,
      downloadMbps: downloadRes.mbps,
      uploadMbps,
      latencyMs,
      jitterMs,
      gatewayPingMs: gwPing.avgMs,
      bytesTransferred: downloadRes.bytesTransferred,
      uploadBytesTransferred,
      durationSeconds: Number((downloadRes.durationSeconds + uploadDurationSec).toFixed(2)),
      serverEndpoint,
      ssid: wifi.ssid || null,
      band: wifi.band !== 'Unknown' ? wifi.band : null,
      channel: wifi.channel,
      channelWidthMhz: wifi.channelWidthMhz,
      signalPercent: wifi.signalPercent,
      rssiDbm: wifi.rssiDbm,
      rxRateMbps: wifi.rxRateMbps,
      txRateMbps: wifi.txRateMbps,
      wifiStandard: wifi.wifiStandard !== 'Unknown' ? wifi.wifiStandard : null,
      isBaseline: !hasBaseline,
      source: 'live',
      notes: options.notes?.trim() ?? '',
      createdAt: new Date().toISOString(),
    });

    emit({
      phase: 'done',
      progressPercent: 100,
      phaseProgressPercent: 100,
      currentMbps: downloadRes.mbps,
      downloadMbps: downloadRes.mbps,
      uploadMbps,
      downloadMinMbps: downloadRes.minMbps,
      downloadMaxMbps: downloadRes.maxMbps,
      downloadAvgMbps: downloadRes.avgMbps,
      uploadMinMbps: uploadRes?.minMbps ?? null,
      uploadMaxMbps: uploadRes?.maxMbps ?? null,
      uploadAvgMbps: uploadRes?.avgMbps ?? null,
      bytesRead: downloadRes.bytesTransferred,
      uploadBytesTransferred: uploadBytesTransferred ?? undefined,
      serverName: activeServerName,
      serverHost: activeServerHost,
      serverColo: activeServerColo,
      activeStreams: downloadRes.peakStreams,
      gatewayPingMs: gwPing.avgMs,
      latencyMs,
      jitterMs,
      downloadLoadedPingMs: downloadRes.loadedPingMs,
      uploadLoadedPingMs,
      message:
        uploadMbps !== null
          ? `Abgeschlossen: ↓ ${downloadRes.mbps.toFixed(1)} / ↑ ${uploadMbps.toFixed(1)} Mbit/s`
          : `Abgeschlossen: ↓ ${downloadRes.mbps.toFixed(1)} Mbit/s`,
      result: record,
    });

    return record;
  } finally {
    transferAgents.https.destroy();
    transferAgents.http.destroy();
    pingAgents.https.destroy();
    pingAgents.http.destroy();
  }
}

export function formatSpeedtestsCsv(records: SpeedtestRecord[]): string {
  const esc = (v: string | number | null): string => {
    if (v === null || v === undefined) return '';
    const s = String(v);
    return /[,"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const header = [
    'label',
    'download_mbps',
    'upload_mbps',
    'latency_ms',
    'jitter_ms',
    'gateway_ping_ms',
    'server_endpoint',
    'band',
    'channel',
    'width_mhz',
    'signal_pct',
    'rssi_dbm',
    'wifi_standard',
    'is_baseline',
    'created_at',
    'notes',
  ].join(',');

  const rows = records.map((r) =>
    [
      esc(r.label),
      esc(r.downloadMbps.toFixed(2)),
      esc(r.uploadMbps !== null ? r.uploadMbps.toFixed(2) : ''),
      esc(r.latencyMs),
      esc(r.jitterMs),
      esc(r.gatewayPingMs),
      esc(r.serverEndpoint),
      esc(r.band),
      esc(r.channel),
      esc(r.channelWidthMhz),
      esc(r.signalPercent),
      esc(r.rssiDbm),
      esc(r.wifiStandard),
      esc(r.isBaseline ? 'true' : 'false'),
      esc(r.createdAt),
      esc(r.notes),
    ].join(','),
  );
  return `${header}\n${rows.join('\n')}\n`;
}
