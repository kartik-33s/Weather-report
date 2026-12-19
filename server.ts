import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const SERVICE_NAME = 'weather-truck-routing-api';
const PORT = Number.parseInt(process.env.PORT ?? '3000', 10);

function parsePort(value: string | undefined, fallback: number): number {
  if (!value) {
    return fallback;
  }
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed < 1 || parsed > 65535) {
    return fallback;
  }
  return parsed;
}

/**
 * Performs a real TCP reachability probe against the configured PostgreSQL host/port.
 * Never fabricates a connected state when PostgreSQL is unavailable.
 */
function probeDatabaseSocket(host: string, port: number, timeoutMs = 1500): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let settled = false;

    const finish = (reachable: boolean): void => {
      if (settled) {
        return;
      }
      settled = true;
      socket.destroy();
      resolve(reachable);
    };

    socket.setTimeout(timeoutMs);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));

    socket.connect(port, host);
  });
}

async function createServer(): Promise<void> {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json());

  // Health endpoint matching the Django DRF contract: GET /api/health/
  const handleHealthCheck = async (_req: Request, res: Response): Promise<void> => {
    const timestamp = new Date().toISOString();
    const dbHost = process.env.DB_HOST?.trim() || '127.0.0.1';
    const dbPort = parsePort(process.env.DB_PORT, 5432);

    const isDbReachable = await probeDatabaseSocket(dbHost, dbPort);

    if (isDbReachable) {
      res.status(200).json({
        status: 'healthy',
        service: SERVICE_NAME,
        database: 'connected',
        timestamp,
      });
      return;
    }

    res.status(503).json({
      status: 'unhealthy',
      service: SERVICE_NAME,
      database: 'disconnected',
      error: 'Database connection unavailable.',
      timestamp,
    });
  };

  app.get('/api/health', handleHealthCheck);
  app.get('/api/health/', handleHealthCheck);

  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    const indexHtml = path.join(distDir, 'index.html');
    app.use(express.static(distDir));

    app.get(/^(?!\/api(?:\/|$)).*/, (_req: Request, res: Response) => {
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
        return;
      }
      res.status(404).send('Build output not found. Run npm run build first.');
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://localhost:${PORT}`);
  });
}

createServer().catch((err: unknown) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
