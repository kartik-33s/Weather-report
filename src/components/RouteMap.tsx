import { useEffect, useRef } from 'react';
import {
  AdvancedMarker,
  Map as GoogleMap,
  Pin,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import { getRouteColor, type RouteOption } from '@/src/types/routes';

interface RouteMapProps {
  routes: RouteOption[];
  selectedRouteId: string | null;
  onSelectRoute: (routeId: string) => void;
}

const DEFAULT_CENTER = { lat: 31.35, lng: 76.65 };
const DEFAULT_ZOOM = 7;

interface RoutePolylinesLayerProps {
  routes: RouteOption[];
  selectedRouteId: string | null;
  onSelectRoute: (routeId: string) => void;
}

function RoutePolylinesLayer({
  routes,
  selectedRouteId,
  onSelectRoute,
}: RoutePolylinesLayerProps) {
  const map = useMap();
  const geometryLib = useMapsLibrary('geometry');
  const polylinesRef = useRef<google.maps.Polyline[]>([]);
  const listenersRef = useRef<google.maps.MapsEventListener[]>([]);
  const onSelectRef = useRef(onSelectRoute);

  useEffect(() => {
    onSelectRef.current = onSelectRoute;
  });

  // Render and clean up encoded route polylines whenever routes or selection change.
  useEffect(() => {
    if (!map || !geometryLib) {
      return;
    }

    // Clear previous polylines and click listeners before redrawing.
    listenersRef.current.forEach((listener) => listener.remove());
    listenersRef.current = [];
    polylinesRef.current.forEach((line) => line.setMap(null));
    polylinesRef.current = [];

    let selectedBounds: google.maps.LatLngBounds | null = null;

    routes.forEach((route, index) => {
      if (!route.encoded_polyline) {
        return;
      }

      const path = geometryLib.encoding.decodePath(route.encoded_polyline);
      if (path.length === 0) {
        return;
      }

      const isSelected = route.route_id === selectedRouteId;
      const polyline = new google.maps.Polyline({
        path,
        map,
        geodesic: true,
        strokeColor: getRouteColor(index),
        strokeOpacity: isSelected ? 0.95 : 0.45,
        strokeWeight: isSelected ? 6 : 4,
        zIndex: isSelected ? 10 : 1,
        clickable: true,
      });

      const clickListener = polyline.addListener('click', () => {
        onSelectRef.current(route.route_id);
      });

      polylinesRef.current.push(polyline);
      listenersRef.current.push(clickListener);

      if (isSelected) {
        const bounds = new google.maps.LatLngBounds();
        path.forEach((point) => bounds.extend(point));
        selectedBounds = bounds;
      }
    });

    if (selectedBounds) {
      map.fitBounds(selectedBounds, { top: 48, right: 48, bottom: 48, left: 48 });
    }

    return () => {
      listenersRef.current.forEach((listener) => listener.remove());
      listenersRef.current = [];
      polylinesRef.current.forEach((line) => line.setMap(null));
      polylinesRef.current = [];
    };
  }, [geometryLib, map, routes, selectedRouteId]);

  return null;
}

export function RouteMap({ routes, selectedRouteId, onSelectRoute }: RouteMapProps) {
  const selectedRoute =
    routes.find((route) => route.route_id === selectedRouteId) ?? routes[0] ?? null;

  const originPos = selectedRoute?.origin_location ?? null;
  const destinationPos = selectedRoute?.destination_location ?? null;

  return (
    <div className="w-full h-[460px] lg:h-[620px] rounded-lg overflow-hidden border border-slate-200 bg-slate-100">
      <GoogleMap
        mapId="DEMO_MAP_ID"
        defaultCenter={DEFAULT_CENTER}
        defaultZoom={DEFAULT_ZOOM}
        gestureHandling="greedy"
        mapTypeControl={false}
        streetViewControl={false}
        fullscreenControl={true}
        internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
        style={{ width: '100%', height: '100%' }}
      >
        <RoutePolylinesLayer
          routes={routes}
          selectedRouteId={selectedRoute?.route_id ?? null}
          onSelectRoute={onSelectRoute}
        />

        {originPos && (
          <AdvancedMarker position={originPos} title="Origin">
            <Pin background="#0F172A" borderColor="#FFFFFF" glyphColor="#FFFFFF" glyphText="A" />
          </AdvancedMarker>
        )}

        {destinationPos && (
          <AdvancedMarker position={destinationPos} title="Destination">
            <Pin background="#DC2626" borderColor="#FFFFFF" glyphColor="#FFFFFF" glyphText="B" />
          </AdvancedMarker>
        )}
      </GoogleMap>
    </div>
  );
}
