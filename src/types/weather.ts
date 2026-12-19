export type WeatherAvailabilityStatus =
  | 'available'
  | 'forecast_unavailable'
  | 'arrival_time_missing'
  | 'api_error'
  | 'configuration_error';

export interface CheckpointWeatherData {
  temperature_c: number | null;
  feelslike_c: number | null;
  wind_mph: number | null;
  wind_kph: number | null;
  wind_degree: number | null;
  wind_dir: string | null;
  precip_mm: number | null;
  precip_in: number | null;
  snow_cm: number | null;
  chance_of_rain: number | null;
  chance_of_snow: number | null;
  humidity: number | null;
  cloud: number | null;
  vis_km: number | null;
  gust_mph: number | null;
  condition_text: string | null;
  condition_icon: string | null;
  is_day: boolean | null;
  weather_time: string | null;
}

export interface CheckpointWeatherResult {
  checkpoint_id: string;
  latitude: number;
  longitude: number;
  distance_from_start_miles: number;
  estimated_arrival_time: string | null;
  weather_status: WeatherAvailabilityStatus;
  weather: CheckpointWeatherData | null;
  message: string | null;
}

export interface RouteWeatherSummary {
  total_checkpoints: number;
  available: number;
  unavailable: number;
  max_wind_mph: number | null;
  max_wind_kph: number | null;
  max_precip_mm: number | null;
  max_snow_cm: number | null;
  overview: string;
}

export interface RouteWeatherCheckpointInput {
  checkpoint_id: string;
  latitude: number;
  longitude: number;
  distance_from_start_miles: number;
  estimated_arrival_time: string | null;
}

export interface RouteWeatherRequest {
  route_id: string;
  checkpoints: RouteWeatherCheckpointInput[];
}

export interface RouteWeatherApiResponse {
  success: boolean;
  route_id: string;
  weather_summary?: RouteWeatherSummary;
  checkpoints: CheckpointWeatherResult[];
  weather_status?: WeatherAvailabilityStatus;
  error?: string;
  code?: string;
  details?: Record<string, unknown>;
}

export interface RouteWeatherFetchResult {
  success: boolean;
  routeId: string;
  summary: RouteWeatherSummary | null;
  checkpoints: CheckpointWeatherResult[];
  errorStatus: WeatherAvailabilityStatus | null;
  errorMessage: string | null;
  errorCode: string | null;
  httpStatus: number | null;
}

export interface ForecastCheckpointWeatherResult extends CheckpointWeatherResult {
  forecast_time: string;
}

export interface RouteForecastRequest {
  route_id: string;
  departure_datetime: string;
  forecast_offset_hours: number;
  checkpoints: RouteWeatherCheckpointInput[];
}

export interface RouteForecastApiResponse {
  success: boolean;
  route_id: string;
  departure_datetime?: string;
  forecast_offset_hours?: number;
  forecast_time?: string;
  cache_hits?: number;
  upstream_calls?: number;
  weather_summary?: RouteWeatherSummary;
  checkpoints: ForecastCheckpointWeatherResult[];
  weather_status?: WeatherAvailabilityStatus;
  error?: string;
  code?: string;
  details?: Record<string, unknown>;
}

export interface RouteForecastFetchResult {
  success: boolean;
  routeId: string;
  departureDatetime: string | null;
  forecastOffsetHours: number;
  forecastTime: string | null;
  cacheHits: number;
  upstreamCalls: number;
  summary: RouteWeatherSummary | null;
  checkpoints: ForecastCheckpointWeatherResult[];
  errorStatus: WeatherAvailabilityStatus | null;
  errorMessage: string | null;
  errorCode: string | null;
  httpStatus: number | null;
}
