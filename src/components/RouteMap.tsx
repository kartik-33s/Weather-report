import { useEffect, useRef } from 'react';
import {
  AdvancedMarker,
  Map as GoogleMap,
  Pin,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import { getRouteColor, type RouteOption } from '@/src/types/routes';
import type { CheckpointItem } from '@/src/types/checkpoints';

interface RouteMapProps {
  routes: RouteOption[];
  selectedRouteId: string | null;
  recommendedRouteId?: string | null;
  checkpoints: CheckpointItem[];
  selectedCheckpointId: string | null;
  onSelectRoute: (routeId: string) => void;
  onSelectCheckpoint: (checkpoint: CheckpointItem) => void;
}

const DEFAULT_CENTER = { lat: 31.35, lng: 76.65 };
const DEFAULT_ZOOM = 7;

interface RoutePolylinesLayerProps {
  routes: RouteOption[];
  selectedRouteId: string | null;
  recommendedRouteId: string | null;
  onSelectRoute: (routeId: string) => void;
}

function RoutePolylinesLayer({
  routes,
  selectedRouteId,
  recommendedRouteId,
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
      const isRecommended = Boolean(recommendedRouteId && route.route_id === recommendedRouteId);
      const polyline = new google.maps.Polyline({
        path,
        map,
        geodesic: true,
        strokeColor: isRecommended ? '#047857' : getRouteColor(index),
        strokeOpacity: isSelected ? 0.95 : isRecommended ? 0.78 : 0.4,
        strokeWeight: isSelected ? 6 : isRecommended ? 5 : 4,
        zIndex: isSelected ? 12 : isRecommended ? 8 : 1,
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
  }, [geometryLib, map, recommendedRouteId, routes, selectedRouteId]);

  return null;
}

export function RouteMap({
  routes,
  selectedRouteId,
  recommendedRouteId = null,
  checkpoints,
  selectedCheckpointId,
  onSelectRoute,
  onSelectCheckpoint,
}: RouteMapProps) {
  const selectedIndex = Math.max(
    0,
    routes.findIndex((route) => route.route_id === selectedRouteId),
  );
  const selectedRoute = routes[selectedIndex] ?? routes[0] ?? null;
  const routeColor = getRouteColor(selectedIndex);

  const hasCheckpoints = checkpoints.length > 0;
  const originPos = selectedRoute?.origin_location ?? null;
  const destinationPos = selectedRoute?.destination_location ?? null;

  return (
    <div className="w-full h-[460px] lg:h-[600px] rounded-lg overflow-hidden border border-slate-200 bg-slate-100">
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
          recommendedRouteId={recommendedRouteId}
          onSelectRoute={onSelectRoute}
        />

        {/* Render checkpoint markers for the selected route only to keep the map uncluttered */}
        {hasCheckpoints ? (
          checkpoints.map((cp) => {
            const isActive = cp.checkpoint_id === selectedCheckpointId;
            const tooltip = `#${cp.sequence_number} (${cp.checkpoint_type}) — ${cp.distance_from_origin_miles.toFixed(1)} mi`;

            if (cp.checkpoint_type === 'START') {
              return (
                <AdvancedMarker
                  key={cp.checkpoint_id}
                  position={{ lat: cp.latitude, lng: cp.longitude }}
                  title={tooltip}
                  zIndex={isActive ? 50 : 30}
                  onClick={() => onSelectCheckpoint(cp)}
                >
                  <Pin
                    background="#0F172A"
                    borderColor={isActive ? '#38BDF8' : '#FFFFFF'}
                    glyphColor="#FFFFFF"
                    glyphText="A"
                    scale={isActive ? 1.15 : 1}
                  />
                </AdvancedMarker>
              );
            }

            if (cp.checkpoint_type === 'DESTINATION') {
              return (
                <AdvancedMarker
                  key={cp.checkpoint_id}
                  position={{ lat: cp.latitude, lng: cp.longitude }}
                  title={tooltip}
                  zIndex={isActive ? 50 : 30}
                  onClick={() => onSelectCheckpoint(cp)}
                >
                  <Pin
                    background="#DC2626"
                    borderColor={isActive ? '#FDE047' : '#FFFFFF'}
                    glyphColor="#FFFFFF"
                    glyphText="B"
                    scale={isActive ? 1.15 : 1}
                  />
                </AdvancedMarker>
              );
            }

            return (
              <AdvancedMarker
                key={cp.checkpoint_id}
                position={{ lat: cp.latitude, lng: cp.longitude }}
                title={tooltip}
                zIndex={isActive ? 45 : 20}
                onClick={() => onSelectCheckpoint(cp)}
              >
                <div
                  className={`rounded-full border-2 shadow-sm flex items-center justify-center transition-transform ${
                    isActive ? 'h-5 w-5 border-slate-900 scale-110' : 'h-3.5 w-3.5 border-white hover:scale-125'
                  }`}
                  style={{ backgroundColor: isActive ? '#FFFFFF' : routeColor }}
                >
                  {isActive && (
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: routeColor }}
                    />
                  )}
                </div>
              </AdvancedMarker>
            );
          })
        ) : (
          <>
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
          </>
        )}
      </GoogleMap>
    </div>
  );
}
