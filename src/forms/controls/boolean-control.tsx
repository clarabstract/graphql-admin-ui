import { useId } from 'react';
import { emptied } from '../change-entry.ts';
import { byPerson } from '../who-gave.ts';
import type { ControlProps } from './control-props.ts';

export function BooleanControl({ shared, place, entry, onEntry, describedBy, invalid }: ControlProps) {
  const group = useId();
  const chosen = entry.is === 'value' && entry.value.kind === 'boolean' ? entry.value.value : null;
  return (
    <div className="boolean-control" role="radiogroup" aria-label={place.name} aria-describedby={describedBy} aria-invalid={invalid}>
      {[true, false].map((value) => (
        <label key={String(value)} className="boolean-choice">
          <input
            type="radio"
            name={group}
            autoComplete="off"
            checked={chosen === value}
            disabled={shared.disabled}
            onChange={() => onEntry((before) => byPerson(before, { is: 'value', value: { kind: 'boolean', value } }))}
          />
          {value ? 'Yes' : 'No'}
        </label>
      ))}
      {/* Otherwise the field has buttons for it. */}
      {chosen !== null && !place.omittable && !place.nullable && (
        <button type="button" className="boolean-clear" disabled={shared.disabled} onClick={() => onEntry((before) => emptied(place, before))}>
          Choose neither
        </button>
      )}
    </div>
  );
}
