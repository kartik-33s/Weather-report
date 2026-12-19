import { useCallback, useEffect, useRef, useState } from 'react';
import { useMapsLibrary } from '@vis.gl/react-google-maps';
import type { SelectedPlace } from '@/src/types/routes';

export interface AutocompletePlaceOption {
  place_id: string;
  main_text: string;
  secondary_text: string;
  full_text: string;
  prediction: google.maps.places.PlacePrediction;
}

interface UseAutocompleteResult {
  suggestions: AutocompletePlaceOption[];
  isLoading: boolean;
  isResolvingPlace: boolean;
  hasSearched: boolean;
  error: string | null;
  selectSuggestion: (option: AutocompletePlaceOption) => Promise<SelectedPlace | null>;
  resetSession: () => void;
}

const MIN_QUERY_LENGTH = 3;
const DEBOUNCE_MS = 300;
const MAX_SUGGESTIONS = 5;

function isQuotaError(err: unknown): boolean {
  const message =
    err instanceof Error ? err.message : typeof err === 'string' ? err : JSON.stringify(err ?? '');
  return /OVER_QUERY_LIMIT|RESOURCE_EXHAUSTED|quota|429/i.test(message);
}

function getPlacesErrorMessage(err: unknown, fallback: string): string {
  if (isQuotaError(err)) {
    return 'Google Places quota limit reached. Please wait a moment and try again.';
  }
  const message = err instanceof Error ? err.message : '';
  if (/REQUEST_DENIED|PERMISSION_DENIED|ApiNotActivatedMapError|403/i.test(message)) {
    return 'Places API (New) is not enabled or key restrictions block this origin.';
  }
  return fallback;
}

/**
 * Debounced Google Places API (New) autocomplete hook with session tokens,
 * stale-response protection, and Place Details coordinate resolution.
 */
export function useAutocompleteSuggestions(
  inputValue: string,
  isEnabled: boolean,
): UseAutocompleteResult {
  const placesLib = useMapsLibrary('places');
  const sessionTokenRef = useRef<google.maps.places.AutocompleteSessionToken | null>(null);
  const lastFetchedKeyRef = useRef<string | null>(null);
  const requestIdRef = useRef(0);

  const [suggestions, setSuggestions] = useState<AutocompletePlaceOption[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isResolvingPlace, setIsResolvingPlace] = useState<boolean>(false);
  const [hasSearched, setHasSearched] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const trimmed = inputValue.trim();

  useEffect(() => {
    if (!isEnabled || !placesLib || trimmed.length < MIN_QUERY_LENGTH) {
      requestIdRef.current += 1;
      setSuggestions((prev) => (prev.length > 0 ? [] : prev));
      setIsLoading(false);
      setHasSearched(false);
      setError(null);
      if (trimmed.length < MIN_QUERY_LENGTH) {
        lastFetchedKeyRef.current = null;
      }
      return;
    }

    if (lastFetchedKeyRef.current === trimmed) {
      return;
    }

    const requestId = ++requestIdRef.current;
    const timerId = window.setTimeout(() => {
      if (requestId !== requestIdRef.current) {
        return;
      }
      lastFetchedKeyRef.current = trimmed;

      const { AutocompleteSessionToken, AutocompleteSuggestion } = placesLib;
      if (!sessionTokenRef.current) {
        sessionTokenRef.current = new AutocompleteSessionToken();
      }

      setIsLoading(true);
      setError(null);

      AutocompleteSuggestion.fetchAutocompleteSuggestions({
        input: trimmed,
        sessionToken: sessionTokenRef.current,
      })
        .then((response) => {
          if (requestId !== requestIdRef.current) {
            return;
          }
          const options: AutocompletePlaceOption[] = [];
          for (const item of response.suggestions ?? []) {
            const prediction = item.placePrediction;
            if (!prediction) {
              continue;
            }
            const fullText = prediction.text?.toString().trim() ?? '';
            const mainText = prediction.mainText?.toString().trim() || fullText;
            const secondaryText = prediction.secondaryText?.toString().trim() ?? '';
            const placeId = prediction.placeId?.trim() ?? '';
            if (!mainText || !placeId) {
              continue;
            }
            options.push({
              place_id: placeId,
              main_text: mainText,
              secondary_text: secondaryText,
              full_text: fullText || (secondaryText ? `${mainText}, ${secondaryText}` : mainText),
              prediction,
            });
            if (options.length >= MAX_SUGGESTIONS) {
              break;
            }
          }
          setSuggestions(options);
          setHasSearched(true);
          setIsLoading(false);
        })
        .catch((err: unknown) => {
          if (requestId !== requestIdRef.current) {
            return;
          }
          if (isQuotaError(err)) {
            window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
          }
          setSuggestions([]);
          setHasSearched(true);
          setError(
            getPlacesErrorMessage(
              err,
              'Unable to load location suggestions right now. Please try again.',
            ),
          );
          setIsLoading(false);
        });
    }, DEBOUNCE_MS);

    return () => {
      window.clearTimeout(timerId);
    };
  }, [isEnabled, placesLib, trimmed]);

  const resetSession = useCallback(() => {
    requestIdRef.current += 1;
    sessionTokenRef.current = null;
    lastFetchedKeyRef.current = null;
    setSuggestions([]);
    setIsLoading(false);
    setHasSearched(false);
    setError(null);
  }, []);

  const selectSuggestion = useCallback(
    async (option: AutocompletePlaceOption): Promise<SelectedPlace | null> => {
      requestIdRef.current += 1;
      setIsResolvingPlace(true);
      setError(null);

      try {
        const place = option.prediction.toPlace();
        // Calling fetchFields() automatically attaches and closes the active session token.
        await place.fetchFields({
          fields: ['id', 'displayName', 'formattedAddress', 'location'],
        });

        const location = place.location;
        const latitude = location ? location.lat() : Number.NaN;
        const longitude = location ? location.lng() : Number.NaN;
        if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
          throw new Error('Selected place is missing geographic coordinates.');
        }

        const selected: SelectedPlace = {
          place_id: place.id?.trim() || option.place_id,
          name: place.displayName?.trim() || option.main_text,
          formatted_address: place.formattedAddress?.trim() || option.full_text,
          latitude,
          longitude,
        };

        // Start a fresh session token on the next autocomplete interaction.
        sessionTokenRef.current = null;
        lastFetchedKeyRef.current = selected.formatted_address;
        setSuggestions([]);
        setHasSearched(false);
        setIsLoading(false);
        setIsResolvingPlace(false);
        return selected;
      } catch (err: unknown) {
        if (isQuotaError(err)) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        sessionTokenRef.current = null;
        setIsResolvingPlace(false);
        setError(
          getPlacesErrorMessage(
            err,
            'Could not load coordinates for that location. Please select another suggestion.',
          ),
        );
        return null;
      }
    },
    [],
  );

  return {
    suggestions,
    isLoading,
    isResolvingPlace,
    hasSearched,
    error,
    selectSuggestion,
    resetSession,
  };
}
