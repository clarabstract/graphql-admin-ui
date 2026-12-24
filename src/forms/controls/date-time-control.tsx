import { useId } from 'react';
import { emptied } from '../change-entry.ts';
import { localTimeChoices, withDateAndTime, type DateTimeValue } from '../date-time.ts';
import type { FormEntry } from '../form-state.ts';
import { byPerson } from '../who-gave.ts';
import type { ControlProps } from './control-props.ts';
import { DateInput, TimeInput } from './native-date-input.tsx';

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
  const input = { disabled: shared.disabled, describedBy, invalid };
  return (
    <div className="date-time-control">
      <span className="date-part">
        <label htmlFor={id}>Date</label>
        <DateInput {...input} id={id} value={value?.date ?? ''} onChange={(date) => change({ date })} />
      </span>
      <span className="time-part">
        <label htmlFor={`${id}-time`}>Time</label>
        <TimeInput {...input} id={`${id}-time`} value={value?.time ?? ''} onChange={(time) => change({ time })} />
      </span>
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
