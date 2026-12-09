import path from 'node:path';
import { startNetPulseServer } from './server';

async function main() {
  const port = process.env.PORT ? Number.parseInt(process.env.PORT, 10) : 3000;
  const dataDir = process.env.NETPULSE_DATA_DIR || path.resolve(process.cwd(), 'data');
  const clientDistDir = path.resolve(__dirname, '../../../client/dist');

  const server = await startNetPulseServer({
    port,
    host: '127.0.0.1',
    dataDir,
    clientDistDir,
  });

  const shutdown = async () => {
    await server.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('[NetPulse] Failed to start server:', err);
  process.exit(1);
});
