import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { APIProvider } from '@vis.gl/react-google-maps';
import { AlertTriangle, ArrowUpDown, CalendarClock, Info, Loader2, Route as RouteIcon, Truck } from 'lucide-react';
import { CheckpointDetailsPanel } from '@/src/components/CheckpointDetailsPanel';
import { DatePickerField } from '@/src/components/DatePickerField';
import { ForecastTimelineControl } from '@/src/components/ForecastTimelineControl';
import { LocationInput } from '@/src/components/LocationInput';
import { RecommendationExplanation } from '@/src/components/RecommendationExplanation';
import { RecommendedRouteBanner } from '@/src/components/RecommendedRouteBanner';
import { RISK_LEGEND_ITEMS } from '@/src/components/RiskLevelBadge';
import { RouteCard } from '@/src/components/RouteCard';
import { RouteComparisonTable } from '@/src/components/RouteComparisonTable';
import { RouteMap } from '@/src/components/RouteMap';
import { generateCheckpoints } from '@/src/services/checkpointsService';
import { fetchRouteRecommendation } from '@/src/services/recommendationService';
import { fetchRouteRisk } from '@/src/services/riskService';
import { fetchRouteAlternatives } from '@/src/services/routesService';
import { fetchRouteForecast, fetchRouteWeather } from '@/src/services/weatherService';
import {
  CHECKPOINT_INTERVAL_OPTIONS,
  DEFAULT_CHECKPOINT_INTERVAL_MILES,
  type CheckpointIntervalMiles,
  type CheckpointItem,
  type RouteCheckpoints,
} from '@/src/types/checkpoints';
import type {
  RecommendationData,
  RecommendationRouteInput,
  RouteRecommendationEvaluation,
} from '@/src/types/recommendations';
import type { CheckpointRiskResult, RouteRiskSummaryData } from '@/src/types/risk';
import { getRouteColor, type RouteOption, type SelectedPlace } from '@/src/types/routes';
import type {
  CheckpointWeatherResult,
  ForecastCheckpointWeatherResult,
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

function parseLoadWeightLbs(rawValue: string): { value: number | null; error: string | null } {
  const trimmed = rawValue.trim();
  if (!trimmed) {
    return {
      value: null,
      error: 'Please enter the truck load weight in pounds (positive number greater than 0).',
    };
  }
  const numeric = Number(trimmed);
  if (!Number.isFinite(numeric)) {
    return {
      value: null,
      error: 'Truck load weight must be a valid numeric value in pounds.',
    };
  }
  if (numeric <= 0) {
    return {
      value: null,
      error: 'Truck load weight must be greater than 0 lb.',
    };
  }
  return { value: numeric, error: null };
}

export function RoutePlannerPage() {
  const [origin, setOrigin] = useState('');
  const [destination, setDestination] = useState('');
  const [originPlace, setOriginPlace] = useState<SelectedPlace | null>(null);
  const [destinationPlace, setDestinationPlace] = useState<SelectedPlace | null>(null);
  const [originValidationError, setOriginValidationError] = useState<string | null>(null);
  const [destinationValidationError, setDestinationValidationError] = useState<string | null>(null);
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

  // Phase 5 load weight & risk assessment state (no hardcoded default load weight)
  const [loadWeightInput, setLoadWeightInput] = useState<string>('');
  const [loadWeightError, setLoadWeightError] = useState<string | null>(null);
  const [riskSummaryByRoute, setRiskSummaryByRoute] = useState<Record<string, RouteRiskSummaryData>>({});
  const [riskByCheckpoint, setRiskByCheckpoint] = useState<Record<string, CheckpointRiskResult>>({});
  const [riskErrorByRoute, setRiskErrorByRoute] = useState<Record<string, string>>({});
  const [isLoadingRisk, setIsLoadingRisk] = useState(false);
  const riskCounterRef = useRef(0);
  const latestWeatherByCpRef = useRef<Record<string, CheckpointWeatherResult>>({});
  const latestWeatherErrRef = useRef<Record<string, { status: WeatherAvailabilityStatus; message: string }>>({});

  // Phase 6 deterministic route recommendation state
  const [recommendation, setRecommendation] = useState<RecommendationData | null>(null);
  const [isLoadingRecommendation, setIsLoadingRecommendation] = useState(false);
  const [recommendationError, setRecommendationError] = useState<string | null>(null);
  const recommendationCounterRef = useRef(0);
  const routesRef = useRef<RouteOption[]>([]);
  routesRef.current = routes;

  const clearRecommendation = useCallback(() => {
    recommendationCounterRef.current += 1;
    setRecommendation(null);
    setIsLoadingRecommendation(false);
    setRecommendationError(null);
  }, []);

  // Phase 7 weather heatmap & 0-48h forecast timeline state
  const [forecastOffsetHours, setForecastOffsetHours] = useState<number>(0);
  const [showHeatmap, setShowHeatmap] = useState<boolean>(true);
  const [forecastWeatherByCp, setForecastWeatherByCp] = useState<Record<string, ForecastCheckpointWeatherResult>>({});
  const [forecastRiskByCp, setForecastRiskByCp] = useState<Record<string, CheckpointRiskResult>>({});
  const [forecastSummary, setForecastSummary] = useState<RouteWeatherSummary | null>(null);
  const [forecastTimeIso, setForecastTimeIso] = useState<string | null>(null);
  const [isLoadingForecast, setIsLoadingForecast] = useState<boolean>(false);
  const [forecastError, setForecastError] = useState<string | null>(null);
  const [forecastErrorStatus, setForecastErrorStatus] = useState<WeatherAvailabilityStatus | null>(null);
  const forecastCounterRef = useRef(0);
  const forecastCacheRef = useRef<
    Map<
      string,
      {
        forecastTime: string | null;
        summary: RouteWeatherSummary | null;
        byCp: Record<string, ForecastCheckpointWeatherResult>;
      }
    >
  >(new Map());
  const forecastRiskCacheRef = useRef<Map<string, Record<string, CheckpointRiskResult>>>(new Map());

  const clearForecastState = useCallback((clearCaches = false) => {
    forecastCounterRef.current += 1;
    if (clearCaches) {
      forecastCacheRef.current.clear();
      forecastRiskCacheRef.current.clear();
    }
    setForecastWeatherByCp({});
    setForecastRiskByCp({});
    setForecastSummary(null);
    setForecastTimeIso(null);
    setIsLoadingForecast(false);
    setForecastError(null);
    setForecastErrorStatus(null);
  }, []);

  const hasValidMapsKey = MAPS_JS_API_KEY.length > 0 && !MAPS_JS_API_KEY.startsWith('MY_');

  const runRecommendation = useCallback(
    async (
      routeCheckpointResults: RouteCheckpoints[],
      summariesByRoute: Record<string, RouteRiskSummaryData>,
    ) => {
      const recId = ++recommendationCounterRef.current;

      if (routeCheckpointResults.length === 0) {
        setRecommendation(null);
        setRecommendationError(null);
        setIsLoadingRecommendation(false);
        return;
      }

      if (Object.keys(summariesByRoute).length === 0) {
        setRecommendation(null);
        setIsLoadingRecommendation(false);
        setRecommendationError(
          'All route risk assessments failed. Unable to generate a recommendation.',
        );
        return;
      }

      const routeMetaMap = new Map(routesRef.current.map((r, idx) => [r.route_id, { route: r, order: idx + 1 }]));
      const inputs: RecommendationRouteInput[] = routeCheckpointResults.map((cpResult, idx) => {
        const meta = routeMetaMap.get(cpResult.route_id);
        const route = meta?.route;
        const riskSummary = summariesByRoute[cpResult.route_id] ?? null;
        const fallbackMiles = route ? Number((route.distance_meters / 1609.344).toFixed(2)) : 0;

        return {
          route_id: cpResult.route_id,
          route_order: meta?.order ?? idx + 1,
          // Use Phase 5 total_distance_miles when available so exposure sums match within tolerance.
          distance_miles: riskSummary ? riskSummary.total_distance_miles : fallbackMiles,
          duration_seconds: route?.duration_seconds ?? cpResult.duration_seconds,
          summary_label: route?.summary ?? '',
          distance_text: route?.distance_text ?? '',
          duration_text: route?.duration_text ?? '',
          risk_summary: riskSummary,
        };
      });

      setIsLoadingRecommendation(true);
      setRecommendation(null);
      setRecommendationError(null);

      const recResult = await fetchRouteRecommendation(inputs);

      if (recId !== recommendationCounterRef.current) {
        return;
      }

      setIsLoadingRecommendation(false);

      if (!recResult.success || !recResult.data) {
        setRecommendation(null);
        setRecommendationError(
          recResult.errorMessage ?? 'Unable to evaluate route recommendations.',
        );
        return;
      }

      setRecommendation(recResult.data);
      if (
        recResult.data.recommendation_status === 'recommended' &&
        recResult.data.recommended_route_id
      ) {
        setSelectedRouteId(recResult.data.recommended_route_id);
        setSelectedCheckpoint(null);
      }
    },
    [],
  );

  const runRiskAssessment = useCallback(
    async (
      routeCheckpointResults: RouteCheckpoints[],
      weatherMap: Record<string, CheckpointWeatherResult>,
      weatherErrMap: Record<string, { status: WeatherAvailabilityStatus; message: string }>,
      rawLoadWeight: string,
    ) => {
      const fetchId = ++riskCounterRef.current;
      const parsedLoad = parseLoadWeightLbs(rawLoadWeight);

      if (routeCheckpointResults.length === 0 || parsedLoad.value === null) {
        setRiskSummaryByRoute({});
        setRiskByCheckpoint({});
        setRiskErrorByRoute({});
        setIsLoadingRisk(false);
        clearRecommendation();
        return;
      }

      setIsLoadingRisk(true);
      setRiskSummaryByRoute({});
      setRiskByCheckpoint({});
      setRiskErrorByRoute({});
      clearRecommendation();

      const nextSummaries: Record<string, RouteRiskSummaryData> = {};
      const nextByCp: Record<string, CheckpointRiskResult> = {};
      const nextErrors: Record<string, string> = {};

      await Promise.all(
        routeCheckpointResults.map(async (routeResult) => {
          const routeWeatherErr = weatherErrMap[routeResult.route_id];
          const riskResp = await fetchRouteRisk({
            route_id: routeResult.route_id,
            load_weight_lbs: parsedLoad.value as number,
            checkpoints: routeResult.checkpoints.map((cp) => {
              const w = weatherMap[cp.checkpoint_id];
              return {
                checkpoint_id: cp.checkpoint_id,
                latitude: cp.latitude,
                longitude: cp.longitude,
                distance_from_start_miles: cp.distance_from_origin_miles,
                estimated_arrival_time: cp.estimated_arrival_time,
                weather_status: w?.weather_status ?? routeWeatherErr?.status ?? 'forecast_unavailable',
                weather: w?.weather
                  ? {
                      wind_mph: w.weather.wind_mph,
                      wind_kph: w.weather.wind_kph,
                      precip_in: w.weather.precip_in,
                      precip_mm: w.weather.precip_mm,
                      snow_cm: w.weather.snow_cm,
                      condition_text: w.weather.condition_text,
                      weather_time: w.weather.weather_time,
                    }
                  : null,
                message: w?.message ?? routeWeatherErr?.message ?? null,
              };
            }),
          });

          if (fetchId !== riskCounterRef.current) {
            return;
          }

          if (!riskResp.success) {
            nextErrors[routeResult.route_id] =
              riskResp.errorMessage ?? 'Unable to calculate weather risk for this route.';
            return;
          }

          if (riskResp.summary) {
            nextSummaries[routeResult.route_id] = riskResp.summary;
          }
          for (const cpRisk of riskResp.checkpoints) {
            nextByCp[cpRisk.checkpoint_id] = cpRisk;
          }
        }),
      );

      if (fetchId !== riskCounterRef.current) {
        return;
      }

      setRiskSummaryByRoute(nextSummaries);
      setRiskByCheckpoint(nextByCp);
      setRiskErrorByRoute(nextErrors);
      setIsLoadingRisk(false);

      // Phase 6 runs strictly after all Phase 5 route risk assessments finish.
      void runRecommendation(routeCheckpointResults, nextSummaries);
    },
    [clearRecommendation, runRecommendation],
  );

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

    latestWeatherByCpRef.current = nextByCp;
    latestWeatherErrRef.current = nextErrors;

    // Evaluate Phase 5 weather & load-weight risks across all routes (never blocks routing).
    void runRiskAssessment(routeCheckpointResults, nextByCp, nextErrors, loadWeightInput);
  }, [loadWeightInput, runRiskAssessment]);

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
        setRiskSummaryByRoute({});
        setRiskByCheckpoint({});
        setRiskErrorByRoute({});
        setIsLoadingRisk(false);
        clearRecommendation();
        clearForecastState(true);
        latestWeatherByCpRef.current = {};
        latestWeatherErrRef.current = {};
        setCheckpointError(result.errorMessage ?? 'Unable to generate route checkpoints.');
        return;
      }

      clearForecastState(true);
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
    [clearForecastState, clearRecommendation, runWeatherFetch],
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

  // Re-evaluate Phase 5 risk across all routes whenever the user changes truck load weight.
  useEffect(() => {
    const routeList = Object.values(checkpointsByRoute);
    if (routeList.length === 0 || isLoadingWeather || isGeneratingCheckpoints) {
      return;
    }
    const parsedLoad = parseLoadWeightLbs(loadWeightInput);
    if (parsedLoad.value === null) {
      setRiskSummaryByRoute({});
      setRiskByCheckpoint({});
      setRiskErrorByRoute({});
      clearRecommendation();
      setForecastRiskByCp({});
      setLoadWeightError(parsedLoad.error);
      return;
    }
    setLoadWeightError(null);
    const timer = window.setTimeout(() => {
      void runRiskAssessment(
        routeList,
        latestWeatherByCpRef.current,
        latestWeatherErrRef.current,
        loadWeightInput,
      );
    }, 250);
    return () => window.clearTimeout(timer);
  }, [
    checkpointsByRoute,
    clearRecommendation,
    isGeneratingCheckpoints,
    isLoadingWeather,
    loadWeightInput,
    runRiskAssessment,
  ]);

  // Phase 7: Debounced, cached 0-48h forecast fetch + Phase 5 risk evaluation for the selected route.
  useEffect(() => {
    const selectedCpSet = selectedRouteId ? checkpointsByRoute[selectedRouteId] : null;
    const departure = buildDepartureDateTime(departureDate, departureTime);
    const parsedLoad = parseLoadWeightLbs(loadWeightInput);

    if (
      !selectedRouteId ||
      !selectedCpSet ||
      selectedCpSet.checkpoints.length === 0 ||
      departure.status !== 'valid' ||
      !departure.isoString ||
      parsedLoad.value === null ||
      isGeneratingCheckpoints
    ) {
      clearForecastState(false);
      return;
    }

    const departureIso = departure.isoString;
    const loadValue = parsedLoad.value;
    const forecastKey = `${selectedRouteId}|${departureIso}|${forecastOffsetHours}`;
    const riskKey = `${forecastKey}|${loadValue}`;
    const cachedForecast = forecastCacheRef.current.get(forecastKey);
    const cachedRisk = forecastRiskCacheRef.current.get(riskKey);

    if (cachedForecast && cachedRisk) {
      forecastCounterRef.current += 1;
      setForecastWeatherByCp(cachedForecast.byCp);
      setForecastRiskByCp(cachedRisk);
      setForecastSummary(cachedForecast.summary);
      setForecastTimeIso(cachedForecast.forecastTime);
      setForecastError(null);
      setForecastErrorStatus(null);
      setIsLoadingForecast(false);
      return;
    }

    const reqId = ++forecastCounterRef.current;
    const abortController = new AbortController();
    const timer = window.setTimeout(() => {
      void (async () => {
        setIsLoadingForecast(true);
        setForecastError(null);
        setForecastErrorStatus(null);

        let forecastEntry = cachedForecast;
        if (!forecastEntry) {
          const resp = await fetchRouteForecast(
            {
              route_id: selectedRouteId,
              departure_datetime: departureIso,
              forecast_offset_hours: forecastOffsetHours,
              checkpoints: selectedCpSet.checkpoints.map((cp) => ({
                checkpoint_id: cp.checkpoint_id,
                latitude: cp.latitude,
                longitude: cp.longitude,
                distance_from_start_miles: cp.distance_from_origin_miles,
                estimated_arrival_time: cp.estimated_arrival_time,
              })),
            },
            abortController.signal,
          );

          if (reqId !== forecastCounterRef.current || resp.errorCode === 'CANCELED') {
            return;
          }

          if (!resp.success) {
            setForecastWeatherByCp({});
            setForecastRiskByCp({});
            setForecastSummary(null);
            setForecastTimeIso(null);
            setForecastError(resp.errorMessage ?? 'Unable to retrieve route forecast.');
            setForecastErrorStatus(resp.errorStatus ?? 'api_error');
            setIsLoadingForecast(false);
            return;
          }

          const byCp: Record<string, ForecastCheckpointWeatherResult> = {};
          for (const item of resp.checkpoints) {
            byCp[item.checkpoint_id] = item;
          }
          forecastEntry = {
            forecastTime: resp.forecastTime,
            summary: resp.summary,
            byCp,
          };
          forecastCacheRef.current.set(forecastKey, forecastEntry);
        }

        setForecastWeatherByCp(forecastEntry.byCp);
        setForecastSummary(forecastEntry.summary);
        setForecastTimeIso(forecastEntry.forecastTime);

        let nextRiskMap = forecastRiskCacheRef.current.get(riskKey);
        if (!nextRiskMap) {
          const riskResp = await fetchRouteRisk({
            route_id: selectedRouteId,
            load_weight_lbs: loadValue,
            checkpoints: selectedCpSet.checkpoints.map((cp) => {
              const fw = forecastEntry!.byCp[cp.checkpoint_id];
              return {
                checkpoint_id: cp.checkpoint_id,
                latitude: cp.latitude,
                longitude: cp.longitude,
                distance_from_start_miles: cp.distance_from_origin_miles,
                estimated_arrival_time: cp.estimated_arrival_time,
                weather_status: fw?.weather_status ?? 'forecast_unavailable',
                weather: fw?.weather
                  ? {
                      wind_mph: fw.weather.wind_mph,
                      wind_kph: fw.weather.wind_kph,
                      precip_in: fw.weather.precip_in,
                      precip_mm: fw.weather.precip_mm,
                      snow_cm: fw.weather.snow_cm,
                      condition_text: fw.weather.condition_text,
                      weather_time: fw.weather.weather_time,
                    }
                  : null,
                message: fw?.message ?? null,
              };
            }),
          });

          if (reqId !== forecastCounterRef.current) {
            return;
          }

          if (!riskResp.success) {
            setForecastRiskByCp({});
            setForecastError(riskResp.errorMessage ?? 'Unable to assess forecast risk.');
            setIsLoadingForecast(false);
            return;
          }

          nextRiskMap = {};
          for (const cpRisk of riskResp.checkpoints) {
            nextRiskMap[cpRisk.checkpoint_id] = cpRisk;
          }
          forecastRiskCacheRef.current.set(riskKey, nextRiskMap);
        }

        setForecastRiskByCp(nextRiskMap);
        setIsLoadingForecast(false);
      })();
    }, cachedForecast ? 0 : 200);

    return () => {
      window.clearTimeout(timer);
      abortController.abort();
    };
  }, [
    checkpointsByRoute,
    clearForecastState,
    departureDate,
    departureTime,
    forecastOffsetHours,
    isGeneratingCheckpoints,
    loadWeightInput,
    selectedRouteId,
  ]);

  const handleSelectRoute = useCallback((routeId: string) => {
    setSelectedRouteId(routeId);
    setSelectedCheckpoint(null);
  }, []);

  const handleSwap = () => {
    setOrigin(destination);
    setDestination(origin);
    setOriginPlace(destinationPlace);
    setDestinationPlace(originPlace);
    setOriginValidationError(null);
    setDestinationValidationError(null);
    setErrorMessage(null);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmedOrigin = origin.trim();
    const trimmedDestination = destination.trim();

    let nextOriginError: string | null = null;
    let nextDestinationError: string | null = null;

    if (!trimmedOrigin) {
      nextOriginError = 'Please enter and select an origin location from the suggestions.';
    } else if (!originPlace) {
      nextOriginError = 'Please select a valid origin from the suggestions list.';
    }

    if (!trimmedDestination) {
      nextDestinationError = 'Please enter and select a destination location from the suggestions.';
    } else if (!destinationPlace) {
      nextDestinationError = 'Please select a valid destination from the suggestions list.';
    }

    if (!nextOriginError && !nextDestinationError && originPlace && destinationPlace) {
      const samePlaceId =
        Boolean(originPlace.place_id && destinationPlace.place_id) &&
        originPlace.place_id === destinationPlace.place_id;
      const sameCoords =
        Math.abs(originPlace.latitude - destinationPlace.latitude) < 1e-6 &&
        Math.abs(originPlace.longitude - destinationPlace.longitude) < 1e-6;
      if (samePlaceId || sameCoords) {
        nextDestinationError = 'Destination must be different from the origin.';
      }
    }

    setOriginValidationError(nextOriginError);
    setDestinationValidationError(nextDestinationError);

    if (nextOriginError || nextDestinationError || !originPlace || !destinationPlace) {
      setErrorMessage(null);
      return;
    }

    const parsedLoad = parseLoadWeightLbs(loadWeightInput);
    if (parsedLoad.value === null) {
      setErrorMessage(null);
      setLoadWeightError(parsedLoad.error);
      return;
    }
    setLoadWeightError(null);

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
      origin: originPlace.formatted_address,
      destination: destinationPlace.formatted_address,
      origin_location: {
        lat: originPlace.latitude,
        lng: originPlace.longitude,
      },
      destination_location: {
        lat: destinationPlace.latitude,
        lng: destinationPlace.longitude,
      },
      origin_place_id: originPlace.place_id,
      destination_place_id: destinationPlace.place_id,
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
      setRiskSummaryByRoute({});
      setRiskByCheckpoint({});
      setRiskErrorByRoute({});
      setIsLoadingRisk(false);
      clearRecommendation();
      clearForecastState(true);
      latestWeatherByCpRef.current = {};
      latestWeatherErrRef.current = {};
      setEtaNotice(null);
      setErrorMessage(result.errorMessage ?? 'Unable to compute routes.');
      return;
    }

    clearRecommendation();
    clearForecastState(true);
    setForecastOffsetHours(0);
    routesRef.current = result.routes;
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
  const parsedLoadWeight = parseLoadWeightLbs(loadWeightInput);
  const recommendationByRoute = new Map<string, RouteRecommendationEvaluation>(
    (recommendation?.routes ?? []).map((item) => [item.route_id, item]),
  );
  const verifiedRecommendedRouteId =
    recommendation?.recommendation_status === 'recommended'
      ? recommendation.recommended_route_id
      : null;

  const plannerContent = (
    <div className="space-y-6">
      <div className="space-y-1.5">
        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-zinc-50">
          Route Planner
        </h1>
        <p className="text-sm text-zinc-400">
          Compare up to three driving routes using weather risk exposure, load-weight rules, and estimated travel time.
        </p>
      </div>

      {/* Phase 6: Top-level recommendation status banner */}
      {isLoadingRecommendation && (
        <div
          role="status"
          className="bg-zinc-950 border border-zinc-800 rounded-lg px-4 py-3 flex items-center gap-2.5 text-xs text-zinc-300"
        >
          <Loader2 className="h-4 w-4 text-blue-400 animate-spin shrink-0" aria-hidden="true" />
          <span>Comparing route risk summaries and generating recommendation…</span>
        </div>
      )}

      {!isLoadingRecommendation && recommendationError && (
        <div
          role="alert"
          className="bg-red-950/50 border border-red-800/70 rounded-lg px-4 py-3 flex items-start gap-2.5 text-xs text-red-300"
        >
          <AlertTriangle className="h-4 w-4 text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
          <p className="leading-relaxed">{recommendationError}</p>
        </div>
      )}

      {!isLoadingRecommendation && recommendation && (
        <RecommendedRouteBanner
          recommendation={recommendation}
          onInspectRoute={handleSelectRoute}
        />
      )}

      {/* Suggested Route Morph Cards — full-width responsive 3-column grid */}
      {routes.length > 0 && (
        <section aria-label="Suggested routes" className="space-y-3">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2 text-xs text-zinc-400">
              <span className="font-semibold text-zinc-200 text-sm">Suggested Routes</span>
              <span>·</span>
              <span>
                {routes.length} {routes.length === 1 ? 'route' : 'routes'} · every {intervalMiles} mi
              </span>
            </div>
            {isGeneratingCheckpoints ? (
              <span className="inline-flex items-center gap-1.5 text-xs text-blue-400 font-medium">
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                <span>Updating checkpoints…</span>
              </span>
            ) : (
              <span className="text-xs text-zinc-400">Hover to inspect · Click to highlight on map</span>
            )}
          </div>

          {weatherBannerError && (
            <div
              role="status"
              className="bg-amber-950/50 border border-amber-800/70 rounded-lg px-4 py-3 flex items-start gap-2.5 text-xs text-amber-200"
            >
              <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
              <p className="leading-relaxed">{weatherBannerError}</p>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5 items-start">
            {routes.map((route, index) => {
              const routeEval = recommendationByRoute.get(route.route_id);
              return (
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
                  riskSummary={riskSummaryByRoute[route.route_id] ?? null}
                  isLoadingRisk={isLoadingRisk && Boolean(checkpointsByRoute[route.route_id])}
                  riskErrorMessage={riskErrorByRoute[route.route_id] ?? null}
                  isRecommended={route.route_id === verifiedRecommendedRouteId}
                  isInformationalAlternative={
                    recommendation?.recommendation_status === 'no_safe_route' &&
                    route.route_id === recommendation.informational_alternative_route_id
                  }
                  eligibility={routeEval?.eligibility ?? null}
                  onSelect={handleSelectRoute}
                />
              );
            })}
          </div>
        </section>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-[380px_minmax(0,1fr)] gap-6 items-start">
        {/* Left Rail: Route Form + Checkpoint Controls + Route Comparison Cards */}
        <div className="space-y-5">
          <form
            onSubmit={handleSubmit}
            className="bg-zinc-950 border border-zinc-800 rounded-lg p-5 space-y-4"
            noValidate
          >
            <LocationInput
              label="Origin"
              placeholder="e.g. Delhi, India"
              value={origin}
              selectedPlace={originPlace}
              markerLetter="A"
              onChange={(nextValue) => {
                setOrigin(nextValue);
                setOriginValidationError(null);
                setErrorMessage(null);
              }}
              onSelectPlace={(place) => {
                setOriginPlace(place);
                setOriginValidationError(null);
                setErrorMessage(null);
              }}
              validationError={originValidationError}
              enableAutocomplete={hasValidMapsKey}
              disabled={isLoading}
            />

            <div className="flex justify-end -my-2">
              <button
                type="button"
                onClick={handleSwap}
                disabled={isLoading || (!origin && !destination)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-zinc-400 hover:text-zinc-50 hover:bg-zinc-900 rounded-md disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
              >
                <ArrowUpDown className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Swap</span>
              </button>
            </div>

            <LocationInput
              label="Destination"
              placeholder="e.g. Chandigarh, India"
              value={destination}
              selectedPlace={destinationPlace}
              markerLetter="B"
              onChange={(nextValue) => {
                setDestination(nextValue);
                setDestinationValidationError(null);
                setErrorMessage(null);
              }}
              onSelectPlace={(place) => {
                setDestinationPlace(place);
                setDestinationValidationError(null);
                setErrorMessage(null);
              }}
              validationError={destinationValidationError}
              enableAutocomplete={hasValidMapsKey}
              disabled={isLoading}
            />

            {/* Required Truck Load Weight (lbs) for Phase 5 risk assessment */}
            <div className="pt-2 border-t border-zinc-800/80 space-y-1.5">
              <label
                htmlFor="load-weight-input"
                className="text-xs font-medium text-zinc-300 flex items-center gap-1.5"
              >
                <Truck className="h-3.5 w-3.5 text-zinc-400" aria-hidden="true" />
                <span>Truck Load Weight (lbs)</span>
                <span className="text-red-600" aria-hidden="true">*</span>
              </label>
              <input
                id="load-weight-input"
                type="number"
                inputMode="decimal"
                min="1"
                step="any"
                required
                placeholder="e.g. 42000"
                value={loadWeightInput}
                onChange={(e) => {
                  const next = e.target.value;
                  setLoadWeightInput(next);
                  const check = parseLoadWeightLbs(next);
                  setLoadWeightError(next.trim() ? check.error : null);
                }}
                disabled={isLoading}
                aria-invalid={Boolean(loadWeightError)}
                aria-describedby={loadWeightError ? 'load-weight-error' : 'load-weight-helper'}
                className="w-full h-9 px-3 text-xs font-mono text-zinc-50 bg-zinc-950 border border-zinc-700 rounded-md focus:border-blue-700 focus:outline-none focus:ring-1 focus:ring-blue-700 disabled:bg-zinc-900 disabled:text-zinc-400"
              />
              {loadWeightError && (
                <div
                  id="load-weight-error"
                  role="alert"
                  className="bg-red-950/50 border border-red-800/70 rounded-md px-2.5 py-2 flex items-start gap-2 text-[11px] text-red-300"
                >
                  <AlertTriangle className="h-3.5 w-3.5 text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
                  <p className="leading-snug">{loadWeightError}</p>
                </div>
              )}
              <p id="load-weight-helper" className="text-[11px] text-zinc-400">
                Actual cargo weight carried (not maximum payload capacity). Used for wind risk rules across all routes.
              </p>
            </div>

            {/* Checkpoint Interval Selector */}
            <div className="pt-2 border-t border-zinc-800/80 space-y-2">
              <span className="text-xs font-medium text-zinc-300 block">
                Checkpoint interval
              </span>
              <div
                role="group"
                aria-label="Checkpoint interval in miles"
                className="grid grid-cols-3 gap-1 p-1 bg-zinc-900 rounded-md"
              >
                {CHECKPOINT_INTERVAL_OPTIONS.map((option) => (
                  <button
                    key={option}
                    type="button"
                    onClick={() => setIntervalMiles(option)}
                    aria-pressed={intervalMiles === option}
                    className={`py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-700 ${
                      intervalMiles === option
                        ? 'bg-white text-zinc-950 font-semibold shadow-sm'
                        : 'text-zinc-400 hover:text-zinc-50'
                    }`}
                  >
                    {option} miles
                  </button>
                ))}
              </div>
            </div>

            {/* Optional Departure Date & Time for proportional ETA estimation */}
            <div className="pt-2 border-t border-zinc-800/80 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-zinc-300 flex items-center gap-1.5">
                  <CalendarClock className="h-3.5 w-3.5 text-zinc-400" aria-hidden="true" />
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
                    className="text-[11px] font-medium text-zinc-400 hover:text-zinc-50 transition-colors whitespace-nowrap shrink-0 disabled:opacity-40"
                  >
                    Clear
                  </button>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <label
                    htmlFor="departure-date-input"
                    className="text-[11px] font-medium text-zinc-400 block"
                  >
                    Departure date
                  </label>
                  <DatePickerField
                    id="departure-date-input"
                    value={departureDate}
                    onChange={setDepartureDate}
                    disabled={isLoading}
                    ariaInvalid={Boolean(departureValidationError && !departureDate)}
                    ariaDescribedBy={departureValidationError ? 'departure-validation-error' : 'departure-helper-text'}
                  />
                </div>
                <div className="space-y-1">
                  <label
                    htmlFor="departure-time-input"
                    className="text-[11px] font-medium text-zinc-400 block"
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
                    className="w-full h-9 px-2.5 text-xs text-zinc-50 bg-zinc-950 border border-zinc-700 rounded-md focus:border-blue-700 focus:outline-none focus:ring-1 focus:ring-blue-700 disabled:bg-zinc-900 disabled:text-zinc-400"
                  />
                </div>
              </div>
              {departureValidationError && (
                <div
                  id="departure-validation-error"
                  role="alert"
                  className="bg-amber-950/50 border border-amber-800/70 rounded-md px-2.5 py-2 flex items-start gap-2 text-[11px] text-amber-200"
                >
                  <AlertTriangle className="h-3.5 w-3.5 text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
                  <p className="leading-snug">{departureValidationError}</p>
                </div>
              )}
              <p id="departure-helper-text" className="text-[11px] text-zinc-400">
                Local timezone: <span className="font-mono">{localOffsetLabel}</span>. Required to estimate checkpoint ETAs and match hourly weather.
              </p>
            </div>

            <button
              type="submit"
              disabled={isLoading}
              className="w-full h-10 inline-flex items-center justify-center gap-2 px-4 text-sm font-medium text-zinc-950 bg-white rounded-md hover:bg-zinc-200 disabled:opacity-60 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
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
              className="bg-red-950/50 border border-red-800/70 rounded-lg px-4 py-3 flex items-start gap-2.5 text-xs text-red-300"
            >
              <AlertTriangle className="h-4 w-4 text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
              <p className="leading-relaxed">{errorMessage}</p>
            </div>
          )}

          {/* Checkpoint error state */}
          {checkpointError && (
            <div
              role="alert"
              className="bg-red-950/50 border border-red-800/70 rounded-lg px-4 py-3 flex items-start gap-2.5 text-xs text-red-300"
            >
              <AlertTriangle className="h-4 w-4 text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
              <p className="leading-relaxed">{checkpointError}</p>
            </div>
          )}

          {/* ETA approximation / missing departure notice or Empty state */}
          {routes.length > 0 ? (
            etaNotice &&
            !isGeneratingCheckpoints && (
              <div
                className={`rounded-lg px-4 py-3 flex items-start gap-2.5 text-xs border ${
                  departureState.status === 'valid'
                    ? 'bg-zinc-900 border-zinc-800 text-zinc-400'
                    : 'bg-amber-950/50 border-amber-800/70 text-amber-200'
                }`}
              >
                <Info
                  className={`h-4 w-4 shrink-0 mt-0.5 ${
                    departureState.status === 'valid' ? 'text-zinc-400' : 'text-amber-400'
                  }`}
                  aria-hidden="true"
                />
                <p className="leading-relaxed">{etaNotice}</p>
              </div>
            )
          ) : (
            hasSearched &&
            !isLoading &&
            !errorMessage && (
              <div className="bg-zinc-950 border border-zinc-800 rounded-lg p-5 text-center space-y-1">
                <p className="text-sm font-medium text-zinc-50">No routes found</p>
                <p className="text-xs text-zinc-400">
                  Google Routes API returned no driving paths between these two locations.
                </p>
              </div>
            )
          )}

          {/* Truck routing limitation notice */}
          <div className="bg-zinc-900/80 border border-zinc-800 rounded-lg px-4 py-3 flex items-start gap-2.5 text-xs text-zinc-400">
            <Info className="h-4 w-4 text-zinc-400 shrink-0 mt-0.5" aria-hidden="true" />
            <p className="leading-relaxed">{notice}</p>
          </div>
        </div>

        {/* Right Column: Forecast Timeline + Interactive Google Map + Selected Checkpoint Details */}
        <div className="min-w-0 space-y-4">
          {routes.length > 0 && (
            <ForecastTimelineControl
              offsetHours={forecastOffsetHours}
              departureIso={departureState.status === 'valid' ? departureState.isoString : null}
              forecastTimeIso={forecastTimeIso}
              summary={forecastSummary}
              isLoading={isLoadingForecast}
              errorMessage={forecastError}
              showHeatmap={showHeatmap}
              onChangeOffset={setForecastOffsetHours}
              onToggleHeatmap={() => setShowHeatmap((prev) => !prev)}
            />
          )}

          {hasValidMapsKey ? (
            <RouteMap
              routes={routes}
              selectedRouteId={selectedRouteId}
              recommendedRouteId={verifiedRecommendedRouteId}
              checkpoints={selectedRouteCheckpoints}
              selectedCheckpointId={selectedCheckpoint?.checkpoint_id ?? null}
              showHeatmap={showHeatmap}
              riskByCheckpoint={
                departureState.status === 'valid' && parsedLoadWeight.value !== null
                  ? forecastRiskByCp
                  : riskByCheckpoint
              }
              onSelectRoute={handleSelectRoute}
              onSelectCheckpoint={setSelectedCheckpoint}
            />
          ) : (
            <div className="w-full h-[460px] lg:h-[600px] rounded-lg border border-zinc-800 bg-zinc-950 flex flex-col items-center justify-center px-6 text-center space-y-2">
              <p className="text-sm font-semibold text-zinc-50">Google Map key not configured</p>
              <p className="text-xs text-zinc-400 max-w-md leading-relaxed">
                Set a browser-restricted <span className="font-mono">VITE_GOOGLE_MAPS_API_KEY</span>{' '}
                with Maps JavaScript API enabled in <span className="font-mono">frontend/.env</span>{' '}
                to render the interactive map, route polylines, and checkpoint markers.
              </p>
            </div>
          )}

          {selectedCheckpoint && (() => {
            const isForecastMode = departureState.status === 'valid';
            const activeWeatherResult = isForecastMode
              ? forecastWeatherByCp[selectedCheckpoint.checkpoint_id] ?? null
              : weatherByCheckpoint[selectedCheckpoint.checkpoint_id] ?? null;
            const activeRiskResult = isForecastMode
              ? forecastRiskByCp[selectedCheckpoint.checkpoint_id] ?? null
              : riskByCheckpoint[selectedCheckpoint.checkpoint_id] ?? null;
            return (
              <CheckpointDetailsPanel
                checkpoint={selectedCheckpoint}
                routeIndex={selectedRouteIndex}
                checkpointCount={selectedRouteCheckpoints.length}
                weatherResult={activeWeatherResult}
                isLoadingWeather={isForecastMode ? isLoadingForecast : isLoadingWeather}
                routeWeatherErrorStatus={
                  isForecastMode
                    ? forecastErrorStatus
                    : selectedRouteId
                      ? weatherErrorByRoute[selectedRouteId]?.status ?? null
                      : null
                }
                routeWeatherErrorMessage={
                  isForecastMode
                    ? forecastError
                    : selectedRouteId
                      ? weatherErrorByRoute[selectedRouteId]?.message ?? null
                      : null
                }
                riskResult={activeRiskResult}
                loadWeightLbs={parsedLoadWeight.value}
                isLoadingRisk={isForecastMode ? isLoadingForecast : isLoadingRisk}
                routeRiskErrorMessage={
                  isForecastMode
                    ? forecastError
                    : selectedRouteId
                      ? riskErrorByRoute[selectedRouteId] ?? null
                      : null
                }
                forecastOffsetHours={isForecastMode ? forecastOffsetHours : null}
                forecastTimeViewed={isForecastMode ? forecastTimeIso : null}
                isForecastMode={isForecastMode}
                onClose={() => setSelectedCheckpoint(null)}
              />
            );
          })()}

          {/* Compact marker legend when checkpoints are visible */}
          {selectedRouteCheckpoints.length > 0 && (
            <div className="bg-zinc-950 border border-zinc-800 rounded-lg px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs text-zinc-400">
              <div className="flex flex-wrap items-center gap-4">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-zinc-100" aria-hidden="true" />
                  <span>START (A)</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="h-2.5 w-2.5 rounded-full"
                    style={{ backgroundColor: showHeatmap ? '#64748B' : getRouteColor(selectedRouteIndex) }}
                    aria-hidden="true"
                  />
                  <span>
                    {showHeatmap
                      ? `CHECKPOINTS (${intervalMiles} mi, risk-colored)`
                      : `INTERMEDIATE (${intervalMiles} mi)`}
                  </span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-red-600" aria-hidden="true" />
                  <span>DESTINATION (B)</span>
                </span>
              </div>
              <span className="text-zinc-400">Click any marker for details</span>
            </div>
          )}

          {/* Risk level legend (always uses text labels alongside color swatches) */}
          <div className="bg-zinc-950 border border-zinc-800 rounded-lg px-4 py-2.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-zinc-400">
            <span className="font-semibold text-zinc-300">Risk levels:</span>
            {RISK_LEGEND_ITEMS.map((item) => (
              <span key={item.level} className="inline-flex items-center gap-1.5 whitespace-nowrap">
                <span className={`h-2.5 w-2.5 rounded-full shrink-0 ${item.swatch}`} aria-hidden="true" />
                <span>{item.label}</span>
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* Phase 6: Full-width comparison matrix & deterministic explanation */}
      {!isLoadingRecommendation && recommendation && (
        <div className="space-y-4">
          <RouteComparisonTable
            recommendation={recommendation}
            selectedRouteId={selectedRouteId}
            onSelectRoute={handleSelectRoute}
          />
          <RecommendationExplanation recommendation={recommendation} />
        </div>
      )}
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
