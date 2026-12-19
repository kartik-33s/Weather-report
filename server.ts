import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const require = createRequire(import.meta.url);

const SERVICE_NAME = 'weather-truck-routing-api';
const PORT = Number.parseInt(process.env.PORT ?? '3000', 10);
const SQLITE_DB_PATH = path.resolve(__dirname, 'backend', 'db.sqlite3');

interface SqliteStatement {
  get(): { ok?: number } | undefined;
}

interface SqliteDatabase {
  prepare(sql: string): SqliteStatement;
  close(): void;
}

interface NodeSqliteModule {
  DatabaseSync: new (filePath: string) => SqliteDatabase;
}

/**
 * Performs a real SQLite connectivity check (SELECT 1) against backend/db.sqlite3.
 * Never fabricates a connected state if SQLite cannot be opened or queried.
 */
function checkSqliteConnection(): boolean {
  let db: SqliteDatabase | null = null;
  try {
    const sqlite = require('node:sqlite') as NodeSqliteModule;
    db = new sqlite.DatabaseSync(SQLITE_DB_PATH);
    const row = db.prepare('SELECT 1 AS ok').get();
    return row?.ok === 1;
  } catch (err: unknown) {
    console.warn('SQLite health check failed:', err instanceof Error ? err.message : String(err));
    return false;
  } finally {
    if (db) {
      try {
        db.close();
      } catch {
        // Ignore close errors after health check completes
      }
    }
  }
}

async function createServer(): Promise<void> {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json());

  // Health endpoint matching the Django DRF contract: GET /api/health/
  const handleHealthCheck = (_req: Request, res: Response): void => {
    const timestamp = new Date().toISOString();
    const isConnected = checkSqliteConnection();

    if (isConnected) {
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
      error:
        'Database connection unavailable. Verify SQLite file permissions for backend/db.sqlite3 and run python manage.py migrate.',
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
