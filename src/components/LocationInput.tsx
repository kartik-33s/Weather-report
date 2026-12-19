import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { AlertTriangle, CheckCircle2, Loader2, MapPin, X } from 'lucide-react';
import {
  useAutocompleteSuggestions,
  type AutocompletePlaceOption,
} from '@/src/hooks/useAutocompleteSuggestions';
import type { SelectedPlace } from '@/src/types/routes';

interface LocationInputProps {
  label: string;
  placeholder: string;
  value: string;
  selectedPlace: SelectedPlace | null;
  markerLetter: 'A' | 'B';
  onChange: (value: string) => void;
  onSelectPlace: (place: SelectedPlace | null) => void;
  enableAutocomplete: boolean;
  validationError?: string | null;
  disabled?: boolean;
}

export function LocationInput({
  label,
  placeholder,
  value,
  selectedPlace,
  markerLetter,
  onChange,
  onSelectPlace,
  enableAutocomplete,
  validationError = null,
  disabled = false,
}: LocationInputProps) {
  const inputId = useId();
  const listboxId = useId();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState<number>(-1);

  const shouldQuery = enableAutocomplete && isOpen && !selectedPlace && !disabled;
  const {
    suggestions,
    isLoading,
    isResolvingPlace,
    hasSearched,
    error: apiError,
    selectSuggestion,
    resetSession,
  } = useAutocompleteSuggestions(value, shouldQuery);

  // Close dropdown when clicking outside the combobox container.
  useEffect(() => {
    const handleOutsideMouseDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
        setActiveIndex(-1);
      }
    };
    document.addEventListener('mousedown', handleOutsideMouseDown);
    return () => document.removeEventListener('mousedown', handleOutsideMouseDown);
  }, []);

  // Reset highlighted row whenever the suggestions list updates.
  useEffect(() => {
    setActiveIndex(-1);
  }, [suggestions]);

  const trimmed = value.trim();
  const showNoResults =
    hasSearched && !isLoading && !apiError && suggestions.length === 0 && trimmed.length >= 3;
  const showDropdown =
    isOpen &&
    !selectedPlace &&
    enableAutocomplete &&
    !disabled &&
    (isLoading || isResolvingPlace || Boolean(apiError) || suggestions.length > 0 || showNoResults);

  const handleChooseOption = async (option: AutocompletePlaceOption) => {
    if (isResolvingPlace) {
      return;
    }
    const resolved = await selectSuggestion(option);
    if (resolved) {
      onChange(resolved.formatted_address);
      onSelectPlace(resolved);
      setIsOpen(false);
      setActiveIndex(-1);
    }
  };

  const handleClear = () => {
    onChange('');
    onSelectPlace(null);
    resetSession();
    setActiveIndex(-1);
    setIsOpen(true);
    inputRef.current?.focus();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      if (isOpen) {
        event.preventDefault();
        setIsOpen(false);
        setActiveIndex(-1);
      }
      return;
    }

    if (event.key === 'ArrowDown') {
      if (!isOpen) {
        setIsOpen(true);
        return;
      }
      if (suggestions.length > 0) {
        event.preventDefault();
        setActiveIndex((prev) => (prev + 1) % suggestions.length);
      }
      return;
    }

    if (event.key === 'ArrowUp') {
      if (!isOpen) {
        setIsOpen(true);
        return;
      }
      if (suggestions.length > 0) {
        event.preventDefault();
        setActiveIndex((prev) => (prev <= 0 ? suggestions.length - 1 : prev - 1));
      }
      return;
    }

    if (event.key === 'Enter' && showDropdown && activeIndex >= 0 && suggestions[activeIndex]) {
      event.preventDefault();
      void handleChooseOption(suggestions[activeIndex]);
    }
  };

  const hasError = Boolean(validationError);
  const errorId = `${inputId}-error`;
  const statusId = `${inputId}-status`;
  const activeOptionId =
    activeIndex >= 0 && suggestions[activeIndex] ? `${listboxId}-option-${activeIndex}` : undefined;

  return (
    <div ref={containerRef} className="relative space-y-1.5">
      <label htmlFor={inputId} className="flex items-center justify-between text-xs font-medium text-slate-700">
        <span>{label}</span>
        <span className="font-mono text-[11px] text-slate-400">Point {markerLetter}</span>
      </label>

      <div className="relative">
        {isLoading || isResolvingPlace ? (
          <Loader2
            className="h-4 w-4 text-blue-700 animate-spin absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
        ) : selectedPlace ? (
          <CheckCircle2
            className="h-4 w-4 text-emerald-600 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
        ) : (
          <MapPin
            className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
        )}

        <input
          ref={inputRef}
          id={inputId}
          type="text"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={showDropdown}
          aria-controls={showDropdown ? listboxId : undefined}
          aria-activedescendant={showDropdown ? activeOptionId : undefined}
          aria-invalid={hasError}
          aria-describedby={hasError ? errorId : selectedPlace ? statusId : undefined}
          value={value}
          disabled={disabled || isResolvingPlace}
          autoComplete="off"
          placeholder={placeholder}
          onChange={(event) => {
            onChange(event.target.value);
            if (selectedPlace) {
              onSelectPlace(null);
            }
            setIsOpen(true);
            setActiveIndex(-1);
          }}
          onFocus={() => setIsOpen(true)}
          onKeyDown={handleKeyDown}
          className={`w-full h-10 pl-9 pr-9 text-sm bg-white border rounded-md text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 disabled:bg-slate-50 disabled:text-slate-500 transition-colors ${
            hasError
              ? 'border-red-300 focus:border-red-600 focus:ring-red-600/20'
              : selectedPlace
                ? 'border-emerald-300 focus:border-emerald-600 focus:ring-emerald-600/20'
                : 'border-slate-200 focus:border-blue-700 focus:ring-blue-700/20'
          }`}
        />

        {(value.length > 0 || selectedPlace) && !disabled && !isResolvingPlace && (
          <button
            type="button"
            onClick={handleClear}
            aria-label={`Clear ${label.toLowerCase()}`}
            className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-700"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        )}
      </div>

      {showDropdown && (
        <ul
          id={listboxId}
          role="listbox"
          aria-label={`${label} suggestions`}
          className="absolute z-30 left-0 right-0 mt-1 bg-white border border-slate-200 rounded-md shadow-lg divide-y divide-slate-100 max-h-72 overflow-y-auto"
        >
          {isResolvingPlace ? (
            <li className="px-3 py-2.5 text-xs text-slate-600 flex items-center gap-2">
              <Loader2 className="h-3.5 w-3.5 text-blue-700 animate-spin shrink-0" aria-hidden="true" />
              <span>Loading location details…</span>
            </li>
          ) : isLoading && suggestions.length === 0 ? (
            <li className="px-3 py-2.5 text-xs text-slate-500 flex items-center gap-2">
              <Loader2 className="h-3.5 w-3.5 text-slate-400 animate-spin shrink-0" aria-hidden="true" />
              <span>Searching locations…</span>
            </li>
          ) : apiError ? (
            <li className="px-3 py-2.5 text-xs text-amber-900 bg-amber-50 flex items-start gap-2">
              <AlertTriangle className="h-3.5 w-3.5 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
              <span className="leading-snug">{apiError}</span>
            </li>
          ) : showNoResults ? (
            <li className="px-3 py-2.5 text-xs text-slate-500">
              No matching locations found for &ldquo;{trimmed}&rdquo;.
            </li>
          ) : (
            suggestions.map((suggestion, index) => {
              const isActive = index === activeIndex;
              return (
                <li
                  key={suggestion.place_id}
                  id={`${listboxId}-option-${index}`}
                  role="option"
                  aria-selected={isActive}
                >
                  <button
                    type="button"
                    tabIndex={-1}
                    onMouseEnter={() => setActiveIndex(index)}
                    onMouseDown={(event) => {
                      event.preventDefault();
                      void handleChooseOption(suggestion);
                    }}
                    className={`w-full px-3 py-2.5 text-left flex items-start gap-2.5 transition-colors ${
                      isActive
                        ? 'bg-blue-50 text-slate-900'
                        : 'bg-white text-slate-700 hover:bg-slate-50 hover:text-slate-900'
                    }`}
                  >
                    <MapPin
                      className={`h-4 w-4 shrink-0 mt-0.5 ${isActive ? 'text-blue-700' : 'text-slate-400'}`}
                      aria-hidden="true"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block text-xs font-medium text-slate-900 truncate">
                        {suggestion.main_text}
                      </span>
                      {suggestion.secondary_text && (
                        <span className="block text-[11px] text-slate-500 truncate mt-0.5">
                          {suggestion.secondary_text}
                        </span>
                      )}
                    </span>
                  </button>
                </li>
              );
            })
          )}
        </ul>
      )}

      {selectedPlace && !validationError && (
        <p id={statusId} className="text-[11px] text-emerald-700 flex items-center justify-between gap-2">
          <span className="truncate">Selected: {selectedPlace.name}</span>
          <span className="font-mono text-[10px] text-slate-500 shrink-0 tabular-nums">
            {selectedPlace.latitude.toFixed(4)}, {selectedPlace.longitude.toFixed(4)}
          </span>
        </p>
      )}

      {validationError && (
        <div
          id={errorId}
          role="alert"
          className="bg-red-50 border border-red-200 rounded-md px-2.5 py-2 flex items-start gap-2 text-[11px] text-red-800"
        >
          <AlertTriangle className="h-3.5 w-3.5 text-red-700 shrink-0 mt-0.5" aria-hidden="true" />
          <p className="leading-snug">{validationError}</p>
        </div>
      )}

      {!enableAutocomplete && (
        <p className="text-[11px] text-amber-800">
          Location autocomplete requires <span className="font-mono">VITE_GOOGLE_MAPS_API_KEY</span>.
        </p>
      )}
    </div>
  );
}
