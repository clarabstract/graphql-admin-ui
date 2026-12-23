import { useId } from 'react';
import { withValue } from '../change-entry.ts';
import type { FormContext, FormEntry } from '../form-state.ts';
import type { Place } from '../places.ts';
import { byPerson } from '../who-gave.ts';
import type { ChangeEntry } from './control-props.ts';

interface PresenceSwitchProps {
  readonly context: FormContext;
  readonly place: Place;
  readonly label: string;
  readonly entry: FormEntry;
  readonly onEntry: ChangeEntry;
  readonly disabled: boolean;
}

/** Whether a value is left out, sent as null or given. Nothing for one that has to be given. */
export function PresenceSwitch({ context, place, label, entry, onEntry, disabled }: PresenceSwitchProps) {
  const group = useId();
  if (!place.omittable && !place.nullable) return null;
  const choices = [
    ...(place.omittable ? [{ is: 'left-out', text: 'Left out' } as const] : []),
    ...(place.nullable ? [{ is: 'null', text: 'No value' } as const] : []),
    { is: 'value', text: 'With a value' } as const,
  ];
  const now = entry.is === 'blank' ? 'value' : entry.is;
  return (
    <div className="presence" role="radiogroup" aria-label={`What is sent for ${label}`}>
      {choices.map(({ is, text }) => (
        <label key={is} className="presence-choice">
          <input
            type="radio"
            name={group}
            autoComplete="off"
            checked={now === is}
            disabled={disabled}
            onChange={() => onEntry((before) => (is === 'value' ? withValue(context, place, before) : byPerson(before, { is })))}
          />
          {text}
        </label>
      ))}
    </div>
  );
}
