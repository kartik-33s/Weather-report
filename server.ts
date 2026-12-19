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

const GOOGLE_ROUTES_ENDPOINT = 'https://routes.googleapis.com/directions/v2:computeRoutes';
const GOOGLE_ROUTES_TIMEOUT_MS = 12000;
const MAX_ROUTES = 3;
const GOOGLE_ROUTES_FIELD_MASK = [
  'routes.routeLabels',
  'routes.description',
  'routes.distanceMeters',
  'routes.duration',
  'routes.polyline.encodedPolyline',
  'routes.legs.distanceMeters',
  'routes.legs.duration',
  'routes.legs.startLocation',
  'routes.legs.endLocation',
].join(',');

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

interface GoogleLatLng {
  latitude?: number;
  longitude?: number;
}

interface GoogleLeg {
  startLocation?: { latLng?: GoogleLatLng };
  endLocation?: { latLng?: GoogleLatLng };
}

interface GoogleRoute {
  description?: string;
  distanceMeters?: number;
  duration?: string;
  routeLabels?: string[];
  polyline?: { encodedPolyline?: string };
  legs?: GoogleLeg[];
}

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

function parseDurationSeconds(durationValue: string | undefined): number {
  if (!durationValue) {
    return 0;
  }
  const parsed = Number.parseFloat(durationValue.trim().replace(/s$/, ''));
  return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : 0;
}

function formatDistanceText(distanceMeters: number): string {
  if (distanceMeters < 1000) {
    return `${distanceMeters} m`;
  }
  const kilometers = distanceMeters / 1000;
  if (kilometers >= 100) {
    return `${Math.round(kilometers)} km`;
  }
  return `${kilometers.toFixed(1)} km`;
}

function formatDurationText(durationSeconds: number): string {
  if (durationSeconds < 60) {
    return 'Less than 1 min';
  }
  const totalMinutes = Math.round(durationSeconds / 60);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) {
    return `${minutes} min`;
  }
  const hourLabel = hours === 1 ? 'hr' : 'hrs';
  if (minutes === 0) {
    return `${hours} ${hourLabel}`;
  }
  return `${hours} ${hourLabel} ${minutes} min`;
}

function extractLatLng(locationObj?: { latLng?: GoogleLatLng }): { lat: number; lng: number } | null {
  const lat = locationObj?.latLng?.latitude;
  const lng = locationObj?.latLng?.longitude;
  if (typeof lat === 'number' && typeof lng === 'number') {
    return { lat, lng };
  }
  return null;
}

function normalizeRoutes(rawRoutes: GoogleRoute[]) {
  return rawRoutes.slice(0, MAX_ROUTES).map((route, idx) => {
    const distanceMeters = Math.max(0, Math.round(route.distanceMeters ?? 0));
    const durationSeconds = parseDurationSeconds(route.duration);
    const legs = Array.isArray(route.legs) ? route.legs : [];
    const originLocation = legs.length > 0 ? extractLatLng(legs[0]?.startLocation) : null;
    const destinationLocation =
      legs.length > 0 ? extractLatLng(legs[legs.length - 1]?.endLocation) : null;
    const description = (route.description ?? '').trim();

    return {
      route_id: `route_${idx + 1}`,
      distance_meters: distanceMeters,
      duration_seconds: durationSeconds,
      distance_text: formatDistanceText(distanceMeters),
      duration_text: formatDurationText(durationSeconds),
      encoded_polyline: route.polyline?.encodedPolyline ?? '',
      summary: description || `Route option ${idx + 1}`,
      route_labels: Array.isArray(route.routeLabels) ? route.routeLabels.map(String) : [],
      origin_location: originLocation,
      destination_location: destinationLocation,
    };
  });
}

async function createServer(): Promise<void> {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json());

  // Phase 1 health endpoint matching the Django DRF contract: GET /api/health/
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

  // Cloud preview proxy for POST /api/routes/ (mirrors Django apps.routes.views.RoutesView).
  // In local Windows development, Django handles POST /api/routes/ on port 8000.
  const handleComputeRoutes = async (req: Request, res: Response): Promise<void> => {
    const rawOrigin = typeof req.body?.origin === 'string' ? req.body.origin.trim() : '';
    const rawDestination =
      typeof req.body?.destination === 'string' ? req.body.destination.trim() : '';

    const details: Record<string, string[]> = {};
    if (rawOrigin.length < 2 || rawOrigin.length > 256) {
      details.origin = [rawOrigin ? 'Origin must be between 2 and 256 characters.' : 'Origin is required.'];
    }
    if (rawDestination.length < 2 || rawDestination.length > 256) {
      details.destination = [
        rawDestination ? 'Destination must be between 2 and 256 characters.' : 'Destination is required.',
      ];
    }
    if (Object.keys(details).length === 0 && rawOrigin.toLowerCase() === rawDestination.toLowerCase()) {
      details.destination = ['Destination must be different from the origin.'];
    }

    if (Object.keys(details).length > 0) {
      res.status(400).json({
        success: false,
        error: 'Invalid route request.',
        details,
        routes: [],
      });
      return;
    }

    const apiKey =
      process.env.GOOGLE_MAPS_API_KEY?.trim() || process.env.VITE_GOOGLE_MAPS_API_KEY?.trim() || '';

    if (!apiKey) {
      res.status(503).json({
        success: false,
        error: 'GOOGLE_MAPS_API_KEY is not configured on the backend server.',
        code: 'API_KEY_MISSING',
        routes: [],
      });
      return;
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), GOOGLE_ROUTES_TIMEOUT_MS);

    try {
      const upstream = await fetch(GOOGLE_ROUTES_ENDPOINT, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': apiKey,
          'X-Goog-FieldMask': GOOGLE_ROUTES_FIELD_MASK,
          'X-Goog-Maps-Solution-ID': 'gmp_mcp_codeassist_v1_aistudio',
        },
        body: JSON.stringify({
          origin: { address: rawOrigin },
          destination: { address: rawDestination },
          travelMode: 'DRIVE',
          routingPreference: 'TRAFFIC_AWARE',
          computeAlternativeRoutes: true,
          units: 'METRIC',
        }),
      });

      if (!upstream.ok) {
        let providerStatus = '';
        try {
          const errJson = (await upstream.json()) as { error?: { status?: string } };
          providerStatus = errJson?.error?.status ?? '';
        } catch {
          providerStatus = '';
        }

        console.warn(`Google Routes API returned HTTP ${upstream.status} (${providerStatus || 'UNKNOWN'})`);

        if (upstream.status === 429 || providerStatus === 'RESOURCE_EXHAUSTED') {
          res.status(429).json({
            success: false,
            error: 'Google Routes API quota limit reached. Please wait and try again.',
            code: 'RESOURCE_EXHAUSTED',
            routes: [],
          });
          return;
        }
        if (upstream.status === 403 || providerStatus === 'PERMISSION_DENIED') {
          res.status(403).json({
            success: false,
            error:
              'Google Routes API access denied. Verify Routes API is enabled and key restrictions allow server requests.',
            code: 'PERMISSION_DENIED',
            routes: [],
          });
          return;
        }
        if (upstream.status === 400 || providerStatus === 'INVALID_ARGUMENT') {
          res.status(400).json({
            success: false,
            error: 'Invalid origin or destination supplied. Check both locations and try again.',
            code: 'INVALID_ARGUMENT',
            routes: [],
          });
          return;
        }

        res.status(502).json({
          success: false,
          error: 'Google Routes API is temporarily unavailable. Please try again shortly.',
          code: 'UPSTREAM_ERROR',
          routes: [],
        });
        return;
      }

      const data = (await upstream.json()) as { routes?: GoogleRoute[] };
      const routes = Array.isArray(data.routes) ? normalizeRoutes(data.routes) : [];

      res.status(200).json({
        success: true,
        routes,
        notice:
          'Routes use Google Routes API standard DRIVE mode and are not validated for commercial truck height, width, weight, axle, or restricted-road limits.',
      });
    } catch (err: unknown) {
      if (err instanceof Error && err.name === 'AbortError') {
        res.status(504).json({
          success: false,
          error: 'Route calculation timed out. Please try again.',
          code: 'TIMEOUT',
          routes: [],
        });
        return;
      }
      console.warn('Google Routes API network error:', err instanceof Error ? err.message : String(err));
      res.status(503).json({
        success: false,
        error: 'Unable to reach Google Routes API. Check server network connectivity.',
        code: 'SERVICE_UNAVAILABLE',
        routes: [],
      });
    } finally {
      clearTimeout(timeoutId);
    }
  };

  app.post('/api/routes', handleComputeRoutes);
  app.post('/api/routes/', handleComputeRoutes);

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
