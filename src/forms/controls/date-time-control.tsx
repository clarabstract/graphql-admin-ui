import { useId } from 'react';
import { emptied } from '../change-entry.ts';
import { localTimeChoices, withDateAndTime, type DateTimeValue } from '../date-time.ts';
import type { FormEntry } from '../form-state.ts';
import { byPerson } from '../who-gave.ts';
import { CalendarButton } from './calendar-button.tsx';
import { NOT_REMEMBERED, type ControlProps } from './control-props.ts';

/** A date and a time in the browser's zone, with the offset they have there. */
export function DateTimeControl({ shared, place, entry, onEntry, id, describedBy, invalid }: ControlProps) {
  const { timeZone } = shared.context;
  const group = useId();
  const value = dateTimeIn(entry);
  const choices = value && localTimeChoices(value.date, value.time, timeZone);
  const offset = value && (value.asRead !== null ? value.offset : choices?.length === 1 ? choices[0] : null);
  const change = (part: { readonly date: string } | { readonly time: string }) =>
    onEntry((before) => {
      const old = dateTimeIn(before);
      const { date, time } = { date: old?.date ?? '', time: old?.time ?? '', ...part };
      if (date === '' && time === '') return emptied(place, before);
      return byPerson(before, { is: 'value', value: withDateAndTime(old, date, time, timeZone) });
    });
  const input = { ...NOT_REMEMBERED, type: 'text', disabled: shared.disabled, 'aria-describedby': describedBy, 'aria-invalid': invalid };
  return (
    <div className="date-time-control">
      <label className="date-part" htmlFor={id}>
        Date
      </label>
      <input
        {...input}
        id={id}
        className="date-input"
        placeholder="YYYY-MM-DD"
        value={value?.date ?? ''}
        onChange={({ target }) => change({ date: target.value })}
      />
      <CalendarButton
        label={place.name}
        date={value?.date ?? ''}
        timeZone={timeZone}
        disabled={shared.disabled}
        onPick={(date) => change({ date })}
      />
      <label className="time-part" htmlFor={`${id}-time`}>
        Time
      </label>
      <input
        {...input}
        id={`${id}-time`}
        className="time-input"
        placeholder="HH:MM:SS"
        value={value?.time ?? ''}
        onChange={({ target }) => change({ time: target.value })}
      />
      {offset && <span className="date-time-offset">{offset}</span>}
      {value?.asRead === null && choices?.length === 0 && (
        <p className="date-time-skipped" role="status">
          The clocks skip this time that day.
        </p>
      )}
      {value?.asRead === null && choices?.length === 2 && (
        <fieldset className="date-time-twice">
          <legend>This time happens twice that day. Which one?</legend>
          {choices.map((choice, index) => (
            <label key={choice} className="date-time-choice">
              <input
                type="radio"
                name={group}
                autoComplete="off"
                checked={value.offset === choice}
                disabled={shared.disabled}
                onChange={() =>
                  onEntry((before) => {
                    const old = dateTimeIn(before);
                    return old ? byPerson(before, { is: 'value', value: { ...old, offset: choice } }) : before;
                  })
                }
              />
              {index === 0 ? 'The first' : 'The second'}, {choice}
            </label>
          ))}
        </fieldset>
      )}
    </div>
  );
}

function dateTimeIn(entry: FormEntry): DateTimeValue | null {
  return entry.is === 'value' && entry.value.kind === 'date-time' ? entry.value : null;
}
