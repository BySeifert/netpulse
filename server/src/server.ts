import fs from 'node:fs';
import path from 'node:path';
import cors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance } from 'fastify';
import type { WifiInterfaceTelemetry } from '../../shared/types';
import { NetPulseDatabase } from './db/database';
import { registerApiRoutes } from './routes/api';
import { importWifiFixData } from './services/auditImporter';

export interface StartServerOptions {
  port?: number;
  host?: string;
  dataDir?: string;
  clientDistDir?: string;
  autoImportWifiFix?: boolean;
  openExternalFn?: (url: string) => Promise<void>;
  onTelemetrySample?: (sample: WifiInterfaceTelemetry) => void;
}

export interface RunningNetPulseServer {
  app: FastifyInstance;
  db: NetPulseDatabase;
  port: number;
  url: string;
  close: () => Promise<void>;
}

export async function startNetPulseServer(
  options: StartServerOptions = {},
): Promise<RunningNetPulseServer> {
  const host = options.host ?? '127.0.0.1';
  const requestedPort = options.port ?? 0;
  const dataDir = options.dataDir ?? path.resolve(process.cwd(), 'data');
  const clientDistDir =
    options.clientDistDir ?? path.resolve(__dirname, '../../../client/dist');

  fs.mkdirSync(dataDir, { recursive: true });
  const db = new NetPulseDatabase(dataDir);

  // Only import legacy wifi-fix audit files when explicitly enabled (never in public releases)
  const shouldAutoImport =
    options.autoImportWifiFix === true || Boolean(process.env.NETPULSE_WIFI_FIX_DIR);
  const importRes = shouldAutoImport
    ? importWifiFixData(db)
    : { foundDir: null, importedSpeedtests: 0, importedConfigs: 0, importedExperiments: 0 };

  const app = Fastify({
    logger: false,
  });

  await app.register(cors, {
    origin: true,
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
  });

  registerApiRoutes(app, {
    db,
    openExternalFn: options.openExternalFn,
    onTelemetrySample: options.onTelemetrySample,
  });

  // Serve built React frontend if present
  if (fs.existsSync(clientDistDir)) {
    await app.register(fastifyStatic, {
      root: clientDistDir,
      prefix: '/',
      wildcard: false,
    });

    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api/')) {
        return reply.code(404).send({ error: 'API endpoint not found' });
      }
      return reply.sendFile('index.html');
    });
  }

  let address: string;
  try {
    address = await app.listen({ host, port: requestedPort });
  } catch {
    // Fallback to an ephemeral free port if requestedPort was busy
    address = await app.listen({ host, port: 0 });
  }

  const parsed = new URL(address);
  const actualPort = Number.parseInt(parsed.port, 10);
  const url = `http://${host}:${actualPort}`;

  console.log(
    `[NetPulse] Backend listening at ${url} (DB: ${db.dbPath}${
      importRes.foundDir ? `, imported wifi-fix: +${importRes.importedSpeedtests} tests` : ''
    })`,
  );

  return {
    app,
    db,
    port: actualPort,
    url,
    close: async () => {
      await app.close();
      db.close();
    },
  };
}
