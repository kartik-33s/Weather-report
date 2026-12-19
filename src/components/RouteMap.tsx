import { useEffect, useRef } from 'react';
import {
  AdvancedMarker,
  Map as GoogleMap,
  Pin,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import type { CheckpointRiskResult, RiskDisplayLevel } from '@/src/types/risk';
import { getRouteColor, type RouteOption } from '@/src/types/routes';
import type { CheckpointItem } from '@/src/types/checkpoints';

export const RISK_HEATMAP_COLORS: Record<RiskDisplayLevel, string> = {
  low: '#16A34A',        // Green
  moderate: '#EAB308',   // Yellow
  high: '#F97316',       // Orange
  severe: '#DC2626',     // Red
  no_travel: '#7F1D1D',  // Dark Red
  unavailable: '#94A3B8', // Grey
};

const RISK_HEATMAP_LABELS: Record<RiskDisplayLevel, string> = {
  low: 'Low',
  moderate: 'Moderate',
  high: 'High',
  severe: 'Severe',
  no_travel: 'No Travel',
  unavailable: 'Unavailable',
};

function getCheckpointRiskLevel(
  cp: CheckpointItem,
  riskByCheckpoint: Record<string, CheckpointRiskResult>,
): RiskDisplayLevel {
  const risk = riskByCheckpoint[cp.checkpoint_id];
  if (!risk || risk.risk_status === 'unavailable' || !risk.final_risk) {
    return 'unavailable';
  }
  return risk.final_risk;
}

interface RouteMapProps {
  routes: RouteOption[];
  selectedRouteId: string | null;
  recommendedRouteId?: string | null;
  checkpoints: CheckpointItem[];
  selectedCheckpointId: string | null;
  showHeatmap?: boolean;
  riskByCheckpoint?: Record<string, CheckpointRiskResult>;
  onSelectRoute: (routeId: string) => void;
  onSelectCheckpoint: (checkpoint: CheckpointItem) => void;
}

const DEFAULT_CENTER = { lat: 31.35, lng: 76.65 };
const DEFAULT_ZOOM = 7;

interface RoutePolylinesLayerProps {
  routes: RouteOption[];
  selectedRouteId: string | null;
  recommendedRouteId: string | null;
  checkpoints: CheckpointItem[];
  showHeatmap: boolean;
  riskByCheckpoint: Record<string, CheckpointRiskResult>;
  onSelectRoute: (routeId: string) => void;
}

function approxDistSq(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const dLat = aLat - bLat;
  const dLng = aLng - bLng;
  return dLat * dLat + dLng * dLng;
}

function computeCircleRadiusMeters(checkpoints: CheckpointItem[]): number {
  if (checkpoints.length < 2) {
    return 6000;
  }
  const lastDistMiles = checkpoints[checkpoints.length - 1].distance_from_origin_miles;
  const avgStepMiles = lastDistMiles / Math.max(1, checkpoints.length - 1);
  // Keep translucent glow discs readable without turning dense 10-mile routes muddy.
  const radiusMeters = avgStepMiles * 1609.344 * 0.28;
  return Math.max(2500, Math.min(18000, radiusMeters));
}

function RoutePolylinesLayer({
  routes,
  selectedRouteId,
  recommendedRouteId,
  checkpoints,
  showHeatmap,
  riskByCheckpoint,
  onSelectRoute,
}: RoutePolylinesLayerProps) {
  const map = useMap();
  const geometryLib = useMapsLibrary('geometry');
  const overlaysRef = useRef<Array<google.maps.Polyline | google.maps.Circle>>([]);
  const listenersRef = useRef<google.maps.MapsEventListener[]>([]);
  const lastFittedRouteIdRef = useRef<string | null>(null);
  const onSelectRef = useRef(onSelectRoute);

  useEffect(() => {
    onSelectRef.current = onSelectRoute;
  });

  // Render base route polylines and heatmap overlay along the selected route.
  useEffect(() => {
    if (!map || !geometryLib) {
      return;
    }

    listenersRef.current.forEach((listener) => listener.remove());
    listenersRef.current = [];
    overlaysRef.current.forEach((overlay) => overlay.setMap(null));
    overlaysRef.current = [];

    let selectedBounds: google.maps.LatLngBounds | null = null;
    let selectedPath: google.maps.LatLng[] = [];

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
      const isHeatmapActiveOnRoute = isSelected && showHeatmap && checkpoints.length > 0;

      const polyline = new google.maps.Polyline({
        path,
        map,
        geodesic: true,
        strokeColor: isRecommended ? '#047857' : isHeatmapActiveOnRoute ? '#0F172A' : getRouteColor(index),
        strokeOpacity: isHeatmapActiveOnRoute ? 0.55 : isSelected ? 0.95 : isRecommended ? 0.78 : 0.4,
        strokeWeight: isHeatmapActiveOnRoute ? 9 : isSelected ? 6 : isRecommended ? 5 : 4,
        zIndex: isSelected ? 10 : isRecommended ? 8 : 1,
        clickable: true,
      });

      const clickListener = polyline.addListener('click', () => {
        onSelectRef.current(route.route_id);
      });

      overlaysRef.current.push(polyline);
      listenersRef.current.push(clickListener);

      if (isSelected) {
        selectedPath = path;
        const bounds = new google.maps.LatLngBounds();
        path.forEach((point) => bounds.extend(point));
        selectedBounds = bounds;
      }
    });

    // Draw color-coded weather heatmap corridor segments + soft radial circles along selected route.
    if (showHeatmap && checkpoints.length > 0 && selectedPath.length > 1) {
      // Map each checkpoint to its closest index along the decoded road polyline.
      const cpPathIndices: number[] = [];
      let searchStart = 0;
      checkpoints.forEach((cp) => {
        let bestIdx = searchStart;
        let bestDist = Infinity;
        for (let i = searchStart; i < selectedPath.length; i += 1) {
          const p = selectedPath[i];
          const d = approxDistSq(p.lat(), p.lng(), cp.latitude, cp.longitude);
          if (d < bestDist) {
            bestDist = d;
            bestIdx = i;
          }
        }
        cpPathIndices.push(bestIdx);
        searchStart = bestIdx;
      });

      // Split the road polyline at midpoints between consecutive checkpoints so each segment matches Phase 5 risk.
      for (let i = 0; i < checkpoints.length; i += 1) {
        const startIdx = i === 0 ? 0 : Math.floor((cpPathIndices[i - 1] + cpPathIndices[i]) / 2);
        const endIdx =
          i === checkpoints.length - 1
            ? selectedPath.length - 1
            : Math.floor((cpPathIndices[i] + cpPathIndices[i + 1]) / 2);

        const segPath = selectedPath.slice(startIdx, Math.max(startIdx + 1, endIdx) + 1);
        if (segPath.length >= 2) {
          const level = getCheckpointRiskLevel(checkpoints[i], riskByCheckpoint);
          const color = RISK_HEATMAP_COLORS[level];
          const segLine = new google.maps.Polyline({
            path: segPath,
            map,
            geodesic: true,
            strokeColor: color,
            strokeOpacity: level === 'unavailable' ? 0.78 : 0.92,
            strokeWeight: 6,
            zIndex: level === 'no_travel' ? 18 : level === 'severe' ? 17 : 15,
            clickable: true,
          });
          const segClick = segLine.addListener('click', () => {
            if (selectedRouteId) {
              onSelectRef.current(selectedRouteId);
            }
          });
          overlaysRef.current.push(segLine);
          listenersRef.current.push(segClick);
        }
      }

      // Soft translucent glow circles around checkpoints (skip dense clustering via adaptive radius).
      const radiusMeters = computeCircleRadiusMeters(checkpoints);
      checkpoints.forEach((cp) => {
        const level = getCheckpointRiskLevel(cp, riskByCheckpoint);
        const color = RISK_HEATMAP_COLORS[level];
        const circle = new google.maps.Circle({
          map,
          center: { lat: cp.latitude, lng: cp.longitude },
          radius: radiusMeters,
          fillColor: color,
          fillOpacity: level === 'unavailable' ? 0.14 : level === 'no_travel' ? 0.28 : 0.2,
          strokeColor: color,
          strokeOpacity: 0.32,
          strokeWeight: 1,
          clickable: false,
          zIndex: level === 'no_travel' ? 7 : level === 'severe' ? 6 : 5,
        });
        overlaysRef.current.push(circle);
      });
    }

    // Fit map bounds only when switching routes (never yank the camera while scrubbing the slider).
    const routeChanged = selectedRouteId !== lastFittedRouteIdRef.current;
    if (selectedBounds && routeChanged) {
      map.fitBounds(selectedBounds, { top: 48, right: 48, bottom: 48, left: 48 });
      lastFittedRouteIdRef.current = selectedRouteId;
    }

    return () => {
      listenersRef.current.forEach((listener) => listener.remove());
      listenersRef.current = [];
      overlaysRef.current.forEach((overlay) => overlay.setMap(null));
      overlaysRef.current = [];
    };
  }, [checkpoints, geometryLib, map, recommendedRouteId, riskByCheckpoint, routes, selectedRouteId, showHeatmap]);

  return null;
}

export function RouteMap({
  routes,
  selectedRouteId,
  recommendedRouteId = null,
  checkpoints,
  selectedCheckpointId,
  showHeatmap = false,
  riskByCheckpoint = {},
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
          checkpoints={checkpoints}
          showHeatmap={showHeatmap}
          riskByCheckpoint={riskByCheckpoint}
          onSelectRoute={onSelectRoute}
        />

        {/* Render checkpoint markers for the selected route only to keep the map uncluttered */}
        {hasCheckpoints ? (
          checkpoints.map((cp) => {
            const isActive = cp.checkpoint_id === selectedCheckpointId;
            const riskLevel = getCheckpointRiskLevel(cp, riskByCheckpoint);
            const dotColor = showHeatmap ? RISK_HEATMAP_COLORS[riskLevel] : routeColor;
            const tooltip = showHeatmap
              ? `#${cp.sequence_number} (${cp.checkpoint_type}) — ${cp.distance_from_origin_miles.toFixed(1)} mi · Risk: ${RISK_HEATMAP_LABELS[riskLevel]}`
              : `#${cp.sequence_number} (${cp.checkpoint_type}) — ${cp.distance_from_origin_miles.toFixed(1)} mi`;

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
                    borderColor={isActive ? '#38BDF8' : showHeatmap ? dotColor : '#FFFFFF'}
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
                    borderColor={isActive ? '#FDE047' : showHeatmap ? dotColor : '#FFFFFF'}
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
                    isActive
                      ? 'h-5 w-5 border-slate-900 scale-110'
                      : 'h-3.5 w-3.5 border-white hover:scale-125'
                  }`}
                  style={{ backgroundColor: isActive ? '#FFFFFF' : dotColor }}
                >
                  {isActive && (
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: dotColor }}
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
