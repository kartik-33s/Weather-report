import { useEffect, useRef, useState } from 'react';
import { Calendar as CalendarIcon } from 'lucide-react';
import { Calendar } from '@/src/components/ui/calendar';

interface DatePickerFieldProps {
  id?: string;
  value: string; // YYYY-MM-DD in local time, or empty string
  onChange: (nextValue: string) => void;
  disabled?: boolean;
  ariaInvalid?: boolean;
  ariaDescribedBy?: string;
  placeholder?: string;
}

function parseLocalDate(isoDate: string): Date | undefined {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!match) return undefined;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const parsed = new Date(year, month, day);
  if (
    parsed.getFullYear() !== year ||
    parsed.getMonth() !== month ||
    parsed.getDate() !== day
  ) {
    return undefined;
  }
  return parsed;
}

function formatLocalIsoDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function formatDisplayDate(date: Date): string {
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(date);
}

export function DatePickerField({
  id,
  value,
  onChange,
  disabled = false,
  ariaInvalid = false,
  ariaDescribedBy,
  placeholder = 'Select date',
}: DatePickerFieldProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const selectedDate = parseLocalDate(value);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative">
      <button
        id={id}
        type="button"
        disabled={disabled}
        onClick={() => setOpen((prev) => !prev)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-invalid={ariaInvalid}
        aria-describedby={ariaDescribedBy}
        className={`w-full h-9 px-2.5 text-xs bg-zinc-950 border rounded-md flex items-center justify-between gap-2 text-left transition-colors focus:border-blue-700 focus:outline-none focus:ring-1 focus:ring-blue-700 disabled:bg-zinc-900 disabled:text-zinc-400 disabled:cursor-not-allowed ${
          ariaInvalid ? 'border-amber-400' : 'border-zinc-700 hover:border-zinc-500'
        }`}
      >
        <span className={`truncate ${selectedDate ? 'text-zinc-50 font-medium' : 'text-zinc-500'}`}>
          {selectedDate ? formatDisplayDate(selectedDate) : placeholder}
        </span>
        <CalendarIcon className="h-3.5 w-3.5 text-zinc-400 shrink-0" aria-hidden="true" />
      </button>

      {open && !disabled && (
        <div
          role="dialog"
          aria-label="Choose departure date"
          className="absolute left-0 top-full mt-1.5 z-40 rounded-2xl shadow-xl"
        >
          <Calendar
            mode="single"
            selected={selectedDate}
            defaultMonth={selectedDate ?? new Date()}
            onSelect={(nextDate) => {
              onChange(nextDate ? formatLocalIsoDate(nextDate) : '');
              setOpen(false);
            }}
            className="w-[290px] sm:w-[300px] shadow-lg"
          />
        </div>
      )}
    </div>
  );
}
