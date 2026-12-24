import { withValue } from '../change-entry.ts';
import type { FormContext, FormEntry } from '../form-state.ts';
import type { Place } from '../places.ts';
import { byPerson } from '../who-gave.ts';
import type { ChangeEntry } from './control-props.ts';

interface SendingButtonsProps {
  readonly context: FormContext;
  readonly place: Place;
  readonly label: string;
  readonly entry: FormEntry;
  /** It has no box to type in until it is there, as an input object. */
  readonly hasToBeAdded: boolean;
  readonly onEntry: ChangeEntry;
  readonly disabled: boolean;
}

/** The ways to leave a value out, to send null and to add an object, each only where it would change something. */
export function SendingButtons({ context, place, label, entry, hasToBeAdded, onEntry, disabled }: SendingButtonsProps) {
  const canBeAdded = hasToBeAdded && entry.is !== 'value';
  const canBeLeftOut = place.omittable && entry.is !== 'left-out';
  const canBeNull = place.nullable && entry.is !== 'null';
  if (!canBeAdded && !canBeLeftOut && !canBeNull) return null;
  return (
    <span className="field-sending">
      {canBeAdded && (
        <button type="button" aria-label={`Add ${label}`} disabled={disabled} onClick={() => onEntry((before) => withValue(context, place, before))}>
          Add
        </button>
      )}
      {canBeLeftOut && (
        <button type="button" aria-label={`Leave out ${label}`} disabled={disabled} onClick={() => onEntry((before) => byPerson(before, { is: 'left-out' }))}>
          Leave out
        </button>
      )}
      {canBeNull && (
        <button type="button" aria-label={`Send no value for ${label}`} disabled={disabled} onClick={() => onEntry((before) => byPerson(before, { is: 'null' }))}>
          Send no value
        </button>
      )}
    </span>
  );
}
