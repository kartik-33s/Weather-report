import { useState, type FormEvent } from 'react';
import { APIProvider } from '@vis.gl/react-google-maps';
import { AlertTriangle, ArrowUpDown, Info, Loader2, Route as RouteIcon } from 'lucide-react';
import { LocationInput } from '@/src/components/LocationInput';
import { RouteCard } from '@/src/components/RouteCard';
import { RouteMap } from '@/src/components/RouteMap';
import { fetchRouteAlternatives } from '@/src/services/routesService';
import type { RouteOption } from '@/src/types/routes';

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

  const hasValidMapsKey = MAPS_JS_API_KEY.length > 0 && !MAPS_JS_API_KEY.startsWith('MY_');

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

    setIsLoading(true);
    setErrorMessage(null);
    setHasSearched(true);

    const result = await fetchRouteAlternatives({
      origin: trimmedOrigin,
      destination: trimmedDestination,
    });

    setIsLoading(false);

    if (!result.success) {
      setRoutes([]);
      setSelectedRouteId(null);
      setErrorMessage(result.errorMessage ?? 'Unable to compute routes.');
      return;
    }

    setRoutes(result.routes);
    setSelectedRouteId(result.routes[0]?.route_id ?? null);
    if (result.notice) {
      setNotice(result.notice);
    }
  };

  const plannerContent = (
    <div className="space-y-6">
      <div className="space-y-1.5">
        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900">
          Route Planner
        </h1>
        <p className="text-sm text-slate-600">
          Compare up to three driving route alternatives returned by the Google Routes API.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[380px_minmax(0,1fr)] gap-6 items-start">
        {/* Left Rail: Route Form + Route Comparison Cards */}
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

          {/* Error state */}
          {errorMessage && (
            <div
              role="alert"
              className="bg-red-50 border border-red-200 rounded-lg px-4 py-3 flex items-start gap-2.5 text-xs text-red-800"
            >
              <AlertTriangle className="h-4 w-4 text-red-700 shrink-0 mt-0.5" aria-hidden="true" />
              <p className="leading-relaxed">{errorMessage}</p>
            </div>
          )}

          {/* Routes list / Empty state */}
          {routes.length > 0 ? (
            <section aria-label="Available routes" className="space-y-3">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>{routes.length} {routes.length === 1 ? 'route' : 'routes'} available</span>
                <span>Click a card to highlight</span>
              </div>
              {routes.map((route, index) => (
                <RouteCard
                  key={route.route_id}
                  route={route}
                  index={index}
                  isSelected={route.route_id === selectedRouteId}
                  onSelect={setSelectedRouteId}
                />
              ))}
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

        {/* Right Column: Interactive Google Map */}
        <div className="min-w-0">
          {hasValidMapsKey ? (
            <RouteMap
              routes={routes}
              selectedRouteId={selectedRouteId}
              onSelectRoute={setSelectedRouteId}
            />
          ) : (
            <div className="w-full h-[460px] lg:h-[620px] rounded-lg border border-slate-200 bg-white flex flex-col items-center justify-center px-6 text-center space-y-2">
              <p className="text-sm font-semibold text-slate-900">Google Map key not configured</p>
              <p className="text-xs text-slate-500 max-w-md leading-relaxed">
                Set a browser-restricted <span className="font-mono">VITE_GOOGLE_MAPS_API_KEY</span>{' '}
                with Maps JavaScript API enabled in <span className="font-mono">frontend/.env</span>{' '}
                to render the interactive map and route polylines.
              </p>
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
