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

const parseClampedInt = (raw: string | undefined, fallback: number, min: number, max: number): number => {
  const parsed = Number.parseInt((raw ?? '').trim(), 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, parsed));
};

const WEATHERAPI_BASE_URL = (process.env.WEATHERAPI_BASE_URL ?? 'https://api.weatherapi.com/v1').replace(/\/+$/, '');
const WEATHERAPI_TIMEOUT_MS = parseClampedInt(process.env.WEATHERAPI_TIMEOUT_SECONDS, 10, 3, 30) * 1000;
const WEATHERAPI_CACHE_TTL_MS = parseClampedInt(process.env.WEATHERAPI_CACHE_TTL_SECONDS, 1800, 0, 86400) * 1000;
const WEATHERAPI_MAX_FORECAST_DAYS = parseClampedInt(process.env.WEATHERAPI_MAX_FORECAST_DAYS, 14, 1, 14);
const WEATHERAPI_GRID_PRECISION = parseClampedInt(process.env.WEATHERAPI_GRID_PRECISION, 1, 0, 3);
const WEATHERAPI_MAX_WORKERS = parseClampedInt(process.env.WEATHERAPI_MAX_WORKERS, 6, 1, 10);
const WEATHERAPI_MAX_RETRIES = parseClampedInt(process.env.WEATHERAPI_MAX_RETRIES, 1, 0, 2);

interface WeatherCacheEntry {
  expiresAt: number;
  payload: Record<string, unknown>;
}
const weatherCache = new Map<string, WeatherCacheEntry>();
const weatherInflight = new Map<string, Promise<Record<string, unknown>>>();

class WeatherUpstreamError extends Error {
  readonly code: string;
  readonly httpStatus: number;
  readonly isFatal: boolean;
  readonly isConfigError: boolean;
  readonly isTransient: boolean;

  constructor(
    message: string,
    options: { code: string; httpStatus: number; isFatal?: boolean; isConfigError?: boolean; isTransient?: boolean },
  ) {
    super(message);
    this.name = 'WeatherUpstreamError';
    this.code = options.code;
    this.httpStatus = options.httpStatus;
    this.isFatal = Boolean(options.isFatal);
    this.isConfigError = Boolean(options.isConfigError);
    this.isTransient = Boolean(options.isTransient);
  }
}

const weatherGridCell = (lat: number, lng: number): string =>
  `p${WEATHERAPI_GRID_PRECISION}:${lat.toFixed(WEATHERAPI_GRID_PRECISION)}:${lng.toFixed(WEATHERAPI_GRID_PRECISION)}`;

const lookupCachedCellPayload = (
  cell: string,
  minDays: number,
  localCache: Map<string, Record<string, unknown>>,
): Record<string, unknown> | undefined => {
  const now = Date.now();
  for (let candidate = minDays; candidate <= 14; candidate += 1) {
    const key = `${cell}:d${candidate}`;
    const local = localCache.get(key);
    if (local) return local;
    const cached = weatherCache.get(key);
    if (cached && cached.expiresAt > now) {
      localCache.set(key, cached.payload);
      return cached.payload;
    }
  }
  return undefined;
};

const fetchWeatherCellWithRetry = async (
  apiKey: string,
  lat: number,
  lng: number,
  reqDays: number,
): Promise<Record<string, unknown>> => {
  const url = new URL(`${WEATHERAPI_BASE_URL}/forecast.json`);
  url.searchParams.set('key', apiKey);
  url.searchParams.set('q', `${lat.toFixed(4)},${lng.toFixed(4)}`);
  url.searchParams.set('days', String(reqDays));
  url.searchParams.set('aqi', 'no');
  url.searchParams.set('alerts', 'no');

  let lastErr: WeatherUpstreamError | null = null;
  for (let attempt = 0; attempt <= WEATHERAPI_MAX_RETRIES; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), WEATHERAPI_TIMEOUT_MS);
    try {
      const upstream = await fetch(url.toString(), { signal: controller.signal });
      if (!upstream.ok) {
        let providerCode: number | undefined;
        try {
          const errJson = (await upstream.json()) as { error?: { code?: number } };
          providerCode = errJson?.error?.code;
        } catch {
          providerCode = undefined;
        }
        console.warn(`WeatherAPI returned HTTP ${upstream.status} (code=${providerCode ?? 'UNKNOWN'})`);
        if (providerCode === 1002 || providerCode === 2006 || upstream.status === 401) {
          throw new WeatherUpstreamError('WeatherAPI key is invalid or unauthorized. Verify WEATHERAPI_KEY.', {
            code: 'INVALID_API_KEY',
            httpStatus: 502,
            isFatal: true,
            isConfigError: true,
          });
        }
        if (providerCode === 2007 || upstream.status === 429) {
          throw new WeatherUpstreamError(
            'WeatherAPI rate limit or monthly quota exceeded. Please try again later.',
            { code: 'RATE_LIMITED', httpStatus: 429, isFatal: true },
          );
        }
        if (providerCode === 2008 || providerCode === 2009 || upstream.status === 403) {
          throw new WeatherUpstreamError('WeatherAPI access denied for this key or subscription plan.', {
            code: 'ACCESS_DENIED',
            httpStatus: 502,
            isFatal: true,
            isConfigError: true,
          });
        }
        const isTransient = upstream.status === 502 || upstream.status === 503 || upstream.status === 504;
        const err = new WeatherUpstreamError('WeatherAPI is temporarily unavailable for this checkpoint.', {
          code: 'UPSTREAM_ERROR',
          httpStatus: 502,
          isTransient,
        });
        if (isTransient && attempt < WEATHERAPI_MAX_RETRIES) {
          lastErr = err;
          await new Promise((r) => setTimeout(r, 250 * (attempt + 1)));
          continue;
        }
        throw err;
      }
      return (await upstream.json()) as Record<string, unknown>;
    } catch (err: unknown) {
      if (err instanceof WeatherUpstreamError) {
        if (err.isFatal || !err.isTransient || attempt >= WEATHERAPI_MAX_RETRIES) {
          throw err;
        }
        lastErr = err;
        await new Promise((r) => setTimeout(r, 250 * (attempt + 1)));
        continue;
      }
      const isTimeout = err instanceof Error && err.name === 'AbortError';
      const mapped = new WeatherUpstreamError(
        isTimeout
          ? 'WeatherAPI request timed out for this checkpoint.'
          : 'Unable to reach WeatherAPI for this checkpoint.',
        {
          code: isTimeout ? 'TIMEOUT' : 'NETWORK_ERROR',
          httpStatus: isTimeout ? 504 : 503,
          isTransient: true,
        },
      );
      if (attempt < WEATHERAPI_MAX_RETRIES) {
        lastErr = mapped;
        await new Promise((r) => setTimeout(r, 250 * (attempt + 1)));
        continue;
      }
      throw mapped;
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr ?? new WeatherUpstreamError('Unable to reach WeatherAPI for this checkpoint.', { code: 'NETWORK_ERROR', httpStatus: 503 });
};

const resolveWeatherCellsConcurrently = async (
  apiKey: string,
  tasks: Map<string, { lat: number; lng: number; reqDays: number }>,
  localCache: Map<string, Record<string, unknown>>,
): Promise<{
  payloads: Map<string, Record<string, unknown>>;
  errors: Map<string, WeatherUpstreamError>;
  cacheHits: number;
  upstreamCalls: number;
  fatalError: WeatherUpstreamError | null;
}> => {
  const payloads = new Map<string, Record<string, unknown>>();
  const errors = new Map<string, WeatherUpstreamError>();
  const missing: Array<{ cell: string; lat: number; lng: number; reqDays: number }> = [];
  let cacheHits = 0;
  let upstreamCalls = 0;

  for (const [cell, task] of tasks.entries()) {
    const cached = lookupCachedCellPayload(cell, task.reqDays, localCache);
    if (cached) {
      payloads.set(cell, cached);
      cacheHits += 1;
    } else {
      missing.push({ cell, ...task });
    }
  }

  let fatalError: WeatherUpstreamError | null = null;
  let nextIndex = 0;
  const workerCount = Math.min(WEATHERAPI_MAX_WORKERS, missing.length);

  const worker = async (): Promise<void> => {
    while (nextIndex < missing.length && !fatalError) {
      const current = missing[nextIndex];
      nextIndex += 1;
      const cacheKey = `${current.cell}:d${current.reqDays}`;
      const existingInflight = weatherInflight.get(cacheKey);
      try {
        if (existingInflight) {
          const shared = await existingInflight;
          localCache.set(cacheKey, shared);
          payloads.set(current.cell, shared);
          cacheHits += 1;
          continue;
        }
        const promise = fetchWeatherCellWithRetry(apiKey, current.lat, current.lng, current.reqDays);
        weatherInflight.set(cacheKey, promise);
        try {
          const data = await promise;
          localCache.set(cacheKey, data);
          if (WEATHERAPI_CACHE_TTL_MS > 0) {
            weatherCache.set(cacheKey, { expiresAt: Date.now() + WEATHERAPI_CACHE_TTL_MS, payload: data });
          }
          payloads.set(current.cell, data);
          upstreamCalls += 1;
        } finally {
          weatherInflight.delete(cacheKey);
        }
      } catch (err: unknown) {
        if (err instanceof WeatherUpstreamError) {
          if (err.isFatal) {
            if (!fatalError) fatalError = err;
            return;
          }
          errors.set(current.cell, err);
        } else {
          errors.set(
            current.cell,
            new WeatherUpstreamError('Unable to reach WeatherAPI for this checkpoint.', {
              code: 'NETWORK_ERROR',
              httpStatus: 503,
            }),
          );
        }
      }
    }
  };

  if (workerCount > 0) {
    await Promise.all(Array.from({ length: workerCount }, () => worker()));
  }

  return { payloads, errors, cacheHits, upstreamCalls, fatalError };
};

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
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'geolocation=()');
    next();
  });
  app.use(express.json({ limit: '1mb' }));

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
    const originPlaceId =
      typeof req.body?.origin_place_id === 'string' ? req.body.origin_place_id.trim() : '';
    const destinationPlaceId =
      typeof req.body?.destination_place_id === 'string' ? req.body.destination_place_id.trim() : '';

    const parseCoord = (
      raw: unknown,
    ): { ok: true; value: { lat: number; lng: number } | null } | { ok: false; error: string } => {
      if (raw === undefined || raw === null) {
        return { ok: true, value: null };
      }
      if (typeof raw !== 'object' || Array.isArray(raw)) {
        return { ok: false, error: 'Coordinates must be an object with lat and lng numbers.' };
      }
      const obj = raw as Record<string, unknown>;
      const lat = typeof obj.lat === 'number' ? obj.lat : Number(obj.lat);
      const lng = typeof obj.lng === 'number' ? obj.lng : Number(obj.lng);
      if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
        return { ok: false, error: 'Latitude must be a number between -90 and 90.' };
      }
      if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
        return { ok: false, error: 'Longitude must be a number between -180 and 180.' };
      }
      return { ok: true, value: { lat, lng } };
    };

    const details: Record<string, string[]> = {};
    if (rawOrigin.length < 2 || rawOrigin.length > 256) {
      details.origin = [rawOrigin ? 'Origin must be between 2 and 256 characters.' : 'Origin is required.'];
    }
    if (rawDestination.length < 2 || rawDestination.length > 256) {
      details.destination = [
        rawDestination ? 'Destination must be between 2 and 256 characters.' : 'Destination is required.',
      ];
    }

    const parsedOriginLoc = parseCoord(req.body?.origin_location);
    if (!parsedOriginLoc.ok) {
      details.origin_location = [parsedOriginLoc.error];
    }
    const parsedDestinationLoc = parseCoord(req.body?.destination_location);
    if (!parsedDestinationLoc.ok) {
      details.destination_location = [parsedDestinationLoc.error];
    }

    if (Object.keys(details).length === 0) {
      const originLoc = parsedOriginLoc.ok ? parsedOriginLoc.value : null;
      const destLoc = parsedDestinationLoc.ok ? parsedDestinationLoc.value : null;
      const samePlaceId = Boolean(originPlaceId && destinationPlaceId && originPlaceId === destinationPlaceId);
      const sameCoords = Boolean(
        originLoc &&
          destLoc &&
          Math.abs(originLoc.lat - destLoc.lat) < 1e-6 &&
          Math.abs(originLoc.lng - destLoc.lng) < 1e-6,
      );
      const hasDistinctPlaceIds = Boolean(
        originPlaceId && destinationPlaceId && originPlaceId !== destinationPlaceId,
      );
      const hasDistinctCoords = Boolean(originLoc && destLoc && !sameCoords);
      const sameAddress =
        rawOrigin.toLowerCase() === rawDestination.toLowerCase() &&
        !hasDistinctPlaceIds &&
        !hasDistinctCoords;

      if (samePlaceId || sameCoords || sameAddress) {
        details.destination = ['Destination must be different from the origin.'];
      }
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

    const originWaypoint =
      parsedOriginLoc.ok && parsedOriginLoc.value
        ? {
            location: {
              latLng: {
                latitude: parsedOriginLoc.value.lat,
                longitude: parsedOriginLoc.value.lng,
              },
            },
          }
        : { address: rawOrigin };
    const destinationWaypoint =
      parsedDestinationLoc.ok && parsedDestinationLoc.value
        ? {
            location: {
              latLng: {
                latitude: parsedDestinationLoc.value.lat,
                longitude: parsedDestinationLoc.value.lng,
              },
            },
          }
        : { address: rawDestination };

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
          origin: originWaypoint,
          destination: destinationWaypoint,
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

  // Cloud preview handler for POST /api/weather/route/ (mirrors Django apps.weather.views.RouteWeatherView).
  const formatEpochInOffset = (epochSeconds: number, referenceIso: string): string => {
    const offsetMatch = referenceIso.match(/([+-])(\d{2}):(\d{2})$/);
    if (!offsetMatch) {
      return new Date(epochSeconds * 1000).toISOString().replace(/\.000Z$/, '+00:00');
    }
    const sign = offsetMatch[1] === '-' ? -1 : 1;
    const offsetMinutes =
      sign * (Number.parseInt(offsetMatch[2], 10) * 60 + Number.parseInt(offsetMatch[3], 10));
    const shifted = new Date(epochSeconds * 1000 + offsetMinutes * 60 * 1000);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())}T${pad(shifted.getUTCHours())}:${pad(shifted.getUTCMinutes())}:${pad(shifted.getUTCSeconds())}${offsetMatch[0]}`;
  };

  const safeNum = (v: unknown): number | null =>
    typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 100) / 100 : null;
  const safeInt = (v: unknown): number | null =>
    typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : null;

  const handleRouteWeather = async (req: Request, res: Response): Promise<void> => {
    const body = req.body as { route_id?: unknown; checkpoints?: unknown };
    const routeId = typeof body?.route_id === 'string' ? body.route_id.trim() : '';
    const rawCheckpoints = Array.isArray(body?.checkpoints) ? body.checkpoints : null;

    if (!routeId || !rawCheckpoints || rawCheckpoints.length === 0 || rawCheckpoints.length > 200) {
      res.status(400).json({
        success: false,
        error: 'Invalid weather request. Provide route_id and 1–200 checkpoints.',
        checkpoints: [],
      });
      return;
    }

    const parsedCheckpoints: Array<{
      checkpoint_id: string;
      latitude: number;
      longitude: number;
      distance_from_start_miles: number;
      estimated_arrival_time: string | null;
      arrival_ms: number | null;
    }> = [];
    const seenIds = new Set<string>();

    for (const item of rawCheckpoints) {
      if (!item || typeof item !== 'object') {
        res.status(400).json({ success: false, error: 'Each checkpoint must be an object.', checkpoints: [] });
        return;
      }
      const c = item as Record<string, unknown>;
      const cpId = typeof c.checkpoint_id === 'string' ? c.checkpoint_id.trim() : '';
      const lat = typeof c.latitude === 'number' ? c.latitude : NaN;
      const lng = typeof c.longitude === 'number' ? c.longitude : NaN;
      const distRaw =
        c.distance_from_start_miles !== undefined ? c.distance_from_start_miles : c.distance_from_origin_miles;
      const dist = typeof distRaw === 'number' ? distRaw : NaN;
      const etaRaw = c.estimated_arrival_time;

      if (!cpId || seenIds.has(cpId) || !Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180 || !Number.isFinite(dist) || dist < 0) {
        res.status(400).json({ success: false, error: 'Invalid checkpoint fields supplied.', checkpoints: [] });
        return;
      }
      seenIds.add(cpId);

      let etaStr: string | null = null;
      let arrivalMs: number | null = null;
      if (etaRaw !== undefined && etaRaw !== null && etaRaw !== '') {
        if (typeof etaRaw !== 'string' || !/(Z|z|[+-]\d{2}:\d{2})$/.test(etaRaw.trim())) {
          res.status(400).json({
            success: false,
            error: 'estimated_arrival_time must be an ISO-8601 timestamp with timezone offset.',
            checkpoints: [],
          });
          return;
        }
        const ms = Date.parse(etaRaw.trim());
        if (Number.isNaN(ms)) {
          res.status(400).json({ success: false, error: 'Invalid estimated_arrival_time.', checkpoints: [] });
          return;
        }
        etaStr = etaRaw.trim();
        arrivalMs = ms;
      }

      parsedCheckpoints.push({
        checkpoint_id: cpId,
        latitude: lat,
        longitude: lng,
        distance_from_start_miles: dist,
        estimated_arrival_time: etaStr,
        arrival_ms: arrivalMs,
      });
    }

    const apiKey = (process.env.WEATHERAPI_KEY ?? '').trim();
    if (!apiKey) {
      res.status(503).json({
        success: false,
        route_id: routeId,
        error: 'Weather integration is not configured. Set WEATHERAPI_KEY in backend/.env (or preview secrets).',
        code: 'API_KEY_MISSING',
        weather_status: 'configuration_error',
        checkpoints: [],
      });
      return;
    }

    const nowMs = Date.now();
    const nowUtcDay = Math.floor(nowMs / 86400000);
    const localCache = new Map<string, Record<string, unknown>>();
    const cellTasks = new Map<string, { lat: number; lng: number; reqDays: number }>();

    const plans = parsedCheckpoints.map((cp) => {
      if (cp.arrival_ms === null) {
        return { cp, daysNeeded: null as number | null, reason: null as string | null };
      }
      if (cp.arrival_ms < nowMs - 3600000) {
        return {
          cp,
          daysNeeded: null,
          reason: 'Forecast is not available because the estimated arrival time is in the past.',
        };
      }
      const targetDay = Math.floor(cp.arrival_ms / 86400000);
      const dayDelta = Math.max(0, targetDay - nowUtcDay);
      if (dayDelta >= WEATHERAPI_MAX_FORECAST_DAYS) {
        return {
          cp,
          daysNeeded: null,
          reason: `Forecast is not available beyond the configured ${WEATHERAPI_MAX_FORECAST_DAYS}-day forecast horizon.`,
        };
      }
      const days = Math.max(1, Math.min(14, dayDelta + 1));
      const cell = weatherGridCell(cp.latitude, cp.longitude);
      const existing = cellTasks.get(cell);
      if (!existing) {
        cellTasks.set(cell, { lat: cp.latitude, lng: cp.longitude, reqDays: days });
      } else if (days > existing.reqDays) {
        existing.reqDays = days;
      }
      return { cp, daysNeeded: days, reason: null };
    });

    const resolved = await resolveWeatherCellsConcurrently(apiKey, cellTasks, localCache);
    if (resolved.fatalError) {
      res.status(resolved.fatalError.httpStatus).json({
        success: false,
        route_id: routeId,
        error: resolved.fatalError.message,
        code: resolved.fatalError.code,
        weather_status: resolved.fatalError.isConfigError ? 'configuration_error' : 'api_error',
        checkpoints: [],
      });
      return;
    }

    const results: Array<Record<string, unknown>> = [];

    for (const { cp, daysNeeded, reason } of plans) {
      const base = {
        checkpoint_id: cp.checkpoint_id,
        latitude: cp.latitude,
        longitude: cp.longitude,
        distance_from_start_miles: cp.distance_from_start_miles,
        estimated_arrival_time: cp.estimated_arrival_time,
      };

      if (cp.arrival_ms === null || cp.estimated_arrival_time === null) {
        results.push({
          ...base,
          weather_status: 'arrival_time_missing',
          weather: null,
          message: 'Departure date and time are required to fetch arrival-time weather.',
        });
        continue;
      }

      if (daysNeeded === null) {
        results.push({
          ...base,
          weather_status: 'forecast_unavailable',
          weather: null,
          message: reason ?? 'Forecast is not available for the requested arrival time.',
        });
        continue;
      }

      const cell = weatherGridCell(cp.latitude, cp.longitude);
      const cellErr = resolved.errors.get(cell);
      if (cellErr) {
        results.push({
          ...base,
          weather_status: 'api_error',
          weather: null,
          message: cellErr.message,
        });
        continue;
      }

      const payload = resolved.payloads.get(cell);
      if (!payload) {
        results.push({
          ...base,
          weather_status: 'api_error',
          weather: null,
          message: 'Unable to reach WeatherAPI for this checkpoint.',
        });
        continue;
      }

      const forecastObj = payload.forecast as { forecastday?: Array<{ hour?: Array<Record<string, unknown>> }> } | undefined;
      const targetEpoch = Math.floor(cp.arrival_ms / 1000);
      let bestHour: Record<string, unknown> | null = null;
      let bestDelta = Infinity;
      for (const day of forecastObj?.forecastday ?? []) {
        for (const hr of day.hour ?? []) {
          const ep = typeof hr.time_epoch === 'number' ? hr.time_epoch : NaN;
          if (!Number.isFinite(ep)) continue;
          const delta = Math.abs(ep - targetEpoch);
          if (delta < bestDelta) {
            bestDelta = delta;
            bestHour = hr;
          }
        }
      }

      if (!bestHour || bestDelta > 3600) {
        results.push({
          ...base,
          weather_status: 'forecast_unavailable',
          weather: null,
          message: 'WeatherAPI did not return a forecast entry matching the estimated arrival time.',
        });
        continue;
      }

      const condition = (bestHour.condition as Record<string, unknown> | undefined) ?? {};
      const rawIcon = typeof condition.icon === 'string' ? condition.icon.trim() : '';
      const iconUrl = rawIcon ? (rawIcon.startsWith('//') ? `https:${rawIcon}` : rawIcon) : null;
      const isDayVal = bestHour.is_day;
      const epochVal = typeof bestHour.time_epoch === 'number' ? bestHour.time_epoch : null;

      results.push({
        ...base,
        weather_status: 'available',
        weather: {
          temperature_c: safeNum(bestHour.temp_c),
          feelslike_c: safeNum(bestHour.feelslike_c),
          wind_mph: safeNum(bestHour.wind_mph),
          wind_kph: safeNum(bestHour.wind_kph),
          wind_degree: safeInt(bestHour.wind_degree),
          wind_dir: typeof bestHour.wind_dir === 'string' ? bestHour.wind_dir.trim() || null : null,
          precip_mm: safeNum(bestHour.precip_mm),
          precip_in: safeNum(bestHour.precip_in),
          snow_cm: safeNum(bestHour.snow_cm),
          chance_of_rain: safeInt(bestHour.chance_of_rain),
          chance_of_snow: safeInt(bestHour.chance_of_snow),
          humidity: safeInt(bestHour.humidity),
          cloud: safeInt(bestHour.cloud),
          vis_km: safeNum(bestHour.vis_km),
          gust_mph: safeNum(bestHour.gust_mph),
          condition_text: typeof condition.text === 'string' ? condition.text.trim() || null : null,
          condition_icon: iconUrl,
          is_day: typeof isDayVal === 'number' ? isDayVal === 1 : typeof isDayVal === 'boolean' ? isDayVal : null,
          weather_time: epochVal !== null ? formatEpochInOffset(epochVal, cp.estimated_arrival_time) : null,
        },
        message: null,
      });
    }

    const availableWeather = results
      .filter((r) => r.weather_status === 'available' && r.weather && typeof r.weather === 'object')
      .map((r) => r.weather as Record<string, unknown>);
    const windMphVals = availableWeather.map((w) => w.wind_mph).filter((v): v is number => typeof v === 'number');
    const windKphVals = availableWeather.map((w) => w.wind_kph).filter((v): v is number => typeof v === 'number');
    const precipVals = availableWeather.map((w) => w.precip_mm).filter((v): v is number => typeof v === 'number');
    const snowVals = availableWeather.map((w) => w.snow_cm).filter((v): v is number => typeof v === 'number');
    const condCounts = new Map<string, number>();
    for (const w of availableWeather) {
      if (typeof w.condition_text === 'string' && w.condition_text) {
        condCounts.set(w.condition_text, (condCounts.get(w.condition_text) ?? 0) + 1);
      }
    }
    const topCond = [...condCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];

    res.status(200).json({
      success: true,
      route_id: routeId,
      weather_summary: {
        total_checkpoints: results.length,
        available: availableWeather.length,
        unavailable: results.length - availableWeather.length,
        max_wind_mph: windMphVals.length ? Math.max(...windMphVals) : null,
        max_wind_kph: windKphVals.length ? Math.max(...windKphVals) : null,
        max_precip_mm: precipVals.length ? Math.max(...precipVals) : null,
        max_snow_cm: snowVals.length ? Math.max(...snowVals) : null,
        overview:
          availableWeather.length === 0
            ? 'Weather data is currently unavailable for this route.'
            : topCond
              ? `Mostly ${topCond.toLowerCase()} across ${availableWeather.length} of ${results.length} checkpoints.`
              : `Weather retrieved for ${availableWeather.length} of ${results.length} checkpoints.`,
      },
      checkpoints: results,
    });
  };

  app.post('/api/weather/route', handleRouteWeather);
  app.post('/api/weather/route/', handleRouteWeather);

  // Cloud preview handler for POST /api/weather/route-forecast/ (mirrors Django RouteForecastView).

  const handleRouteForecast = async (req: Request, res: Response): Promise<void> => {
    const body = req.body as {
      route_id?: unknown;
      departure_datetime?: unknown;
      forecast_offset_hours?: unknown;
      checkpoints?: unknown;
    };

    const routeId = typeof body?.route_id === 'string' ? body.route_id.trim() : '';
    const rawDep = typeof body?.departure_datetime === 'string' ? body.departure_datetime.trim() : '';
    const rawOffset = body?.forecast_offset_hours;
    const rawCheckpoints = Array.isArray(body?.checkpoints) ? body.checkpoints : null;

    if (!routeId || !rawCheckpoints || rawCheckpoints.length === 0 || rawCheckpoints.length > 200) {
      res.status(400).json({
        success: false,
        error: 'Invalid route forecast request. Provide route_id and 1–200 checkpoints.',
        checkpoints: [],
      });
      return;
    }

    if (!rawDep || !/(Z|z|[+-]\d{2}:\d{2})$/.test(rawDep)) {
      res.status(400).json({
        success: false,
        error: 'departure_datetime must be a valid ISO-8601 timestamp with timezone offset.',
        checkpoints: [],
      });
      return;
    }
    const departureMs = Date.parse(rawDep);
    if (Number.isNaN(departureMs)) {
      res.status(400).json({
        success: false,
        error: 'departure_datetime is not a valid date/time.',
        checkpoints: [],
      });
      return;
    }

    if (
      typeof rawOffset !== 'number' ||
      !Number.isInteger(rawOffset) ||
      rawOffset < 0 ||
      rawOffset > 48
    ) {
      res.status(400).json({
        success: false,
        error: 'forecast_offset_hours must be a whole integer between 0 and 48.',
        checkpoints: [],
      });
      return;
    }

    const parsedCheckpoints: Array<{
      checkpoint_id: string;
      latitude: number;
      longitude: number;
      distance_from_start_miles: number;
      estimated_arrival_time: string | null;
    }> = [];
    const seenIds = new Set<string>();

    for (const item of rawCheckpoints) {
      if (!item || typeof item !== 'object') {
        res.status(400).json({ success: false, error: 'Each checkpoint must be an object.', checkpoints: [] });
        return;
      }
      const c = item as Record<string, unknown>;
      const cpId = typeof c.checkpoint_id === 'string' ? c.checkpoint_id.trim() : '';
      const lat = typeof c.latitude === 'number' ? c.latitude : NaN;
      const lng = typeof c.longitude === 'number' ? c.longitude : NaN;
      const distRaw =
        c.distance_from_start_miles !== undefined ? c.distance_from_start_miles : c.distance_from_origin_miles;
      const dist = typeof distRaw === 'number' ? distRaw : NaN;
      const etaRaw = c.estimated_arrival_time;

      if (
        !cpId ||
        seenIds.has(cpId) ||
        !Number.isFinite(lat) ||
        lat < -90 ||
        lat > 90 ||
        !Number.isFinite(lng) ||
        lng < -180 ||
        lng > 180 ||
        !Number.isFinite(dist) ||
        dist < 0
      ) {
        res.status(400).json({ success: false, error: 'Invalid checkpoint fields supplied.', checkpoints: [] });
        return;
      }
      seenIds.add(cpId);

      let etaStr: string | null = null;
      if (etaRaw !== undefined && etaRaw !== null && etaRaw !== '') {
        if (typeof etaRaw !== 'string' || Number.isNaN(Date.parse(etaRaw.trim()))) {
          res.status(400).json({ success: false, error: 'Invalid estimated_arrival_time.', checkpoints: [] });
          return;
        }
        etaStr = etaRaw.trim();
      }

      parsedCheckpoints.push({
        checkpoint_id: cpId,
        latitude: lat,
        longitude: lng,
        distance_from_start_miles: dist,
        estimated_arrival_time: etaStr,
      });
    }

    const apiKey = (process.env.WEATHERAPI_KEY ?? '').trim();
    if (!apiKey) {
      res.status(503).json({
        success: false,
        route_id: routeId,
        error: 'Weather integration is not configured. Set WEATHERAPI_KEY in backend/.env (or preview secrets).',
        code: 'API_KEY_MISSING',
        weather_status: 'configuration_error',
        checkpoints: [],
      });
      return;
    }

    const forecastTargetMs = departureMs + rawOffset * 3600000;
    const forecastTargetEpoch = Math.floor(forecastTargetMs / 1000);
    const forecastTargetIso = formatEpochInOffset(forecastTargetEpoch, rawDep);

    const nowMs = Date.now();
    const nowUtcDay = Math.floor(nowMs / 86400000);

    let daysNeeded: number | null = null;
    let unavailableReason: string | null = null;
    if (forecastTargetMs < nowMs - 3600000) {
      unavailableReason = 'Forecast is not available because the selected forecast time is in the past.';
    } else {
      const targetDay = Math.floor(forecastTargetMs / 86400000);
      const dayDelta = Math.max(0, targetDay - nowUtcDay);
      if (dayDelta >= WEATHERAPI_MAX_FORECAST_DAYS) {
        unavailableReason = `Forecast is not available beyond the configured ${WEATHERAPI_MAX_FORECAST_DAYS}-day forecast horizon.`;
      } else {
        daysNeeded = Math.max(1, Math.min(14, dayDelta + 1));
      }
    }

    let prefetchDays = daysNeeded;
    if (daysNeeded !== null) {
      const maxSliderMs = departureMs + 48 * 3600000;
      const maxSliderDay = Math.floor(maxSliderMs / 86400000);
      const sliderDelta = Math.max(0, maxSliderDay - nowUtcDay);
      prefetchDays = Math.max(daysNeeded, Math.min(WEATHERAPI_MAX_FORECAST_DAYS, sliderDelta + 1));
    }

    const localCache = new Map<string, Record<string, unknown>>();
    const cellTasks = new Map<string, { lat: number; lng: number; reqDays: number }>();
    if (daysNeeded !== null && prefetchDays !== null) {
      for (const cp of parsedCheckpoints) {
        const cell = weatherGridCell(cp.latitude, cp.longitude);
        if (!cellTasks.has(cell)) {
          cellTasks.set(cell, { lat: cp.latitude, lng: cp.longitude, reqDays: prefetchDays });
        }
      }
    }

    const resolved = await resolveWeatherCellsConcurrently(apiKey, cellTasks, localCache);
    if (resolved.fatalError) {
      res.status(resolved.fatalError.httpStatus).json({
        success: false,
        route_id: routeId,
        error: resolved.fatalError.message,
        code: resolved.fatalError.code,
        weather_status: resolved.fatalError.isConfigError ? 'configuration_error' : 'api_error',
        checkpoints: [],
      });
      return;
    }

    const results: Array<Record<string, unknown>> = [];
    const cacheHits =
      daysNeeded !== null && prefetchDays !== null
        ? resolved.cacheHits + Math.max(0, parsedCheckpoints.length - cellTasks.size)
        : 0;
    const upstreamCalls = resolved.upstreamCalls;

    for (const cp of parsedCheckpoints) {
      const base = {
        checkpoint_id: cp.checkpoint_id,
        latitude: cp.latitude,
        longitude: cp.longitude,
        distance_from_start_miles: cp.distance_from_start_miles,
        estimated_arrival_time: cp.estimated_arrival_time,
        forecast_time: forecastTargetIso,
      };

      if (daysNeeded === null || prefetchDays === null) {
        results.push({
          ...base,
          weather_status: 'forecast_unavailable',
          weather: null,
          message: unavailableReason ?? 'Forecast is not available for the selected forecast time.',
        });
        continue;
      }

      const cell = weatherGridCell(cp.latitude, cp.longitude);
      const cellErr = resolved.errors.get(cell);
      if (cellErr) {
        results.push({
          ...base,
          weather_status: 'api_error',
          weather: null,
          message: cellErr.message,
        });
        continue;
      }

      const payload = resolved.payloads.get(cell);
      if (!payload) {
        results.push({
          ...base,
          weather_status: 'api_error',
          weather: null,
          message: 'Unable to reach WeatherAPI for this checkpoint.',
        });
        continue;
      }

      const forecastObj = payload.forecast as { forecastday?: Array<{ hour?: Array<Record<string, unknown>> }> } | undefined;
      let bestHour: Record<string, unknown> | null = null;
      let bestDelta = Infinity;
      for (const day of forecastObj?.forecastday ?? []) {
        for (const hr of day.hour ?? []) {
          const ep = typeof hr.time_epoch === 'number' ? hr.time_epoch : NaN;
          if (!Number.isFinite(ep)) continue;
          const delta = Math.abs(ep - forecastTargetEpoch);
          if (delta < bestDelta) {
            bestDelta = delta;
            bestHour = hr;
          }
        }
      }

      if (!bestHour || bestDelta > 3600) {
        results.push({
          ...base,
          weather_status: 'forecast_unavailable',
          weather: null,
          message: 'Forecast Unavailable: provider did not return an hourly entry for the selected forecast time.',
        });
        continue;
      }

      const condition = (bestHour.condition as Record<string, unknown> | undefined) ?? {};
      const rawIcon = typeof condition.icon === 'string' ? condition.icon.trim() : '';
      const iconUrl = rawIcon ? (rawIcon.startsWith('//') ? `https:${rawIcon}` : rawIcon) : null;
      const isDayVal = bestHour.is_day;
      const epochVal = typeof bestHour.time_epoch === 'number' ? bestHour.time_epoch : null;

      results.push({
        ...base,
        weather_status: 'available',
        weather: {
          temperature_c: safeNum(bestHour.temp_c),
          feelslike_c: safeNum(bestHour.feelslike_c),
          wind_mph: safeNum(bestHour.wind_mph),
          wind_kph: safeNum(bestHour.wind_kph),
          wind_degree: safeInt(bestHour.wind_degree),
          wind_dir: typeof bestHour.wind_dir === 'string' ? bestHour.wind_dir.trim() || null : null,
          precip_mm: safeNum(bestHour.precip_mm),
          precip_in: safeNum(bestHour.precip_in),
          snow_cm: safeNum(bestHour.snow_cm),
          chance_of_rain: safeInt(bestHour.chance_of_rain),
          chance_of_snow: safeInt(bestHour.chance_of_snow),
          humidity: safeInt(bestHour.humidity),
          cloud: safeInt(bestHour.cloud),
          vis_km: safeNum(bestHour.vis_km),
          gust_mph: safeNum(bestHour.gust_mph),
          condition_text: typeof condition.text === 'string' ? condition.text.trim() || null : null,
          condition_icon: iconUrl,
          is_day: typeof isDayVal === 'number' ? isDayVal === 1 : typeof isDayVal === 'boolean' ? isDayVal : null,
          weather_time: epochVal !== null ? formatEpochInOffset(epochVal, rawDep) : null,
        },
        message: null,
      });
    }

    const availableWeather = results
      .filter((r) => r.weather_status === 'available' && r.weather && typeof r.weather === 'object')
      .map((r) => r.weather as Record<string, unknown>);
    const windMphVals = availableWeather.map((w) => w.wind_mph).filter((v): v is number => typeof v === 'number');
    const windKphVals = availableWeather.map((w) => w.wind_kph).filter((v): v is number => typeof v === 'number');
    const precipVals = availableWeather.map((w) => w.precip_mm).filter((v): v is number => typeof v === 'number');
    const snowVals = availableWeather.map((w) => w.snow_cm).filter((v): v is number => typeof v === 'number');
    const condCounts = new Map<string, number>();
    for (const w of availableWeather) {
      if (typeof w.condition_text === 'string' && w.condition_text) {
        condCounts.set(w.condition_text, (condCounts.get(w.condition_text) ?? 0) + 1);
      }
    }
    const topCond = [...condCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];

    res.status(200).json({
      success: true,
      route_id: routeId,
      departure_datetime: rawDep,
      forecast_offset_hours: rawOffset,
      forecast_time: forecastTargetIso,
      cache_hits: cacheHits,
      upstream_calls: upstreamCalls,
      weather_summary: {
        total_checkpoints: results.length,
        available: availableWeather.length,
        unavailable: results.length - availableWeather.length,
        max_wind_mph: windMphVals.length ? Math.max(...windMphVals) : null,
        max_wind_kph: windKphVals.length ? Math.max(...windKphVals) : null,
        max_precip_mm: precipVals.length ? Math.max(...precipVals) : null,
        max_snow_cm: snowVals.length ? Math.max(...snowVals) : null,
        overview:
          availableWeather.length === 0
            ? 'Forecast Unavailable for this route at the selected forecast time.'
            : topCond
              ? `Mostly ${topCond.toLowerCase()} across ${availableWeather.length} of ${results.length} checkpoints.`
              : `Forecast retrieved for ${availableWeather.length} of ${results.length} checkpoints.`,
      },
      checkpoints: results,
    });
  };

  app.post('/api/weather/route-forecast', handleRouteForecast);
  app.post('/api/weather/route-forecast/', handleRouteForecast);

  // Cloud preview handler for POST /api/risk/route/ (mirrors Django apps.risk_engine.views.RouteRiskView).
  type RiskSlug = 'low' | 'moderate' | 'high' | 'severe' | 'no_travel';
  const RISK_ORDER: Record<RiskSlug, number> = { low: 1, moderate: 2, high: 3, severe: 4, no_travel: 5 };
  const RISK_LABELS: Record<RiskSlug, string> = {
    low: 'Low',
    moderate: 'Moderate',
    high: 'High',
    severe: 'Severe',
    no_travel: 'No Travel',
  };
  const optionalFiniteNonNeg = (v: unknown): number | null | 'invalid' => {
    if (v === undefined || v === null) return null;
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) return 'invalid';
    return v;
  };
  const classifyWind = (mph: number | null): RiskSlug | null => {
    if (mph === null) return null;
    if (mph >= 55) return 'no_travel';
    if (mph >= 45) return 'severe';
    if (mph >= 35) return 'high';
    if (mph >= 25) return 'moderate';
    return 'low';
  };
  const classifyRain = (inHr: number | null): RiskSlug | null => {
    if (inHr === null) return null;
    if (inHr > 1.0) return 'no_travel';
    if (inHr > 0.5) return 'severe';
    if (inHr > 0.25) return 'high';
    if (inHr >= 0.1) return 'moderate';
    return 'low';
  };
  const classifySnow = (inHr: number | null): RiskSlug | null => {
    if (inHr === null) return null;
    if (inHr > 3.0) return 'no_travel';
    if (inHr > 2.0) return 'severe';
    if (inHr > 1.0) return 'high';
    if (inHr >= 0.5) return 'moderate';
    return 'low';
  };

  const handleRouteRisk = (req: Request, res: Response): void => {
    const body = req.body as {
      route_id?: unknown;
      load_weight_lbs?: unknown;
      checkpoints?: unknown;
    };
    const routeId = typeof body?.route_id === 'string' ? body.route_id.trim() : '';
    const rawLoad = body?.load_weight_lbs;
    const loadWeight = typeof rawLoad === 'number' && Number.isFinite(rawLoad) ? rawLoad : NaN;
    const rawCheckpoints = Array.isArray(body?.checkpoints) ? body.checkpoints : null;

    if (!routeId) {
      res.status(400).json({ success: false, error: 'Invalid risk assessment request.', details: { route_id: ['route_id is required.'] }, checkpoints: [] });
      return;
    }
    if (typeof rawLoad === 'boolean' || !Number.isFinite(loadWeight) || loadWeight <= 0) {
      res.status(400).json({
        success: false,
        error: 'Invalid risk assessment request.',
        details: { load_weight_lbs: ['Truck load weight must be a positive number greater than 0 lb.'] },
        checkpoints: [],
      });
      return;
    }
    if (!rawCheckpoints || rawCheckpoints.length === 0 || rawCheckpoints.length > 200) {
      res.status(400).json({
        success: false,
        error: 'Invalid risk assessment request.',
        details: { checkpoints: ['Provide 1–200 checkpoints.'] },
        checkpoints: [],
      });
      return;
    }

    const seenIds = new Set<string>();
    const parsed: Array<{
      checkpoint_id: string;
      distance_from_start_miles: number;
      estimated_arrival_time: string | null;
      weather_status: string;
      weather: Record<string, unknown> | null;
      message: string | null;
    }> = [];

    for (const item of rawCheckpoints) {
      if (!item || typeof item !== 'object') {
        res.status(400).json({ success: false, error: 'Each checkpoint must be an object.', checkpoints: [] });
        return;
      }
      const c = item as Record<string, unknown>;
      const cpId = typeof c.checkpoint_id === 'string' ? c.checkpoint_id.trim() : '';
      const distRaw = c.distance_from_start_miles !== undefined ? c.distance_from_start_miles : c.distance_from_origin_miles;
      const dist = typeof distRaw === 'number' && Number.isFinite(distRaw) ? distRaw : NaN;
      if (!cpId || seenIds.has(cpId) || !Number.isFinite(dist) || dist < 0) {
        res.status(400).json({ success: false, error: 'Invalid or duplicate checkpoint fields supplied.', checkpoints: [] });
        return;
      }
      seenIds.add(cpId);
      const w = c.weather && typeof c.weather === 'object' ? (c.weather as Record<string, unknown>) : null;
      if (w) {
        for (const f of ['wind_mph', 'wind_kph', 'precip_in', 'precip_mm', 'snowfall_in_per_hour', 'snow_cm']) {
          if (optionalFiniteNonNeg(w[f]) === 'invalid') {
            res.status(400).json({ success: false, error: `Invalid weather measurement '${f}'.`, checkpoints: [] });
            return;
          }
        }
      }
      parsed.push({
        checkpoint_id: cpId,
        distance_from_start_miles: dist,
        estimated_arrival_time: typeof c.estimated_arrival_time === 'string' ? c.estimated_arrival_time : null,
        weather_status: typeof c.weather_status === 'string' ? c.weather_status.trim() : 'available',
        weather: w,
        message: typeof c.message === 'string' ? c.message : null,
      });
    }

    // Compute midpoint segment miles from sorted actual checkpoint distances
    const sorted = [...parsed].sort((a, b) => a.distance_from_start_miles - b.distance_from_start_miles);
    const segmentById = new Map<string, number>();
    if (sorted.length === 1) {
      segmentById.set(sorted[0].checkpoint_id, 0);
    } else {
      for (let i = 0; i < sorted.length; i += 1) {
        const d = sorted[i].distance_from_start_miles;
        const left = i === 0 ? sorted[0].distance_from_start_miles : (sorted[i - 1].distance_from_start_miles + d) / 2;
        const right = i === sorted.length - 1 ? d : (d + sorted[i + 1].distance_from_start_miles) / 2;
        segmentById.set(sorted[i].checkpoint_id, Math.max(0, right - left));
      }
    }

    const counts: Record<RiskSlug, number> = { low: 0, moderate: 0, high: 0, severe: 0, no_travel: 0 };
    const exposure = { low: 0, moderate: 0, high: 0, severe: 0, no_travel: 0, unavailable: 0 };
    let assessed = 0;
    let partial = 0;
    let unavailable = 0;
    let highest: RiskSlug | null = null;

    const checkpointsOut = parsed.map((cp) => {
      const segMi = segmentById.get(cp.checkpoint_id) ?? 0;
      const w = cp.weather;
      const numOrNull = (val: unknown): number | null => (typeof val === 'number' && Number.isFinite(val) ? val : null);

      const windMph = w ? (numOrNull(w.wind_mph) ?? (numOrNull(w.wind_kph) !== null ? (numOrNull(w.wind_kph) as number) / 1.609344 : null)) : null;
      const precipIn = w ? (numOrNull(w.precip_in) ?? (numOrNull(w.precip_mm) !== null ? (numOrNull(w.precip_mm) as number) / 25.4 : null)) : null;
      const snowIn = w ? (numOrNull(w.snowfall_in_per_hour) ?? (numOrNull(w.snow_cm) !== null ? (numOrNull(w.snow_cm) as number) / 2.54 : null)) : null;

      if (cp.weather_status !== 'available' || !w) {
        unavailable += 1;
        exposure.unavailable += segMi;
        const fallbackReason =
          cp.message?.trim() ||
          (cp.weather_status === 'arrival_time_missing'
            ? 'Weather risk unavailable because checkpoint estimated arrival time is missing.'
            : cp.weather_status === 'api_error'
              ? 'Weather risk unavailable because the weather forecast request failed.'
              : cp.weather_status === 'configuration_error'
                ? 'Weather risk unavailable because WeatherAPI is not configured.'
                : 'Weather risk unavailable because forecast weather data was not available for this checkpoint.');
        return {
          checkpoint_id: cp.checkpoint_id,
          distance_from_start_miles: cp.distance_from_start_miles,
          estimated_arrival_time: cp.estimated_arrival_time,
          risk_status: 'unavailable',
          wind_risk: null,
          rain_risk: null,
          snow_risk: null,
          load_adjustment: null,
          final_risk: null,
          measurements: { wind_mph: null, precip_in: null, snowfall_in_per_hour: null },
          reasons: [fallbackReason],
          missing_measurements: ['wind_mph', 'precip_in', 'snowfall_in_per_hour'],
          estimated_risk_exposure_miles: roundTo(segMi, 2),
        };
      }

      const missing: string[] = [];
      if (windMph === null) missing.push('wind_mph');
      if (precipIn === null) missing.push('precip_in');
      if (snowIn === null) missing.push('snowfall_in_per_hour');

      if (missing.length === 3) {
        unavailable += 1;
        exposure.unavailable += segMi;
        return {
          checkpoint_id: cp.checkpoint_id,
          distance_from_start_miles: cp.distance_from_start_miles,
          estimated_arrival_time: cp.estimated_arrival_time,
          risk_status: 'unavailable',
          wind_risk: null,
          rain_risk: null,
          snow_risk: null,
          load_adjustment: null,
          final_risk: null,
          measurements: { wind_mph: null, precip_in: null, snowfall_in_per_hour: null },
          reasons: ['Weather risk unavailable because wind, rainfall, and snowfall measurements were all missing.'],
          missing_measurements: missing,
          estimated_risk_exposure_miles: roundTo(segMi, 2),
        };
      }

      const windRisk = classifyWind(windMph);
      const rainRisk = classifyRain(precipIn);
      const snowRisk = classifySnow(snowIn);
      const reasons: string[] = [];
      if (windMph !== null && windRisk) reasons.push(`Wind speed is ${Number(windMph.toFixed(4))} mph (${RISK_LABELS[windRisk]}).`);
      if (precipIn !== null && rainRisk) reasons.push(`Rainfall intensity is ${Number(precipIn.toFixed(4))} in/hr (${RISK_LABELS[rainRisk]}).`);
      if (snowIn !== null && snowRisk) reasons.push(`Snowfall intensity is ${Number(snowIn.toFixed(4))} in/hr (${RISK_LABELS[snowRisk]}).`);

      let loadAdj: RiskSlug | null = null;
      if (windMph !== null) {
        if (windMph >= 55) {
          loadAdj = 'no_travel';
          reasons.push(`Wind speed is ${Number(windMph.toFixed(4))} mph (>= 55 mph), which is No Travel for every load weight.`);
        } else if (windMph >= 45 && windMph < 55 && loadWeight > 30000) {
          loadAdj = 'no_travel';
          reasons.push(`Wind is between 45 and 54 mph (${Number(windMph.toFixed(4))} mph) and load (${Math.round(loadWeight).toLocaleString('en-US')} lb) exceeds 30,000 lb, escalating risk to No Travel.`);
        } else if (windMph >= 35 && windMph < 45 && loadWeight > 40000) {
          loadAdj = 'severe';
          reasons.push(`Wind is between 35 and 44 mph (${Number(windMph.toFixed(4))} mph) and load (${Math.round(loadWeight).toLocaleString('en-US')} lb) exceeds 40,000 lb, escalating risk to Severe.`);
        }
      }

      const candidates = [windRisk, rainRisk, snowRisk, loadAdj].filter((v): v is RiskSlug => v !== null);
      const finalRisk = candidates.reduce((best, cur) => (RISK_ORDER[cur] > RISK_ORDER[best] ? cur : best));
      const riskStatus = missing.length > 0 ? 'partial' : 'assessed';
      if (missing.length > 0) {
        partial += 1;
        reasons.push(`Partial assessment only: unavailable measurement(s) (${missing.join(', ')}) were not treated as Low risk.`);
      }

      assessed += 1;
      counts[finalRisk] += 1;
      exposure[finalRisk] += segMi;
      if (!highest || RISK_ORDER[finalRisk] > RISK_ORDER[highest]) highest = finalRisk;

      return {
        checkpoint_id: cp.checkpoint_id,
        distance_from_start_miles: cp.distance_from_start_miles,
        estimated_arrival_time: cp.estimated_arrival_time,
        risk_status: riskStatus,
        wind_risk: windRisk,
        rain_risk: rainRisk,
        snow_risk: snowRisk,
        load_adjustment: loadAdj,
        final_risk: finalRisk,
        measurements: {
          wind_mph: windMph !== null ? roundTo(windMph, 4) : null,
          precip_in: precipIn !== null ? roundTo(precipIn, 4) : null,
          snowfall_in_per_hour: snowIn !== null ? roundTo(snowIn, 4) : null,
        },
        reasons,
        missing_measurements: missing,
        estimated_risk_exposure_miles: roundTo(segMi, 2),
      };
    });

    const totalDist = exposure.low + exposure.moderate + exposure.high + exposure.severe + exposure.no_travel + exposure.unavailable;

    res.status(200).json({
      success: true,
      route_id: routeId,
      load_weight_lbs: loadWeight,
      risk_summary: {
        total_checkpoints: checkpointsOut.length,
        assessed_checkpoints: assessed,
        partial_checkpoints: partial,
        unavailable_checkpoints: unavailable,
        low: counts.low,
        moderate: counts.moderate,
        high: counts.high,
        severe: counts.severe,
        no_travel: counts.no_travel,
        highest_risk: highest,
        distance_exposure_miles: {
          low: roundTo(exposure.low, 2),
          moderate: roundTo(exposure.moderate, 2),
          high: roundTo(exposure.high, 2),
          severe: roundTo(exposure.severe, 2),
          no_travel: roundTo(exposure.no_travel, 2),
          unavailable: roundTo(exposure.unavailable, 2),
        },
        total_distance_miles: roundTo(totalDist, 2),
        distance_note:
          'Estimated risk-exposure distance allocated across route checkpoints using midpoint segments derived from actual checkpoint distances.',
      },
      checkpoints: checkpointsOut,
    });
  };

  app.post('/api/risk/route', handleRouteRisk);
  app.post('/api/risk/route/', handleRouteRisk);

  // Cloud preview handler for POST /api/recommendations/ (mirrors Django apps.recommendations.views.RecommendationsView).
  const MIN_COVERAGE_PCT = 80.0;
  const EXPOSURE_TOLERANCE_MI = 0.5;
  const REC_CRITERIA = [
    'no_travel_exposure',
    'severe_risk_exposure',
    'high_risk_exposure',
    'average_assessed_risk',
    'travel_duration',
    'weather_data_coverage',
  ];

  interface RecEval {
    route_id: string;
    route_order: number;
    distance_miles: number | null;
    duration_seconds: number | null;
    eligibility: 'eligible' | 'ineligible' | 'insufficient_weather_data' | 'invalid_route_data';
    eligibility_reasons: string[];
    comparison_note: string | null;
    total_checkpoints: number;
    assessed_checkpoints: number;
    partial_checkpoints: number;
    unavailable_checkpoints: number;
    coverage_percentage: number;
    coverage_raw: number;
    low_count: number;
    moderate_count: number;
    high_count: number;
    severe_count: number;
    no_travel_count: number;
    low_miles: number;
    moderate_miles: number;
    high_miles: number;
    severe_miles: number;
    no_travel_miles: number;
    unavailable_miles: number;
    average_assessed_risk: number | null;
    highest_risk: string | null;
    summary_label: string;
    distance_text: string;
    duration_text: string;
  }

  const fmtDurationDiff = (diffSec: number): string => {
    const mins = Math.round(Math.abs(diffSec) / 60);
    if (mins < 1) return 'virtually the same travel time';
    if (mins < 60) return `${mins} ${mins === 1 ? 'minute' : 'minutes'}`;
    const hrs = Math.floor(mins / 60);
    const rem = mins % 60;
    const hrLabel = hrs === 1 ? 'hr' : 'hrs';
    return rem === 0 ? `${hrs} ${hrLabel}` : `${hrs} ${hrLabel} ${rem} min`;
  };

  const compareEvaluations = (a: RecEval, b: RecEval): number => {
    const aNt = a.no_travel_count > 0 || a.no_travel_miles > 0 ? 1 : 0;
    const bNt = b.no_travel_count > 0 || b.no_travel_miles > 0 ? 1 : 0;
    if (aNt !== bNt) return aNt - bNt;
    if (a.no_travel_miles !== b.no_travel_miles) return a.no_travel_miles - b.no_travel_miles;
    if (a.severe_miles !== b.severe_miles) return a.severe_miles - b.severe_miles;
    if (a.high_miles !== b.high_miles) return a.high_miles - b.high_miles;
    const aAvg = a.average_assessed_risk ?? Number.POSITIVE_INFINITY;
    const bAvg = b.average_assessed_risk ?? Number.POSITIVE_INFINITY;
    if (aAvg !== bAvg) return aAvg - bAvg;
    const aDur = a.duration_seconds ?? Number.POSITIVE_INFINITY;
    const bDur = b.duration_seconds ?? Number.POSITIVE_INFINITY;
    if (aDur !== bDur) return aDur - bDur;
    if (a.coverage_raw !== b.coverage_raw) return b.coverage_raw - a.coverage_raw;
    if (a.route_order !== b.route_order) return a.route_order - b.route_order;
    return a.route_id.localeCompare(b.route_id);
  };

  const getDecidingCriterion = (w: RecEval, o: RecEval): string => {
    const wNt = w.no_travel_count > 0 || w.no_travel_miles > 0 ? 1 : 0;
    const oNt = o.no_travel_count > 0 || o.no_travel_miles > 0 ? 1 : 0;
    if (wNt !== oNt || Math.abs(w.no_travel_miles - o.no_travel_miles) > 1e-9) return 'no_travel_exposure';
    if (Math.abs(w.severe_miles - o.severe_miles) > 1e-9) return 'severe_risk_exposure';
    if (Math.abs(w.high_miles - o.high_miles) > 1e-9) return 'high_risk_exposure';
    if (Math.abs((w.average_assessed_risk ?? Infinity) - (o.average_assessed_risk ?? Infinity)) > 1e-9) return 'average_assessed_risk';
    if (Math.abs((w.duration_seconds ?? Infinity) - (o.duration_seconds ?? Infinity)) > 1e-9) return 'travel_duration';
    if (Math.abs(w.coverage_raw - o.coverage_raw) > 1e-9) return 'weather_data_coverage';
    return 'route_order_tiebreak';
  };

  const handleRecommendations = (req: Request, res: Response): void => {
    const rawRoutes = Array.isArray(req.body?.routes) ? (req.body.routes as Array<Record<string, unknown>>) : null;
    if (!rawRoutes || rawRoutes.length === 0 || rawRoutes.length > 10) {
      res.status(400).json({ success: false, error: 'Invalid route recommendation request. Provide 1–10 routes.', routes: [] });
      return;
    }

    const seenIds = new Set<string>();
    const evaluations: RecEval[] = [];
    let validSummaryCount = 0;

    for (let i = 0; i < rawRoutes.length; i += 1) {
      const r = rawRoutes[i];
      if (!r || typeof r !== 'object') {
        res.status(400).json({ success: false, error: 'Each route must be an object.', routes: [] });
        return;
      }
      const routeId = typeof r.route_id === 'string' ? r.route_id.trim() : '';
      const routeOrder = typeof r.route_order === 'number' && Number.isInteger(r.route_order) && r.route_order >= 1 ? r.route_order : i + 1;
      const dist = typeof r.distance_miles === 'number' && Number.isFinite(r.distance_miles) ? r.distance_miles : NaN;
      const dur = typeof r.duration_seconds === 'number' && Number.isFinite(r.duration_seconds) ? r.duration_seconds : NaN;
      if (!routeId || seenIds.has(routeId) || !Number.isFinite(dist) || dist <= 0 || !Number.isFinite(dur) || dur <= 0 || typeof r.distance_miles === 'boolean' || typeof r.duration_seconds === 'boolean') {
        res.status(400).json({ success: false, error: 'Invalid or duplicate route fields supplied.', routes: [] });
        return;
      }
      seenIds.add(routeId);

      const summaryLabel = typeof r.summary_label === 'string' ? r.summary_label.trim() : '';
      const distanceText = typeof r.distance_text === 'string' ? r.distance_text.trim() : '';
      const durationText = typeof r.duration_text === 'string' ? r.duration_text.trim() : '';
      const rs = r.risk_summary && typeof r.risk_summary === 'object' ? (r.risk_summary as Record<string, unknown>) : null;

      if (!rs) {
        evaluations.push({
          route_id: routeId,
          route_order: routeOrder,
          distance_miles: roundTo(dist, 2),
          duration_seconds: Math.round(dur),
          eligibility: 'invalid_route_data',
          eligibility_reasons: ['Phase 5 weather risk summary is unavailable for this route.'],
          comparison_note: null,
          total_checkpoints: 0,
          assessed_checkpoints: 0,
          partial_checkpoints: 0,
          unavailable_checkpoints: 0,
          coverage_percentage: 0,
          coverage_raw: 0,
          low_count: 0,
          moderate_count: 0,
          high_count: 0,
          severe_count: 0,
          no_travel_count: 0,
          low_miles: 0,
          moderate_miles: 0,
          high_miles: 0,
          severe_miles: 0,
          no_travel_miles: 0,
          unavailable_miles: 0,
          average_assessed_risk: null,
          highest_risk: null,
          summary_label: summaryLabel,
          distance_text: distanceText,
          duration_text: durationText,
        });
        continue;
      }

      const num = (v: unknown, def?: number): number => {
        if (v === undefined && def !== undefined) return def;
        return typeof v === 'number' && Number.isFinite(v) ? v : NaN;
      };
      const totalCp = num(rs.total_checkpoints);
      const assessedCp = num(rs.assessed_checkpoints);
      const partialCp = num(rs.partial_checkpoints, 0);
      const unavailCp = num(rs.unavailable_checkpoints);
      const lowC = num(rs.low, 0);
      const modC = num(rs.moderate, 0);
      const highC = num(rs.high, 0);
      const sevC = num(rs.severe, 0);
      const ntC = num(rs.no_travel, 0);

      if (
        ![totalCp, assessedCp, partialCp, unavailCp, lowC, modC, highC, sevC, ntC].every((v) => Number.isInteger(v) && v >= 0) ||
        totalCp <= 0 ||
        assessedCp + unavailCp !== totalCp ||
        partialCp > assessedCp ||
        lowC + modC + highC + sevC + ntC !== assessedCp
      ) {
        res.status(400).json({ success: false, error: `Invalid checkpoint counts for route '${routeId}'.`, routes: [] });
        return;
      }

      const nested = rs.distance_exposure_miles && typeof rs.distance_exposure_miles === 'object' ? (rs.distance_exposure_miles as Record<string, unknown>) : null;
      const lowMi = num(nested ? nested.low : rs.low_miles, 0);
      const modMi = num(nested ? nested.moderate : rs.moderate_miles, 0);
      const highMi = num(nested ? nested.high : rs.high_miles, 0);
      const sevMi = num(nested ? nested.severe : rs.severe_miles, 0);
      const ntMi = num(nested ? nested.no_travel : rs.no_travel_miles, 0);
      const unavailMi = num(nested ? nested.unavailable : rs.unavailable_miles, 0);
      if (![lowMi, modMi, highMi, sevMi, ntMi, unavailMi].every((v) => Number.isFinite(v) && v >= 0)) {
        res.status(400).json({ success: false, error: `Invalid exposure distances for route '${routeId}'.`, routes: [] });
        return;
      }
      const expSum = lowMi + modMi + highMi + sevMi + ntMi + unavailMi;
      if (Math.abs(expSum - dist) > EXPOSURE_TOLERANCE_MI) {
        res.status(400).json({
          success: false,
          error: `Risk exposure distance sum (${expSum.toFixed(2)} mi) does not match route distance (${dist.toFixed(2)} mi).`,
          routes: [],
        });
        return;
      }

      validSummaryCount += 1;
      const covRaw = (assessedCp / totalCp) * 100;
      const assessedMiles = lowMi + modMi + highMi + sevMi + ntMi;
      const avgRisk = assessedMiles > 0 ? (lowMi + 2 * modMi + 3 * highMi + 4 * sevMi + 5 * ntMi) / assessedMiles : null;
      const highest =
        typeof rs.highest_risk === 'string' && ['low', 'moderate', 'high', 'severe', 'no_travel'].includes(rs.highest_risk)
          ? rs.highest_risk
          : ntC > 0 ? 'no_travel' : sevC > 0 ? 'severe' : highC > 0 ? 'high' : modC > 0 ? 'moderate' : lowC > 0 ? 'low' : null;

      let eligibility: RecEval['eligibility'] = 'eligible';
      const reasons: string[] = [];
      if (assessedCp === 0) {
        eligibility = 'insufficient_weather_data';
        reasons.push('Zero checkpoints have assessed weather data; route cannot be verified as safe.');
      } else if (covRaw < MIN_COVERAGE_PCT) {
        eligibility = 'insufficient_weather_data';
        reasons.push(`Weather-data coverage is ${covRaw.toFixed(2)}%, below the required 80% threshold.`);
      } else if (ntC > 0 || ntMi > 0) {
        eligibility = 'ineligible';
        reasons.push(`Contains ${ntC} No Travel checkpoint(s) (${ntMi.toFixed(2)} mi estimated exposure).`);
      } else if (partialCp > 0) {
        reasons.push(`Meets 80% coverage threshold with ${partialCp} partial checkpoint(s).`);
      }

      evaluations.push({
        route_id: routeId,
        route_order: routeOrder,
        distance_miles: roundTo(dist, 2),
        duration_seconds: Math.round(dur),
        eligibility,
        eligibility_reasons: reasons,
        comparison_note: null,
        total_checkpoints: totalCp,
        assessed_checkpoints: assessedCp,
        partial_checkpoints: partialCp,
        unavailable_checkpoints: unavailCp,
        coverage_percentage: roundTo(covRaw, 2),
        coverage_raw: covRaw,
        low_count: lowC,
        moderate_count: modC,
        high_count: highC,
        severe_count: sevC,
        no_travel_count: ntC,
        low_miles: roundTo(lowMi, 2),
        moderate_miles: roundTo(modMi, 2),
        high_miles: roundTo(highMi, 2),
        severe_miles: roundTo(sevMi, 2),
        no_travel_miles: roundTo(ntMi, 2),
        unavailable_miles: roundTo(unavailMi, 2),
        average_assessed_risk: avgRisk !== null ? roundTo(avgRisk, 4) : null,
        highest_risk: highest,
        summary_label: summaryLabel,
        distance_text: distanceText,
        duration_text: durationText,
      });
    }

    if (validSummaryCount === 0) {
      res.status(400).json({
        success: false,
        error: 'All route risk assessments failed or are missing. Cannot generate a recommendation.',
        routes: [],
      });
      return;
    }

    const eligible = evaluations.filter((e) => e.eligibility === 'eligible').sort(compareEvaluations);
    const ineligible = evaluations.filter((e) => e.eligibility === 'ineligible').sort(compareEvaluations);
    const insufficient = evaluations.filter((e) => e.eligibility === 'insufficient_weather_data');

    let status: 'recommended' | 'no_safe_route' | 'insufficient_weather_data' | 'invalid_route_data';
    let winner: RecEval | null = null;
    let infoAlt: RecEval | null = null;
    let deciding: string | null = null;
    let explanation = '';

    const nonSelectReason = (w: RecEval, o: RecEval): string => {
      const c = getDecidingCriterion(w, o);
      if (c === 'no_travel_exposure') return `Contains ${o.no_travel_count} No Travel checkpoint(s) (${o.no_travel_miles.toFixed(1)} mi exposure), whereas Route ${w.route_order} has ${w.no_travel_miles.toFixed(1)} mi.`;
      if (c === 'severe_risk_exposure') return `Severe-risk exposure is greater (${o.severe_miles.toFixed(1)} mi vs ${w.severe_miles.toFixed(1)} mi on Route ${w.route_order}).`;
      if (c === 'high_risk_exposure') return `High-risk exposure is greater (${o.high_miles.toFixed(1)} mi vs ${w.high_miles.toFixed(1)} mi on Route ${w.route_order}).`;
      if (c === 'average_assessed_risk') return `Average assessed risk is higher (${o.average_assessed_risk?.toFixed(2) ?? 'N/A'} vs ${w.average_assessed_risk?.toFixed(2) ?? 'N/A'} on Route ${w.route_order}).`;
      if (c === 'travel_duration') return `Equal weather-risk profile, but estimated travel time is ${fmtDurationDiff((o.duration_seconds ?? 0) - (w.duration_seconds ?? 0))} longer.`;
      if (c === 'weather_data_coverage') return `Equal risk and duration, but weather coverage is lower (${o.coverage_percentage.toFixed(1)}% vs ${w.coverage_percentage.toFixed(1)}%).`;
      return `Tied with Route ${w.route_order} on all risk, duration, and coverage criteria; resolved deterministically by route order.`;
    };

    if (eligible.length > 0) {
      status = 'recommended';
      winner = eligible[0];
      deciding = eligible.length > 1 ? getDecidingCriterion(eligible[0], eligible[1]) : 'only_eligible_route';
      for (const ev of evaluations) {
        if (ev.route_id === winner.route_id) continue;
        ev.comparison_note = ev.eligibility === 'eligible' ? nonSelectReason(winner, ev) : (ev.eligibility_reasons[0] ?? null);
      }
      explanation =
        winner.severe_miles === 0 && winner.no_travel_miles === 0
          ? `Route ${winner.route_order} is recommended because it has zero No Travel exposure and zero Severe-risk exposure.`
          : `Route ${winner.route_order} is recommended because it has zero No Travel exposure and the lowest Severe-risk exposure (${winner.severe_miles.toFixed(1)} mi) among eligible routes.`;
      const faster = eligible.slice(1).filter((e) => (e.duration_seconds ?? Infinity) < (winner!.duration_seconds ?? Infinity)).sort((a, b) => (a.duration_seconds ?? 0) - (b.duration_seconds ?? 0))[0];
      if (faster && winner.duration_seconds !== null && faster.duration_seconds !== null) {
        explanation += ` Although it takes ${fmtDurationDiff(winner.duration_seconds - faster.duration_seconds)} longer than Route ${faster.route_order}, it offers a safer overall weather-risk profile.`;
      }
      explanation +=
        winner.coverage_percentage < 100 || winner.partial_checkpoints > 0
          ? ` Weather-data coverage is ${winner.coverage_percentage.toFixed(1)}%${winner.partial_checkpoints > 0 ? ` (${winner.partial_checkpoints} partial checkpoint(s))` : ''}; unavailable data is not treated as Low risk.`
          : ' Weather-data coverage is complete (100%).';
    } else if (ineligible.length > 0) {
      status = 'no_safe_route';
      infoAlt = ineligible[0];
      deciding = ineligible.length > 1 ? getDecidingCriterion(ineligible[0], ineligible[1]) : 'no_travel_exposure';
      for (const ev of evaluations) {
        if (ev.route_id === infoAlt.route_id) {
          ev.comparison_note = 'Lowest-risk available alternative among routes with No Travel exposure (informational only — NOT safe).';
        } else if (ev.eligibility === 'ineligible') {
          ev.comparison_note = nonSelectReason(infoAlt, ev);
        } else {
          ev.comparison_note = ev.eligibility_reasons[0] ?? null;
        }
      }
      explanation = `No route qualifies for a safe recommendation because all routes with sufficient weather coverage contain No Travel exposure. Route ${infoAlt.route_order} is shown solely as an informational alternative (NOT a safe recommendation) with ${infoAlt.no_travel_miles.toFixed(1)} mi No Travel exposure and ${infoAlt.severe_miles.toFixed(1)} mi Severe exposure.`;
    } else if (insufficient.length > 0) {
      status = 'insufficient_weather_data';
      deciding = 'weather_data_coverage';
      for (const ev of evaluations) ev.comparison_note = ev.eligibility_reasons[0] ?? null;
      explanation = 'No route can be recommended as verified safe because no route meets the minimum 80% weather-data coverage threshold. Check arrival times, forecast horizon, or weather service availability.';
    } else {
      status = 'invalid_route_data';
      explanation = 'Unable to generate a route recommendation because all submitted routes have invalid or unavailable risk summaries.';
    }

    res.status(200).json({
      success: true,
      recommendation_status: status,
      recommended_route_id: winner?.route_id ?? null,
      informational_alternative_route_id: infoAlt?.route_id ?? null,
      deciding_criterion: deciding,
      min_coverage_threshold_percent: MIN_COVERAGE_PCT,
      comparison_criteria: REC_CRITERIA,
      routes: evaluations.map(({ coverage_raw: _ignored, ...rest }) => rest),
      explanation,
      disclaimer: 'Recommendations are deterministic decision support based on forecast weather and reported route estimates; they are not a guarantee of road safety.',
    });
  };

  app.post('/api/recommendations', handleRecommendations);
  app.post('/api/recommendations/', handleRecommendations);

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
