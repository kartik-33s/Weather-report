import { useCallback, useEffect, useRef, useState } from 'react';
import { useMapsLibrary } from '@vis.gl/react-google-maps';

interface UseAutocompleteResult {
  suggestions: string[];
  isLoading: boolean;
  resetSession: () => void;
}

/**
 * Debounced Places API (New) autocomplete suggestions hook using session tokens.
 * Gracefully returns empty suggestions on errors so manual location entry always works.
 */
export function useAutocompleteSuggestions(
  inputValue: string,
  isEnabled: boolean,
): UseAutocompleteResult {
  const placesLib = useMapsLibrary('places');
  const sessionTokenRef = useRef<google.maps.places.AutocompleteSessionToken | null>(null);
  const lastFetchedKeyRef = useRef<string | null>(null);

  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(false);

  const trimmed = inputValue.trim();

  useEffect(() => {
    if (!isEnabled || !placesLib || trimmed.length < 3) {
      setSuggestions((prev) => (prev.length > 0 ? [] : prev));
      setIsLoading(false);
      if (trimmed.length === 0) {
        lastFetchedKeyRef.current = null;
      }
      return;
    }

    if (lastFetchedKeyRef.current === trimmed) {
      return;
    }

    let cancelled = false;
    const timerId = window.setTimeout(() => {
      if (cancelled) {
        return;
      }
      lastFetchedKeyRef.current = trimmed;

      const { AutocompleteSessionToken, AutocompleteSuggestion } = placesLib;
      if (!sessionTokenRef.current) {
        sessionTokenRef.current = new AutocompleteSessionToken();
      }

      setIsLoading(true);
      AutocompleteSuggestion.fetchAutocompleteSuggestions({
        input: trimmed,
        sessionToken: sessionTokenRef.current,
      })
        .then((response) => {
          if (cancelled) {
            return;
          }
          const items = response.suggestions
            .map((item) => item.placePrediction?.text?.toString() ?? '')
            .filter((text) => text.length > 0)
            .slice(0, 5);
          setSuggestions(items);
          setIsLoading(false);
        })
        .catch(() => {
          if (cancelled) {
            return;
          }
          // Fall back silently to manual entry without auto-retrying
          setSuggestions([]);
          setIsLoading(false);
        });
    }, 300);

    return () => {
      cancelled = true;
      window.clearTimeout(timerId);
    };
  }, [isEnabled, placesLib, trimmed]);

  const resetSession = useCallback(() => {
    sessionTokenRef.current = null;
    setSuggestions([]);
  }, []);

  return { suggestions, isLoading, resetSession };
}
