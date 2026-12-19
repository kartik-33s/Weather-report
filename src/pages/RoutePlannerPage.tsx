import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { APIProvider } from '@vis.gl/react-google-maps';
import { AlertTriangle, ArrowUpDown, CalendarClock, Info, Loader2, Route as RouteIcon } from 'lucide-react';
import { CheckpointDetailsPanel } from '@/src/components/CheckpointDetailsPanel';
import { LocationInput } from '@/src/components/LocationInput';
import { RouteCard } from '@/src/components/RouteCard';
import { RouteMap } from '@/src/components/RouteMap';
import { generateCheckpoints } from '@/src/services/checkpointsService';
import { fetchRouteAlternatives } from '@/src/services/routesService';
import { fetchRouteWeather } from '@/src/services/weatherService';
import {
  CHECKPOINT_INTERVAL_OPTIONS,
  DEFAULT_CHECKPOINT_INTERVAL_MILES,
  type CheckpointIntervalMiles,
  type CheckpointItem,
  type RouteCheckpoints,
} from '@/src/types/checkpoints';
import { getRouteColor, type RouteOption } from '@/src/types/routes';
import type {
  CheckpointWeatherResult,
  RouteWeatherSummary,
  WeatherAvailabilityStatus,
} from '@/src/types/weather';

import {
  buildDepartureDateTime,
  getLocalTimezoneOffsetLabel,
} from '@/src/utils/departureDateTime';

const DEFAULT_DRIVE_NOTICE =
  'Routes use Google Routes API standard DRIVE mode and are not validated for commercial truck height, width, weight, axle, or restricted-road limits.';

const MAPS_JS_API_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY ?? '').trim();

export function RoutePlannerPage() {
  const [origin, setOrigin] = useState('');
  const [destination, setDestination] = useState('');
  const [routes, setRoutes] = useState<RouteOption[]>([]);
  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string>(DEFAULT_DRIVE_NOTICE);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);

  // Phase 3 checkpoint state
  const [intervalMiles, setIntervalMiles] = useState<CheckpointIntervalMiles>(
    DEFAULT_CHECKPOINT_INTERVAL_MILES,
  );
  const [departureDate, setDepartureDate] = useState<string>('');
  const [departureTime, setDepartureTime] = useState<string>('');
  const [departureValidationError, setDepartureValidationError] = useState<string | null>(null);
  const [checkpointsByRoute, setCheckpointsByRoute] = useState<Record<string, RouteCheckpoints>>({});
  const [isGeneratingCheckpoints, setIsGeneratingCheckpoints] = useState(false);
  const [checkpointError, setCheckpointError] = useState<string | null>(null);
  const [etaNotice, setEtaNotice] = useState<string | null>(null);
  const [selectedCheckpoint, setSelectedCheckpoint] = useState<CheckpointItem | null>(null);
  const requestCounterRef = useRef(0);

  // Phase 4 weather state (never blocks routing or checkpoint inspection)
  const [weatherSummaryByRoute, setWeatherSummaryByRoute] = useState<Record<string, RouteWeatherSummary>>({});
  const [weatherByCheckpoint, setWeatherByCheckpoint] = useState<Record<string, CheckpointWeatherResult>>({});
  const [weatherErrorByRoute, setWeatherErrorByRoute] = useState<
    Record<string, { status: WeatherAvailabilityStatus; message: string }>
  >({});
  const [isLoadingWeather, setIsLoadingWeather] = useState(false);
  const [weatherBannerError, setWeatherBannerError] = useState<string | null>(null);
  const weatherCounterRef = useRef(0);

  const hasValidMapsKey = MAPS_JS_API_KEY.length > 0 && !MAPS_JS_API_KEY.startsWith('MY_');

  const runWeatherFetch = useCallback(async (routeCheckpointResults: RouteCheckpoints[]) => {
    const fetchId = ++weatherCounterRef.current;
    if (routeCheckpointResults.length === 0) {
      setWeatherSummaryByRoute({});
      setWeatherByCheckpoint({});
      setWeatherErrorByRoute({});
      setWeatherBannerError(null);
      setIsLoadingWeather(false);
      return;
    }

    setIsLoadingWeather(true);
    setWeatherSummaryByRoute({});
    setWeatherByCheckpoint({});
    setWeatherErrorByRoute({});
    setWeatherBannerError(null);

    const nextSummaries: Record<string, RouteWeatherSummary> = {};
    const nextByCp: Record<string, CheckpointWeatherResult> = {};
    const nextErrors: Record<string, { status: WeatherAvailabilityStatus; message: string }> = {};
    let globalConfigError: string | null = null;

    // Sequential per-route requests avoid uncontrolled parallel bursts against WeatherAPI.
    for (const routeResult of routeCheckpointResults) {
      if (fetchId !== weatherCounterRef.current) {
        return;
      }

      const weatherResp = await fetchRouteWeather({
        route_id: routeResult.route_id,
        checkpoints: routeResult.checkpoints.map((cp) => ({
          checkpoint_id: cp.checkpoint_id,
          latitude: cp.latitude,
          longitude: cp.longitude,
          distance_from_start_miles: cp.distance_from_origin_miles,
          estimated_arrival_time: cp.estimated_arrival_time,
        })),
      });

      if (fetchId !== weatherCounterRef.current) {
        return;
      }

      if (!weatherResp.success) {
        const status: WeatherAvailabilityStatus = weatherResp.errorStatus ?? 'api_error';
        const message = weatherResp.errorMessage ?? 'Unable to retrieve route weather.';
        nextErrors[routeResult.route_id] = { status, message };
        if (status === 'configuration_error' || weatherResp.httpStatus === 429) {
          globalConfigError = message;
          // Stop hitting upstream on missing/invalid key or quota exhaustion.
          for (const remaining of routeCheckpointResults) {
            if (!nextErrors[remaining.route_id] && !nextSummaries[remaining.route_id]) {
              nextErrors[remaining.route_id] = { status, message };
            }
          }
          break;
        }
        continue;
      }

      if (weatherResp.summary) {
        nextSummaries[routeResult.route_id] = weatherResp.summary;
      }
      for (const cpWeather of weatherResp.checkpoints) {
        nextByCp[cpWeather.checkpoint_id] = cpWeather;
      }
    }

    if (fetchId !== weatherCounterRef.current) {
      return;
    }

    setWeatherSummaryByRoute(nextSummaries);
    setWeatherByCheckpoint(nextByCp);
    setWeatherErrorByRoute(nextErrors);
    setWeatherBannerError(globalConfigError);
    setIsLoadingWeather(false);
  }, []);

  const runCheckpointGeneration = useCallback(
    async (
      targetRoutes: RouteOption[],
      interval: CheckpointIntervalMiles,
      dateValue: string,
      timeValue: string,
    ) => {
      if (targetRoutes.length === 0) {
        setCheckpointsByRoute({});
        setSelectedCheckpoint(null);
        setCheckpointError(null);
        setEtaNotice(null);
        return;
      }

      const departure = buildDepartureDateTime(dateValue, timeValue);
      if (departure.status === 'incomplete' || departure.status === 'invalid') {
        // Do not silently send null arrival times when the user supplied a partial/invalid datetime.
        setDepartureValidationError(departure.errorMessage);
        return;
      }

      setDepartureValidationError(null);
      const requestId = ++requestCounterRef.current;
      setIsGeneratingCheckpoints(true);
      setCheckpointError(null);

      const validPayloadRoutes = targetRoutes.filter(
        (r) => r.encoded_polyline && r.distance_meters > 0 && r.duration_seconds > 0,
      );

      if (validPayloadRoutes.length === 0) {
        setIsGeneratingCheckpoints(false);
        setCheckpointsByRoute({});
        setCheckpointError('Returned routes did not include valid geometry for checkpoint generation.');
        return;
      }

      const result = await generateCheckpoints({
        routes: validPayloadRoutes.map((r) => ({
          route_id: r.route_id,
          encoded_polyline: r.encoded_polyline,
          distance_meters: r.distance_meters,
          duration_seconds: r.duration_seconds,
        })),
        interval_miles: interval,
        departure_datetime: departure.isoString,
      });

      // Ignore stale responses if the user changed interval or re-searched.
      if (requestId !== requestCounterRef.current) {
        return;
      }

      setIsGeneratingCheckpoints(false);

      if (!result.success) {
        setCheckpointsByRoute({});
        setSelectedCheckpoint(null);
        setWeatherSummaryByRoute({});
        setWeatherByCheckpoint({});
        setWeatherErrorByRoute({});
        setWeatherBannerError(null);
        setIsLoadingWeather(false);
        setCheckpointError(result.errorMessage ?? 'Unable to generate route checkpoints.');
        return;
      }

      const nextMap: Record<string, RouteCheckpoints> = {};
      for (const routeResult of result.routes) {
        nextMap[routeResult.route_id] = routeResult;
      }
      setCheckpointsByRoute(nextMap);
      setEtaNotice(result.etaNotice);
      setSelectedCheckpoint(null);

      // Fetch weather asynchronously without blocking routes/checkpoints display.
      void runWeatherFetch(result.routes);
    },
    [runWeatherFetch],
  );

  // Validate departure date/time and regenerate checkpoints whenever interval, date, or time changes.
  const isInitialMountRef = useRef(true);
  useEffect(() => {
    if (isInitialMountRef.current) {
      isInitialMountRef.current = false;
      return;
    }

    const departure = buildDepartureDateTime(departureDate, departureTime);
    if (departure.status === 'incomplete' || departure.status === 'invalid') {
      setDepartureValidationError(departure.errorMessage);
      return;
    }

    setDepartureValidationError(null);

    if (routes.length === 0) {
      return;
    }
    const timer = window.setTimeout(() => {
      void runCheckpointGeneration(routes, intervalMiles, departureDate, departureTime);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [departureDate, departureTime, intervalMiles, routes, runCheckpointGeneration]);

  const handleSelectRoute = useCallback((routeId: string) => {
    setSelectedRouteId(routeId);
    setSelectedCheckpoint(null);
  }, []);

  const handleSwap = () => {
    setOrigin(destination);
    setDestination(origin);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmedOrigin = origin.trim();
    const trimmedDestination = destination.trim();

    if (!trimmedOrigin) {
      setErrorMessage('Please enter an origin location.');
      return;
    }
    if (!trimmedDestination) {
      setErrorMessage('Please enter a destination location.');
      return;
    }
    if (trimmedOrigin.toLowerCase() === trimmedDestination.toLowerCase()) {
      setErrorMessage('Destination must be different from the origin.');
      return;
    }

    const departure = buildDepartureDateTime(departureDate, departureTime);
    if (departure.status === 'incomplete' || departure.status === 'invalid') {
      setErrorMessage(null);
      setDepartureValidationError(departure.errorMessage);
      return;
    }
    setDepartureValidationError(null);

    setIsLoading(true);
    setErrorMessage(null);
    setCheckpointError(null);
    setHasSearched(true);

    const result = await fetchRouteAlternatives({
      origin: trimmedOrigin,
      destination: trimmedDestination,
    });

    setIsLoading(false);

    if (!result.success) {
      setRoutes([]);
      setSelectedRouteId(null);
      setCheckpointsByRoute({});
      setSelectedCheckpoint(null);
      setWeatherSummaryByRoute({});
      setWeatherByCheckpoint({});
      setWeatherErrorByRoute({});
      setWeatherBannerError(null);
      setIsLoadingWeather(false);
      setEtaNotice(null);
      setErrorMessage(result.errorMessage ?? 'Unable to compute routes.');
      return;
    }

    setRoutes(result.routes);
    setSelectedRouteId(result.routes[0]?.route_id ?? null);
    setSelectedCheckpoint(null);
    if (result.notice) {
      setNotice(result.notice);
    }
  };

  const selectedRouteIndex = Math.max(
    0,
    routes.findIndex((r) => r.route_id === selectedRouteId),
  );
  const selectedRouteCheckpoints = selectedRouteId
    ? checkpointsByRoute[selectedRouteId]?.checkpoints ?? []
    : [];
  const departureState = buildDepartureDateTime(departureDate, departureTime);
  const localOffsetLabel = departureState.offsetLabel ?? getLocalTimezoneOffsetLabel();

  const plannerContent = (
    <div className="space-y-6">
      <div className="space-y-1.5">
        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900">
          Route Planner
        </h1>
        <p className="text-sm text-slate-600">
          Compare up to three driving routes and generate evenly spaced checkpoints along the road geometry.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[380px_minmax(0,1fr)] gap-6 items-start">
        {/* Left Rail: Route Form + Checkpoint Controls + Route Comparison Cards */}
        <div className="space-y-5">
          <form
            onSubmit={handleSubmit}
            className="bg-white border border-slate-200 rounded-lg p-5 space-y-4"
            noValidate
          >
            <LocationInput
              label="Origin"
              placeholder="e.g. Palampur, Himachal Pradesh, India"
              value={origin}
              markerLetter="A"
              onChange={setOrigin}
              enableAutocomplete={hasValidMapsKey}
              disabled={isLoading}
            />

            <div className="flex justify-end -my-2">
              <button
                type="button"
                onClick={handleSwap}
                disabled={isLoading || (!origin && !destination)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
              >
                <ArrowUpDown className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Swap</span>
              </button>
            </div>

            <LocationInput
              label="Destination"
              placeholder="e.g. Chandigarh, India"
              value={destination}
              markerLetter="B"
              onChange={setDestination}
              enableAutocomplete={hasValidMapsKey}
              disabled={isLoading}
            />

            {/* Checkpoint Interval Selector */}
            <div className="pt-2 border-t border-slate-100 space-y-2">
              <span className="text-xs font-medium text-slate-700 block">
                Checkpoint interval
              </span>
              <div
                role="group"
                aria-label="Checkpoint interval in miles"
                className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-md"
              >
                {CHECKPOINT_INTERVAL_OPTIONS.map((option) => (
                  <button
                    key={option}
                    type="button"
                    onClick={() => setIntervalMiles(option)}
                    aria-pressed={intervalMiles === option}
                    className={`py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-700 ${
                      intervalMiles === option
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {option} miles
                  </button>
                ))}
              </div>
            </div>

            {/* Optional Departure Date & Time for proportional ETA estimation */}
            <div className="pt-2 border-t border-slate-100 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-700 flex items-center gap-1.5">
                  <CalendarClock className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                  <span>Departure date &amp; time (optional)</span>
                </span>
                {(departureDate || departureTime) && (
                  <button
                    type="button"
                    onClick={() => {
                      setDepartureDate('');
                      setDepartureTime('');
                      setDepartureValidationError(null);
                    }}
                    disabled={isLoading}
                    className="text-[11px] font-medium text-slate-500 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 disabled:opacity-40"
                  >
                    Clear
                  </button>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <label
                    htmlFor="departure-date-input"
                    className="text-[11px] font-medium text-slate-600 block"
                  >
                    Departure date
                  </label>
                  <input
                    id="departure-date-input"
                    type="date"
                    value={departureDate}
                    onChange={(e) => setDepartureDate(e.target.value)}
                    disabled={isLoading}
                    aria-invalid={Boolean(departureValidationError && !departureDate)}
                    aria-describedby={departureValidationError ? 'departure-validation-error' : 'departure-helper-text'}
                    className="w-full h-9 px-2.5 text-xs text-slate-900 bg-white border border-slate-300 rounded-md focus:border-blue-700 focus:outline-none focus:ring-1 focus:ring-blue-700 disabled:bg-slate-50 disabled:text-slate-500"
                  />
                </div>
                <div className="space-y-1">
                  <label
                    htmlFor="departure-time-input"
                    className="text-[11px] font-medium text-slate-600 block"
                  >
                    Departure time
                  </label>
                  <input
                    id="departure-time-input"
                    type="time"
                    step={60}
                    value={departureTime}
                    onChange={(e) => setDepartureTime(e.target.value)}
                    disabled={isLoading}
                    aria-invalid={Boolean(departureValidationError && !departureTime)}
                    aria-describedby={departureValidationError ? 'departure-validation-error' : 'departure-helper-text'}
                    className="w-full h-9 px-2.5 text-xs text-slate-900 bg-white border border-slate-300 rounded-md focus:border-blue-700 focus:outline-none focus:ring-1 focus:ring-blue-700 disabled:bg-slate-50 disabled:text-slate-500"
                  />
                </div>
              </div>
              {departureValidationError && (
                <div
                  id="departure-validation-error"
                  role="alert"
                  className="bg-amber-50 border border-amber-200 rounded-md px-2.5 py-2 flex items-start gap-2 text-[11px] text-amber-900"
                >
                  <AlertTriangle className="h-3.5 w-3.5 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
                  <p className="leading-snug">{departureValidationError}</p>
                </div>
              )}
              <p id="departure-helper-text" className="text-[11px] text-slate-500">
                Local timezone: <span className="font-mono">{localOffsetLabel}</span>. Required to estimate checkpoint ETAs and match hourly weather.
              </p>
            </div>

            <button
              type="submit"
              disabled={isLoading}
              className="w-full h-10 inline-flex items-center justify-center gap-2 px-4 text-sm font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-60 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
            >
              {isLoading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>Finding Routes…</span>
                </>
              ) : (
                <>
                  <RouteIcon className="h-4 w-4" aria-hidden="true" />
                  <span>Find Routes</span>
                </>
              )}
            </button>
          </form>

          {/* Route error state */}
          {errorMessage && (
            <div
              role="alert"
              className="bg-red-50 border border-red-200 rounded-lg px-4 py-3 flex items-start gap-2.5 text-xs text-red-800"
            >
              <AlertTriangle className="h-4 w-4 text-red-700 shrink-0 mt-0.5" aria-hidden="true" />
              <p className="leading-relaxed">{errorMessage}</p>
            </div>
          )}

          {/* Checkpoint error state */}
          {checkpointError && (
            <div
              role="alert"
              className="bg-red-50 border border-red-200 rounded-lg px-4 py-3 flex items-start gap-2.5 text-xs text-red-800"
            >
              <AlertTriangle className="h-4 w-4 text-red-700 shrink-0 mt-0.5" aria-hidden="true" />
              <p className="leading-relaxed">{checkpointError}</p>
            </div>
          )}

          {/* Routes list / Empty state */}
          {routes.length > 0 ? (
            <section aria-label="Available routes" className="space-y-3">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>
                  {routes.length} {routes.length === 1 ? 'route' : 'routes'} · every {intervalMiles} mi
                </span>
                {isGeneratingCheckpoints ? (
                  <span className="inline-flex items-center gap-1.5 text-blue-700 font-medium">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    <span>Updating checkpoints…</span>
                  </span>
                ) : (
                  <span>Click a card to highlight</span>
                )}
              </div>
              {/* Non-blocking weather configuration / rate-limit notice */}
              {weatherBannerError && (
                <div
                  role="status"
                  className="bg-amber-50 border border-amber-200 rounded-lg px-4 py-3 flex items-start gap-2.5 text-xs text-amber-900"
                >
                  <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
                  <p className="leading-relaxed">{weatherBannerError}</p>
                </div>
              )}

              {routes.map((route, index) => (
                <RouteCard
                  key={route.route_id}
                  route={route}
                  index={index}
                  isSelected={route.route_id === selectedRouteId}
                  checkpointCount={checkpointsByRoute[route.route_id]?.checkpoint_count}
                  isGeneratingCheckpoints={isGeneratingCheckpoints}
                  weatherSummary={weatherSummaryByRoute[route.route_id] ?? null}
                  isLoadingWeather={isLoadingWeather && Boolean(checkpointsByRoute[route.route_id])}
                  weatherErrorStatus={weatherErrorByRoute[route.route_id]?.status ?? null}
                  weatherErrorMessage={weatherErrorByRoute[route.route_id]?.message ?? null}
                  onSelect={handleSelectRoute}
                />
              ))}

              {/* ETA approximation or missing departure notice */}
              {etaNotice && !isGeneratingCheckpoints && (
                <div
                  className={`rounded-lg px-4 py-3 flex items-start gap-2.5 text-xs border ${
                    departureState.status === 'valid'
                      ? 'bg-slate-50 border-slate-200 text-slate-600'
                      : 'bg-amber-50 border-amber-200 text-amber-900'
                  }`}
                >
                  <Info
                    className={`h-4 w-4 shrink-0 mt-0.5 ${
                      departureState.status === 'valid' ? 'text-slate-500' : 'text-amber-700'
                    }`}
                    aria-hidden="true"
                  />
                  <p className="leading-relaxed">{etaNotice}</p>
                </div>
              )}
            </section>
          ) : (
            hasSearched &&
            !isLoading &&
            !errorMessage && (
              <div className="bg-white border border-slate-200 rounded-lg p-5 text-center space-y-1">
                <p className="text-sm font-medium text-slate-900">No routes found</p>
                <p className="text-xs text-slate-500">
                  Google Routes API returned no driving paths between these two locations.
                </p>
              </div>
            )
          )}

          {/* Truck routing limitation notice */}
          <div className="bg-slate-100/80 border border-slate-200 rounded-lg px-4 py-3 flex items-start gap-2.5 text-xs text-slate-600">
            <Info className="h-4 w-4 text-slate-500 shrink-0 mt-0.5" aria-hidden="true" />
            <p className="leading-relaxed">{notice}</p>
          </div>
        </div>

        {/* Right Column: Interactive Google Map + Selected Checkpoint Details */}
        <div className="min-w-0 space-y-4">
          {hasValidMapsKey ? (
            <RouteMap
              routes={routes}
              selectedRouteId={selectedRouteId}
              checkpoints={selectedRouteCheckpoints}
              selectedCheckpointId={selectedCheckpoint?.checkpoint_id ?? null}
              onSelectRoute={handleSelectRoute}
              onSelectCheckpoint={setSelectedCheckpoint}
            />
          ) : (
            <div className="w-full h-[460px] lg:h-[600px] rounded-lg border border-slate-200 bg-white flex flex-col items-center justify-center px-6 text-center space-y-2">
              <p className="text-sm font-semibold text-slate-900">Google Map key not configured</p>
              <p className="text-xs text-slate-500 max-w-md leading-relaxed">
                Set a browser-restricted <span className="font-mono">VITE_GOOGLE_MAPS_API_KEY</span>{' '}
                with Maps JavaScript API enabled in <span className="font-mono">frontend/.env</span>{' '}
                to render the interactive map, route polylines, and checkpoint markers.
              </p>
            </div>
          )}

          {selectedCheckpoint && (
            <CheckpointDetailsPanel
              checkpoint={selectedCheckpoint}
              routeIndex={selectedRouteIndex}
              weatherResult={weatherByCheckpoint[selectedCheckpoint.checkpoint_id] ?? null}
              isLoadingWeather={isLoadingWeather}
              routeWeatherErrorStatus={
                selectedRouteId ? weatherErrorByRoute[selectedRouteId]?.status ?? null : null
              }
              routeWeatherErrorMessage={
                selectedRouteId ? weatherErrorByRoute[selectedRouteId]?.message ?? null : null
              }
              onClose={() => setSelectedCheckpoint(null)}
            />
          )}

          {/* Compact marker legend when checkpoints are visible */}
          {selectedRouteCheckpoints.length > 0 && !selectedCheckpoint && (
            <div className="bg-white border border-slate-200 rounded-lg px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
              <div className="flex flex-wrap items-center gap-4">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-slate-900" aria-hidden="true" />
                  <span>START (A)</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="h-2.5 w-2.5 rounded-full"
                    style={{ backgroundColor: getRouteColor(selectedRouteIndex) }}
                    aria-hidden="true"
                  />
                  <span>INTERMEDIATE ({intervalMiles} mi)</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-red-600" aria-hidden="true" />
                  <span>DESTINATION (B)</span>
                </span>
              </div>
              <span className="text-slate-500">Click any marker for details</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );

  if (!hasValidMapsKey) {
    return plannerContent;
  }

  return (
    <APIProvider apiKey={MAPS_JS_API_KEY} libraries={['places', 'geometry']}>
      {plannerContent}
    </APIProvider>
  );
}
