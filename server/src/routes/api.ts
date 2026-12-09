import type { FastifyInstance } from 'fastify';
import type {
  AuditConfigCategory,
  AuditOverview,
  ExperimentStatus,
  TelemetryPoint,
  WifiInterfaceTelemetry,
} from '../../../shared/types';
import type { NetPulseDatabase } from '../db/database';
import { importWifiFixData } from '../services/auditImporter';
import { detectRouterProfile, openUrlInBrowser } from '../services/routerDetector';
import { formatSpeedtestsCsv, runLiveSpeedtest } from '../services/speedtestService';
import { getLiveWifiTelemetry, scanWifiSpectrum } from '../services/wifiScanner';

export interface ApiContext {
  db: NetPulseDatabase;
  openExternalFn?: (url: string) => Promise<void>;
  onTelemetrySample?: (sample: WifiInterfaceTelemetry) => void;
}

export function registerApiRoutes(app: FastifyInstance, ctx: ApiContext): void {
  const { db } = ctx;
  const historyBuffer: TelemetryPoint[] = [];
  const MAX_HISTORY = 90;
  let lastGatewayIp: string | null = null;
  let activeSpeedtestRunning = false;
  let activeSpeedtestAbort: AbortController | null = null;

  const pushHistory = (t: WifiInterfaceTelemetry) => {
    historyBuffer.push({
      timestamp: t.timestamp,
      signalPercent: t.signalPercent,
      rssiDbm: t.rssiDbm,
      rxRateMbps: t.rxRateMbps,
      txRateMbps: t.txRateMbps,
      gatewayPingMs: t.gatewayPingMs,
      channel: t.channel,
      band: t.band,
    });
    if (historyBuffer.length > MAX_HISTORY) {
      historyBuffer.shift();
    }
    ctx.onTelemetrySample?.(t);
  };

  const getAuditRouterHint = () => ({
    model: db.getMeta('audit_router_model') ?? undefined,
    firmware: db.getMeta('audit_router_firmware') ?? undefined,
    url: db.getMeta('audit_router_url') ?? undefined,
  });

  const sampleLive = async (): Promise<WifiInterfaceTelemetry> => {
    if (!lastGatewayIp) {
      const rp = await detectRouterProfile(false, getAuditRouterHint()).catch(() => null);
      lastGatewayIp = rp?.gatewayIp ?? null;
    }
    const knownWidths = db.getKnownAuditChannelWidths();
    const telemetry = await getLiveWifiTelemetry(lastGatewayIp, knownWidths);
    pushHistory(telemetry);
    return telemetry;
  };

  // Warm initial telemetry point (ignore shutdown race if server closes immediately)
  void sampleLive().catch(() => {});

  app.get('/api/health', async () => ({
    status: 'ok',
    app: 'NetPulse',
    timestamp: new Date().toISOString(),
    dbPath: db.dbPath,
  }));

  // ---- App Preferences (persisted in SQLite app_meta) ----
  app.get('/api/preferences', async () => {
    const stored = db.getMeta('ui_mode');
    const uiMode = stored === 'pro' ? 'pro' : 'normal';
    return { uiMode };
  });

  app.patch('/api/preferences', async (request, reply) => {
    const body = (request.body as { uiMode?: string } | undefined) ?? {};
    if (body.uiMode !== 'normal' && body.uiMode !== 'pro') {
      return reply.code(400).send({ error: 'uiMode muss "normal" oder "pro" sein.' });
    }
    db.setMeta('ui_mode', body.uiMode);
    return { uiMode: body.uiMode };
  });

  // ---- Telemetry ----
  app.get('/api/telemetry/live', async () => {
    const current = await sampleLive();
    return {
      current,
      history: historyBuffer,
    };
  });

  app.get('/api/telemetry/stream', async (request, reply) => {
    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'Access-Control-Allow-Origin': '*',
    });

    let closed = false;
    const sendSample = async () => {
      if (closed) return;
      try {
        const current = await sampleLive();
        if (closed) return;
        const payload = JSON.stringify({ current, history: historyBuffer });
        reply.raw.write(`event: telemetry\ndata: ${payload}\n\n`);
      } catch {
        // ignore transient sample errors
      }
    };

    await sendSample();
    const interval = setInterval(() => {
      void sendSample();
    }, 2500);

    request.raw.on('close', () => {
      closed = true;
      clearInterval(interval);
    });

    return reply;
  });

  app.get('/api/telemetry/networks', async (request) => {
    const query = request.query as { active?: string };
    const active = query.active === 'true' || query.active === '1';
    return scanWifiSpectrum(active);
  });

  // ---- Router & ISP ----
  app.get('/api/router', async (request) => {
    const query = request.query as { refresh?: string };
    const force = query.refresh === 'true' || query.refresh === '1';
    const profile = await detectRouterProfile(force, getAuditRouterHint());
    lastGatewayIp = profile.gatewayIp;
    return profile;
  });

  app.post('/api/router/open', async (request, reply) => {
    const body = (request.body as { url?: string } | undefined) ?? {};
    const profile = await detectRouterProfile(false, getAuditRouterHint());
    const targetUrl = body.url || profile.loginUrl;
    if (!targetUrl) {
      return reply.code(400).send({ error: 'Keine Router-URL erkannt.' });
    }
    try {
      if (ctx.openExternalFn) {
        await ctx.openExternalFn(targetUrl);
      } else {
        await openUrlInBrowser(targetUrl);
      }
      return { ok: true, openedUrl: targetUrl };
    } catch (err) {
      return reply.code(500).send({
        error: err instanceof Error ? err.message : 'Konnte Router-URL nicht öffnen.',
      });
    }
  });

  // ---- Speedtests ----
  app.get('/api/speedtests', async () => {
    const records = db.listSpeedtests();
    const baseline = records.find((r) => r.isBaseline) ?? records[0] ?? null;
    return {
      records,
      baselineId: baseline?.id ?? null,
      baselineMbps: baseline?.downloadMbps ?? null,
      running: activeSpeedtestRunning,
    };
  });

  app.get('/api/speedtests/stream-run', async (request, reply) => {
    const query = request.query as { label?: string; duration?: string; notes?: string };
    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'Access-Control-Allow-Origin': '*',
    });

    let clientClosed = false;
    const writeEvent = (data: unknown) => {
      if (clientClosed) return;
      try {
        reply.raw.write(`event: progress\ndata: ${JSON.stringify(data)}\n\n`);
      } catch {
        // client disconnected
      }
    };

    if (activeSpeedtestRunning) {
      writeEvent({
        phase: 'error',
        progressPercent: 0,
        message: 'Es läuft bereits ein Speedtest. Bitte kurz warten.',
      });
      reply.raw.end();
      return reply;
    }

    const abortController = new AbortController();
    activeSpeedtestRunning = true;
    activeSpeedtestAbort = abortController;

    request.raw.on('close', () => {
      clientClosed = true;
      if (activeSpeedtestAbort === abortController && !abortController.signal.aborted) {
        abortController.abort();
      }
    });

    try {
      const rp = await detectRouterProfile(false, getAuditRouterHint()).catch(() => null);
      const parsedDuration = query.duration ? Number.parseInt(query.duration, 10) : undefined;
      await runLiveSpeedtest(db, {
        label: query.label || '',
        durationSeconds: Number.isFinite(parsedDuration) ? parsedDuration : undefined,
        notes: query.notes || '',
        gatewayIp: rp?.gatewayIp ?? lastGatewayIp,
        signal: abortController.signal,
        onProgress: (ev) => writeEvent(ev),
      });
    } catch (err) {
      if (!clientClosed) {
        writeEvent({
          phase: 'error',
          progressPercent: 0,
          message: err instanceof Error ? err.message : 'Speedtest fehlgeschlagen.',
        });
      }
    } finally {
      if (activeSpeedtestAbort === abortController) {
        activeSpeedtestAbort = null;
      }
      activeSpeedtestRunning = false;
      if (!clientClosed) {
        reply.raw.end();
      }
    }
    return reply;
  });

  app.post('/api/speedtests/cancel', async () => {
    if (activeSpeedtestAbort && !activeSpeedtestAbort.signal.aborted) {
      activeSpeedtestAbort.abort();
      return { ok: true, cancelled: true };
    }
    return { ok: true, cancelled: false };
  });

  app.post('/api/speedtests/run', async (request, reply) => {
    if (activeSpeedtestRunning) {
      return reply.code(409).send({ error: 'Ein Speedtest läuft bereits.' });
    }
    const body = (request.body as { label?: string; durationSeconds?: number; notes?: string } | undefined) ?? {};
    const abortController = new AbortController();
    activeSpeedtestRunning = true;
    activeSpeedtestAbort = abortController;
    try {
      const rp = await detectRouterProfile(false, getAuditRouterHint()).catch(() => null);
      const record = await runLiveSpeedtest(db, {
        label: body.label || '',
        durationSeconds: body.durationSeconds,
        notes: body.notes || '',
        gatewayIp: rp?.gatewayIp ?? lastGatewayIp,
        signal: abortController.signal,
      });
      return record;
    } catch (err) {
      return reply.code(500).send({
        error: err instanceof Error ? err.message : 'Speedtest fehlgeschlagen.',
      });
    } finally {
      if (activeSpeedtestAbort === abortController) {
        activeSpeedtestAbort = null;
      }
      activeSpeedtestRunning = false;
    }
  });

  app.patch('/api/speedtests/:id', async (request, reply) => {
    const params = request.params as { id: string };
    const id = Number.parseInt(params.id, 10);
    if (!Number.isFinite(id)) return reply.code(400).send({ error: 'Ungültige ID' });
    const body = (request.body as { label?: string; notes?: string; isBaseline?: boolean }) ?? {};
    const updated = db.updateSpeedtest(id, body);
    if (!updated) return reply.code(404).send({ error: 'Messung nicht gefunden' });
    return updated;
  });

  app.delete('/api/speedtests/:id', async (request, reply) => {
    const params = request.params as { id: string };
    const id = Number.parseInt(params.id, 10);
    if (!Number.isFinite(id)) return reply.code(400).send({ error: 'Ungültige ID' });
    const ok = db.deleteSpeedtest(id);
    if (!ok) return reply.code(404).send({ error: 'Messung nicht gefunden' });
    return { ok: true };
  });

  app.get('/api/speedtests/export.csv', async (_request, reply) => {
    const csv = formatSpeedtestsCsv(db.listSpeedtests());
    reply.header('Content-Type', 'text/csv; charset=utf-8');
    reply.header('Content-Disposition', 'attachment; filename="netpulse-speedtests.csv"');
    return csv;
  });

  // ---- Audit & Rollback ----
  app.get('/api/audit', async (): Promise<AuditOverview> => {
    const configs = db.listAuditConfigs();
    const experiments = db.listExperiments();
    const modified = configs.filter((c) => c.backupValue.trim() !== c.currentValue.trim());

    return {
      routerSummary: {
        model: db.getMeta('audit_router_model') || 'Lokaler Router',
        url: db.getMeta('audit_router_url') || (lastGatewayIp ? `http://${lastGatewayIp}/` : 'http://192.168.0.1/'),
        firmware: db.getMeta('audit_router_firmware') || '—',
        auditTimestamp: db.getMeta('audit_timestamp') || '—',
        clientAdapter: db.getMeta('audit_client_adapter') || 'Windows WLAN-Adapter',
        importedFrom: db.getMeta('audit_imported_from'),
      },
      configs,
      experiments,
      modifiedCount: modified.length,
      rollbackChecklist: modified.map((c) => ({
        parameter: c.parameter,
        routerPath: c.routerPath,
        restoreValue: c.backupValue,
        currentValue: c.currentValue,
      })),
    };
  });

  app.post('/api/audit/configs', async (request, reply) => {
    const body = request.body as {
      category?: AuditConfigCategory;
      categoryLabel?: string;
      parameter?: string;
      routerPath?: string;
      backupValue?: string;
      currentValue?: string;
      availableOptions?: string;
      notes?: string;
    };
    if (!body?.parameter || !body.backupValue) {
      return reply.code(400).send({ error: 'Parameter und Backup-Wert sind erforderlich.' });
    }
    const created = db.createAuditConfig({
      category: body.category || 'channels',
      categoryLabel: body.categoryLabel || 'Benutzerdefiniert',
      parameter: body.parameter.trim(),
      routerPath: body.routerPath?.trim() || '',
      backupValue: body.backupValue.trim(),
      currentValue: (body.currentValue ?? body.backupValue).trim(),
      availableOptions: body.availableOptions?.trim() || '',
      notes: body.notes?.trim() || '',
    });
    return created;
  });

  app.patch('/api/audit/configs/:id', async (request, reply) => {
    const params = request.params as { id: string };
    const id = Number.parseInt(params.id, 10);
    if (!Number.isFinite(id)) return reply.code(400).send({ error: 'Ungültige ID' });
    const body = request.body as {
      currentValue?: string;
      backupValue?: string;
      routerPath?: string;
      notes?: string;
    };
    const updated = db.updateAuditConfig(id, body ?? {});
    if (!updated) return reply.code(404).send({ error: 'Konfiguration nicht gefunden' });
    return updated;
  });

  app.post('/api/audit/experiments', async (request, reply) => {
    const body = request.body as {
      title?: string;
      parameter?: string;
      routerPath?: string;
      oldValue?: string;
      newValue?: string;
      hypothesis?: string;
      outcomeSummary?: string;
      technicalNotes?: string;
      riskLevel?: 'low' | 'medium' | 'high';
      status?: ExperimentStatus;
      beforeMbps?: number | null;
      afterMbps?: number | null;
      rollbackSteps?: string;
    };
    if (!body?.title || !body.parameter || !body.oldValue || !body.newValue) {
      return reply.code(400).send({ error: 'Titel, Parameter, alter Wert und neuer Wert sind erforderlich.' });
    }
    const created = db.createExperiment({
      title: body.title.trim(),
      parameter: body.parameter.trim(),
      routerPath: body.routerPath?.trim() || '',
      oldValue: body.oldValue.trim(),
      newValue: body.newValue.trim(),
      hypothesis: body.hypothesis?.trim() || '',
      outcomeSummary: body.outcomeSummary?.trim() || '',
      technicalNotes: body.technicalNotes?.trim() || '',
      riskLevel: body.riskLevel || 'low',
      status: body.status || 'planned',
      beforeMbps: body.beforeMbps ?? null,
      afterMbps: body.afterMbps ?? null,
      rollbackSteps:
        body.rollbackSteps?.trim() ||
        `Router-Oberfläche öffnen -> ${body.routerPath || body.parameter} zurück auf "${body.oldValue}" stellen und anwenden.`,
    });
    return created;
  });

  app.patch('/api/audit/experiments/:id', async (request, reply) => {
    const params = request.params as { id: string };
    const id = Number.parseInt(params.id, 10);
    if (!Number.isFinite(id)) return reply.code(400).send({ error: 'Ungültige ID' });
    const body = request.body as Record<string, unknown>;
    const updated = db.updateExperiment(id, body ?? {});
    if (!updated) return reply.code(404).send({ error: 'Experiment nicht gefunden' });
    return updated;
  });

  app.delete('/api/audit/experiments/:id', async (request, reply) => {
    const params = request.params as { id: string };
    const id = Number.parseInt(params.id, 10);
    if (!Number.isFinite(id)) return reply.code(400).send({ error: 'Ungültige ID' });
    const ok = db.deleteExperiment(id);
    if (!ok) return reply.code(404).send({ error: 'Experiment nicht gefunden' });
    return { ok: true };
  });

  app.post('/api/audit/import', async () => {
    const summary = importWifiFixData(db);
    return summary;
  });
}
