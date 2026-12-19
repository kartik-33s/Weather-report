import { useId, useState } from 'react';
import { MapPin } from 'lucide-react';
import { useAutocompleteSuggestions } from '@/src/hooks/useAutocompleteSuggestions';

interface LocationInputProps {
  label: string;
  placeholder: string;
  value: string;
  markerLetter: 'A' | 'B';
  onChange: (value: string) => void;
  enableAutocomplete: boolean;
  disabled?: boolean;
}

export function LocationInput({
  label,
  placeholder,
  value,
  markerLetter,
  onChange,
  enableAutocomplete,
  disabled = false,
}: LocationInputProps) {
  const inputId = useId();
  const [isFocused, setIsFocused] = useState(false);
  const { suggestions, isLoading, resetSession } = useAutocompleteSuggestions(
    value,
    enableAutocomplete && isFocused,
  );

  const showDropdown = isFocused && (suggestions.length > 0 || isLoading);

  const handleSelect = (placeText: string) => {
    onChange(placeText);
    resetSession();
    setIsFocused(false);
  };

  return (
    <div className="relative space-y-1.5">
      <label htmlFor={inputId} className="flex items-center justify-between text-xs font-medium text-slate-700">
        <span>{label}</span>
        <span className="font-mono text-[11px] text-slate-400">Point {markerLetter}</span>
      </label>

      <div className="relative">
        <MapPin
          className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
          aria-hidden="true"
        />
        <input
          id={inputId}
          type="text"
          value={value}
          disabled={disabled}
          autoComplete="off"
          placeholder={placeholder}
          onChange={(event) => onChange(event.target.value)}
          onFocus={() => setIsFocused(true)}
          onBlur={() => {
            window.setTimeout(() => setIsFocused(false), 150);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              setIsFocused(false);
            }
          }}
          className="w-full h-10 pl-9 pr-3 text-sm bg-white border border-slate-200 rounded-md text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700 disabled:bg-slate-50 disabled:text-slate-500 transition-colors"
        />
      </div>

      {showDropdown && (
        <ul
          role="listbox"
          aria-label={`${label} suggestions`}
          className="absolute z-20 left-0 right-0 mt-1 bg-white border border-slate-200 rounded-md shadow-md divide-y divide-slate-100 overflow-hidden"
        >
          {isLoading && suggestions.length === 0 ? (
            <li className="px-3 py-2 text-xs text-slate-500">Loading suggestions…</li>
          ) : (
            suggestions.map((suggestion) => (
              <li key={suggestion}>
                <button
                  type="button"
                  role="option"
                  aria-selected={false}
                  onMouseDown={(event) => {
                    event.preventDefault();
                    handleSelect(suggestion);
                  }}
                  className="w-full px-3 py-2.5 text-left text-xs text-slate-700 hover:bg-slate-50 hover:text-slate-900 transition-colors"
                >
                  {suggestion}
                </button>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}
