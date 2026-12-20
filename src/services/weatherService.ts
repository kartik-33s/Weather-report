import axios from 'axios';
import { apiClient } from '@/src/services/apiClient';
import type {
  RouteForecastApiResponse,
  RouteForecastFetchResult,
  RouteForecastRequest,
  RouteWeatherApiResponse,
  RouteWeatherFetchResult,
  RouteWeatherRequest,
} from '@/src/types/weather';

const WEATHER_REQUEST_TIMEOUT_MS = 45000;

/**
 * Call backend POST /api/weather/route/ via Axios.
 * Never calls WeatherAPI directly from the browser so WEATHERAPI_KEY remains server-side.
 */
export async function fetchRouteWeather(
  request: RouteWeatherRequest,
  signal?: AbortSignal,
): Promise<RouteWeatherFetchResult> {
  try {
    const response = await apiClient.post<RouteWeatherApiResponse>(
      '/api/weather/route/',
      request,
      { timeout: WEATHER_REQUEST_TIMEOUT_MS, signal },
    );
    const data = response.data;

    return {
      success: Boolean(data?.success),
      routeId: data?.route_id ?? request.route_id,
      summary: data?.weather_summary ?? null,
      checkpoints: Array.isArray(data?.checkpoints) ? data.checkpoints : [],
      errorStatus: data?.success ? null : data?.weather_status ?? 'api_error',
      errorMessage: data?.success ? null : data?.error ?? 'Unable to retrieve route weather.',
      errorCode: data?.code ?? null,
      httpStatus: response.status,
    };
  } catch (error: unknown) {
    if (axios.isCancel(error)) {
      return {
        success: false,
        routeId: request.route_id,
        summary: null,
        checkpoints: [],
        errorStatus: null,
        errorMessage: null,
        errorCode: 'CANCELED',
        httpStatus: null,
      };
    }

    if (axios.isAxiosError<RouteWeatherApiResponse>(error)) {
      const body = error.response?.data;
      const fallbackMessage =
        error.code === 'ECONNABORTED'
          ? 'Weather request timed out. Routes and checkpoints remain available.'
          : 'Unable to reach the weather service. Routes and checkpoints remain available.';

      return {
        success: false,
        routeId: request.route_id,
        summary: null,
        checkpoints: [],
        errorStatus:
          body?.weather_status ??
          (error.response?.status === 503 ? 'configuration_error' : 'api_error'),
        errorMessage: body?.error ?? fallbackMessage,
        errorCode: body?.code ?? null,
        httpStatus: error.response?.status ?? null,
      };
    }

    return {
      success: false,
      routeId: request.route_id,
      summary: null,
      checkpoints: [],
      errorStatus: 'api_error',
      errorMessage: 'Unexpected error occurred while retrieving route weather.',
      errorCode: null,
      httpStatus: null,
    };
  }
}

/**
 * Call backend POST /api/weather/route-forecast/ for Phase 7 0-48h slider visualization.
 * Reuses server-side coordinate-grid cache so slider changes avoid redundant upstream calls.
 */
export async function fetchRouteForecast(
  request: RouteForecastRequest,
  signal?: AbortSignal,
): Promise<RouteForecastFetchResult> {
  try {
    const response = await apiClient.post<RouteForecastApiResponse>(
      '/api/weather/route-forecast/',
      request,
      { timeout: WEATHER_REQUEST_TIMEOUT_MS, signal },
    );
    const data = response.data;

    return {
      success: Boolean(data?.success),
      routeId: data?.route_id ?? request.route_id,
      departureDatetime: data?.departure_datetime ?? request.departure_datetime,
      forecastOffsetHours: data?.forecast_offset_hours ?? request.forecast_offset_hours,
      forecastTime: data?.forecast_time ?? null,
      cacheHits: data?.cache_hits ?? 0,
      upstreamCalls: data?.upstream_calls ?? 0,
      summary: data?.weather_summary ?? null,
      checkpoints: Array.isArray(data?.checkpoints) ? data.checkpoints : [],
      errorStatus: data?.success ? null : data?.weather_status ?? 'api_error',
      errorMessage: data?.success ? null : data?.error ?? 'Unable to retrieve route forecast.',
      errorCode: data?.code ?? null,
      httpStatus: response.status,
    };
  } catch (error: unknown) {
    if (axios.isCancel(error)) {
      return {
        success: false,
        routeId: request.route_id,
        departureDatetime: request.departure_datetime,
        forecastOffsetHours: request.forecast_offset_hours,
        forecastTime: null,
        cacheHits: 0,
        upstreamCalls: 0,
        summary: null,
        checkpoints: [],
        errorStatus: null,
        errorMessage: null,
        errorCode: 'CANCELED',
        httpStatus: null,
      };
    }

    if (axios.isAxiosError<RouteForecastApiResponse>(error)) {
      const body = error.response?.data;
      const fallbackMessage =
        error.code === 'ECONNABORTED'
          ? 'Forecast request timed out. Please try again.'
          : 'Unable to reach the forecast service.';

      return {
        success: false,
        routeId: request.route_id,
        departureDatetime: request.departure_datetime,
        forecastOffsetHours: request.forecast_offset_hours,
        forecastTime: null,
        cacheHits: 0,
        upstreamCalls: 0,
        summary: null,
        checkpoints: [],
        errorStatus:
          body?.weather_status ??
          (error.response?.status === 503 ? 'configuration_error' : 'api_error'),
        errorMessage: body?.error ?? fallbackMessage,
        errorCode: body?.code ?? null,
        httpStatus: error.response?.status ?? null,
      };
    }

    return {
      success: false,
      routeId: request.route_id,
      departureDatetime: request.departure_datetime,
      forecastOffsetHours: request.forecast_offset_hours,
      forecastTime: null,
      cacheHits: 0,
      upstreamCalls: 0,
      summary: null,
      checkpoints: [],
      errorStatus: 'api_error',
      errorMessage: 'Unexpected error occurred while retrieving route forecast.',
      errorCode: null,
      httpStatus: null,
    };
  }
}
