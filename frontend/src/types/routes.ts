export interface LatLngPoint {
  lat: number;
  lng: number;
}

export interface RouteOption {
  route_id: string;
  distance_meters: number;
  duration_seconds: number;
  distance_text: string;
  duration_text: string;
  encoded_polyline: string;
  summary: string;
  route_labels?: string[];
  origin_location?: LatLngPoint | null;
  destination_location?: LatLngPoint | null;
}

export interface RoutesRequest {
  origin: string;
  destination: string;
}

export interface RoutesApiResponse {
  success: boolean;
  routes: RouteOption[];
  notice?: string;
  error?: string;
  code?: string;
  details?: Record<string, string[]>;
}

export interface RoutesFetchResult {
  success: boolean;
  routes: RouteOption[];
  notice: string | null;
  errorMessage: string | null;
  errorCode: string | null;
  httpStatus: number | null;
}

export const ROUTE_COLORS = ['#1D4ED8', '#0F766E', '#B45309'] as const;

export function getRouteColor(index: number): string {
  return ROUTE_COLORS[index % ROUTE_COLORS.length];
}
