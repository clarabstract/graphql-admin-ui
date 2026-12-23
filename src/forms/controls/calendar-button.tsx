import { useId, useRef, useState } from 'react';
import { DayPicker } from 'react-day-picker';
import 'react-day-picker/style.css';
import { Temporal } from 'temporal-polyfill';
import { readDate } from '../date-time.ts';

interface CalendarButtonProps {
  /** What the date is for, such as the argument's name. */
  readonly label: string;
  readonly date: string;
  readonly timeZone: string;
  readonly disabled: boolean;
  readonly onPick: (date: string) => void;
}

/** A button that opens a calendar beside a box the date can also be typed in. */
export function CalendarButton({ label, date, timeZone, disabled, onPick }: CalendarButtonProps) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const popover = useId();
  const chosen = readDate(date);
  const today = Temporal.Now.plainDateISO(timeZone);
  const shown = chosen ?? today;
  const close = () => {
    setOpen(false);
    button.current?.focus();
  };
  return (
    <span
      className="calendar"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !open) return;
        event.stopPropagation();
        close();
      }}
    >
      <button
        ref={button}
        type="button"
        className="calendar-button"
        aria-label={`Pick ${label} from a calendar`}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? popover : undefined}
        disabled={disabled}
        onClick={() => setOpen(!open)}
      >
        Calendar
      </button>
      {open && !disabled && (
        // Focusable, so that a click between the days doesn't take the focus out and close it.
        <div id={popover} className="calendar-popover" role="dialog" aria-label={`Calendar for ${label}`} tabIndex={-1}>
          <DayPicker
            mode="single"
            required
            autoFocus
            captionLayout="dropdown"
            navLayout="after"
            startMonth={atMidnight(new Temporal.PlainDate(Math.min(1900, shown.year), 1, 1))}
            endMonth={atMidnight(new Temporal.PlainDate(Math.max(today.year + 50, shown.year), 12, 1))}
            defaultMonth={atMidnight(shown)}
            today={atMidnight(today)}
            selected={chosen ? atMidnight(chosen) : undefined}
            onSelect={(day) => {
              onPick(written(day));
              close();
            }}
          />
        </div>
      )}
    </span>
  );
}

/** The calendar works with local midnights. A year below 100 would be taken for 19xx. */
function atMidnight({ year, month, day }: Temporal.PlainDate): Date {
  const date = new Date(2000, month - 1, 1);
  date.setFullYear(year, month - 1, day);
  return date;
}

function written(day: Date): string {
  return new Temporal.PlainDate(day.getFullYear(), day.getMonth() + 1, day.getDate()).toString();
}
