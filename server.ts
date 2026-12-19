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

const MILES_TO_KM = 1.609344;
const EARTH_RADIUS_KM = 6371.0088;
const ALLOWED_INTERVAL_MILES = new Set([10, 25, 50]);
const DUPLICATE_EPSILON_KM = 0.05;
const ETA_APPROXIMATION_NOTICE =
  'Estimated arrival times use proportional travel-time interpolation and may differ from actual arrival times due to traffic, stops, and road conditions.';
const MISSING_DEPARTURE_NOTICE =
  'Departure date and time are required to calculate estimated arrival times.';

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

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function decodeEncodedPolyline(encoded: string): Array<[number, number]> {
  if (typeof encoded !== 'string' || !encoded.trim()) {
    throw new Error('Encoded polyline must be a non-empty string.');
  }

  const coordinates: Array<[number, number]> = [];
  let index = 0;
  let lat = 0;
  let lng = 0;

  while (index < encoded.length) {
    let result = 0;
    let shift = 0;
    let byte = 0;
    do {
      if (index >= encoded.length) {
        throw new Error('Encoded polyline is truncated or malformed.');
      }
      byte = encoded.charCodeAt(index++) - 63;
      if (byte < 0 || byte > 63) {
        throw new Error('Encoded polyline contains invalid characters.');
      }
      result |= (byte & 0x1f) << shift;
      shift += 5;
      if (shift > 35) {
        throw new Error('Encoded polyline coordinate overflow.');
      }
    } while (byte >= 0x20);
    lat += result & 1 ? ~(result >> 1) : result >> 1;

    result = 0;
    shift = 0;
    do {
      if (index >= encoded.length) {
        throw new Error('Encoded polyline is truncated or malformed.');
      }
      byte = encoded.charCodeAt(index++) - 63;
      if (byte < 0 || byte > 63) {
        throw new Error('Encoded polyline contains invalid characters.');
      }
      result |= (byte & 0x1f) << shift;
      shift += 5;
      if (shift > 35) {
        throw new Error('Encoded polyline coordinate overflow.');
      }
    } while (byte >= 0x20);
    lng += result & 1 ? ~(result >> 1) : result >> 1;

    const decodedLat = lat / 1e5;
    const decodedLng = lng / 1e5;
    if (decodedLat < -90 || decodedLat > 90 || decodedLng < -180 || decodedLng > 180) {
      throw new Error('Decoded polyline coordinate is out of valid latitude/longitude bounds.');
    }
    coordinates.push([decodedLat, decodedLng]);
  }

  if (coordinates.length < 2) {
    throw new Error('Encoded polyline must contain at least two coordinates.');
  }

  return coordinates;
}

function haversineDistanceKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const phi1 = toRad(lat1);
  const phi2 = toRad(lat2);
  const dPhi = toRad(lat2 - lat1);
  const dLambda = toRad(lng2 - lng1);
  const sinPhi = Math.sin(dPhi / 2);
  const sinLambda = Math.sin(dLambda / 2);
  const a = Math.min(1, Math.max(0, sinPhi * sinPhi + Math.cos(phi1) * Math.cos(phi2) * sinLambda * sinLambda));
  return EARTH_RADIUS_KM * (2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

function formatOffsetIsoWithElapsed(baseIso: string, baseMs: number, elapsedSeconds: number): string {
  const targetMs = baseMs + elapsedSeconds * 1000;
  const offsetMatch = baseIso.match(/([+-])(\d{2}):(\d{2})$/);
  if (!offsetMatch) {
    return new Date(targetMs).toISOString();
  }
  const sign = offsetMatch[1] === '-' ? -1 : 1;
  const offsetMinutes = sign * (Number.parseInt(offsetMatch[2], 10) * 60 + Number.parseInt(offsetMatch[3], 10));
  const shifted = new Date(targetMs + offsetMinutes * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())}T${pad(shifted.getUTCHours())}:${pad(shifted.getUTCMinutes())}:${pad(shifted.getUTCSeconds())}${offsetMatch[0]}`;
}

function generateRouteCheckpoints(
  routeId: string,
  encodedPolyline: string,
  distanceMeters: number,
  durationSeconds: number,
  intervalMiles: number,
  departureIso: string | null,
  departureMs: number | null,
) {
  const coordinates = decodeEncodedPolyline(encodedPolyline);
  const intervalKm = intervalMiles * MILES_TO_KM;

  const cumulativeKm: number[] = [0];
  for (let i = 1; i < coordinates.length; i += 1) {
    const prev = coordinates[i - 1];
    const curr = coordinates[i];
    cumulativeKm.push(cumulativeKm[i - 1] + haversineDistanceKm(prev[0], prev[1], curr[0], curr[1]));
  }

  const totalPolylineKm = cumulativeKm[cumulativeKm.length - 1];
  if (totalPolylineKm <= 0) {
    throw new Error('Decoded route polyline has zero total length.');
  }

  const estimateEta = (distKm: number): string | null => {
    if (departureIso === null || departureMs === null) {
      return null;
    }
    const ratio = totalPolylineKm <= 0 ? 0 : Math.min(1, Math.max(0, distKm / totalPolylineKm));
    const elapsedSeconds = Math.round(durationSeconds * ratio);
    return formatOffsetIsoWithElapsed(departureIso, departureMs, elapsedSeconds);
  };

  const makeCheckpoint = (
    seq: number,
    lat: number,
    lng: number,
    distKm: number,
    distMiles: number,
    checkpointType: 'START' | 'INTERMEDIATE' | 'DESTINATION',
  ) => ({
    checkpoint_id: `${routeId}_cp_${String(seq).padStart(3, '0')}`,
    route_id: routeId,
    sequence_number: seq,
    latitude: roundTo(lat, 6),
    longitude: roundTo(lng, 6),
    distance_from_origin_miles: roundTo(distMiles, 2),
    distance_from_origin_km: roundTo(distKm, 2),
    checkpoint_type: checkpointType,
    estimated_arrival_time: estimateEta(distKm),
  });

  const checkpoints = [makeCheckpoint(1, coordinates[0][0], coordinates[0][1], 0, 0, 'START')];

  let nextStep = 1;
  let nextTargetKm = nextStep * intervalKm;
  let segIndex = 0;

  while (segIndex < coordinates.length - 1 && nextTargetKm < totalPolylineKm - DUPLICATE_EPSILON_KM) {
    const segStartKm = cumulativeKm[segIndex];
    const segEndKm = cumulativeKm[segIndex + 1];
    const segLenKm = segEndKm - segStartKm;
    if (segLenKm <= 0 || segEndKm < nextTargetKm) {
      segIndex += 1;
      continue;
    }

    const fraction = Math.min(1, Math.max(0, (nextTargetKm - segStartKm) / segLenKm));
    const p1 = coordinates[segIndex];
    const p2 = coordinates[segIndex + 1];
    const lat = p1[0] + (p2[0] - p1[0]) * fraction;
    const lng = p1[1] + (p2[1] - p1[1]) * fraction;

    checkpoints.push(
      makeCheckpoint(checkpoints.length + 1, lat, lng, nextTargetKm, nextStep * intervalMiles, 'INTERMEDIATE'),
    );
    nextStep += 1;
    nextTargetKm = nextStep * intervalKm;
  }

  const end = coordinates[coordinates.length - 1];
  const totalDistanceMiles = totalPolylineKm / MILES_TO_KM;
  checkpoints.push(
    makeCheckpoint(checkpoints.length + 1, end[0], end[1], totalPolylineKm, totalDistanceMiles, 'DESTINATION'),
  );

  return {
    route_id: routeId,
    interval_miles: intervalMiles,
    total_distance_miles: roundTo(totalDistanceMiles, 2),
    total_distance_km: roundTo(totalPolylineKm, 2),
    route_distance_meters: distanceMeters,
    duration_seconds: durationSeconds,
    checkpoint_count: checkpoints.length,
    checkpoints,
  };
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

  // Cloud preview handler for POST /api/checkpoints/generate/ (mirrors Django apps.checkpoints.views.GenerateCheckpointsView).
  const handleGenerateCheckpoints = (req: Request, res: Response): void => {
    const body = req.body as {
      routes?: unknown;
      interval_miles?: unknown;
      departure_datetime?: unknown;
    };

    const details: Record<string, string[]> = {};
    const intervalRaw = body?.interval_miles === undefined ? 25 : body.interval_miles;
    const intervalMiles = typeof intervalRaw === 'number' && Number.isInteger(intervalRaw) ? intervalRaw : NaN;
    if (!ALLOWED_INTERVAL_MILES.has(intervalMiles)) {
      details.interval_miles = ['Interval must be one of 10, 25, or 50 miles.'];
    }

    let departureIso: string | null = null;
    let departureMs: number | null = null;
    if (body?.departure_datetime !== undefined && body.departure_datetime !== null && body.departure_datetime !== '') {
      if (typeof body.departure_datetime !== 'string') {
        details.departure_datetime = ['Departure date/time must be a valid ISO-8601 string.'];
      } else {
        const parsedMs = Date.parse(body.departure_datetime);
        if (Number.isNaN(parsedMs)) {
          details.departure_datetime = ['Departure date/time is not a valid ISO-8601 date/time.'];
        } else {
          departureIso = body.departure_datetime.trim();
          departureMs = parsedMs;
        }
      }
    }

    const rawRoutes = Array.isArray(body?.routes) ? body.routes : null;
    if (!rawRoutes || rawRoutes.length === 0) {
      details.routes = ['At least one route is required.'];
    } else {
      const seenIds = new Set<string>();
      for (const item of rawRoutes) {
        if (!item || typeof item !== 'object') {
          details.routes = ['Each route must be an object.'];
          break;
        }
        const r = item as Record<string, unknown>;
        const routeId = typeof r.route_id === 'string' ? r.route_id.trim() : '';
        const polyline = typeof r.encoded_polyline === 'string' ? r.encoded_polyline.trim() : '';
        const dist = typeof r.distance_meters === 'number' ? r.distance_meters : NaN;
        const dur = typeof r.duration_seconds === 'number' ? r.duration_seconds : NaN;

        if (!routeId) {
          details.routes = ['Each route must include a non-empty route_id.'];
          break;
        }
        if (seenIds.has(routeId)) {
          details.routes = [`Duplicate route_id '${routeId}' is not allowed in the same request.`];
          break;
        }
        seenIds.add(routeId);
        if (!polyline) {
          details.routes = [`Route '${routeId}' must include a non-empty encoded_polyline.`];
          break;
        }
        if (!Number.isInteger(dist) || dist <= 0) {
          details.routes = [`Route '${routeId}' distance_meters must be a positive integer.`];
          break;
        }
        if (!Number.isInteger(dur) || dur <= 0) {
          details.routes = [`Route '${routeId}' duration_seconds must be a positive integer.`];
          break;
        }
      }
    }

    if (Object.keys(details).length > 0) {
      res.status(400).json({
        success: false,
        error: 'Invalid checkpoint generation request.',
        details,
        routes: [],
      });
      return;
    }

    try {
      const results = (rawRoutes as Array<Record<string, unknown>>).map((r) =>
        generateRouteCheckpoints(
          String(r.route_id).trim(),
          String(r.encoded_polyline).trim(),
          r.distance_meters as number,
          r.duration_seconds as number,
          intervalMiles,
          departureIso,
          departureMs,
        ),
      );

      res.status(200).json({
        success: true,
        interval_miles: intervalMiles,
        departure_time_provided: departureIso !== null,
        eta_notice: departureIso !== null ? ETA_APPROXIMATION_NOTICE : MISSING_DEPARTURE_NOTICE,
        routes: results,
      });
    } catch (err: unknown) {
      res.status(400).json({
        success: false,
        error: err instanceof Error ? err.message : 'Unable to generate checkpoints.',
        code: 'INVALID_POLYLINE',
        routes: [],
      });
    }
  };

  app.post('/api/checkpoints/generate', handleGenerateCheckpoints);
  app.post('/api/checkpoints/generate/', handleGenerateCheckpoints);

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
