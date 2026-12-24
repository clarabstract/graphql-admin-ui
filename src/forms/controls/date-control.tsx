import { emptied } from '../change-entry.ts';
import { byPerson } from '../who-gave.ts';
import { textIn, type ControlProps } from './control-props.ts';
import { DateInput } from './native-date-input.tsx';

export function DateControl({ shared, place, entry, onEntry, id, describedBy, invalid }: ControlProps) {
  return (
    <span className="date-control">
      <DateInput
        id={id}
        value={textIn(entry)}
        disabled={shared.disabled}
        describedBy={describedBy}
        invalid={invalid}
        onChange={(text) => onEntry((before) => (text === '' ? emptied(place, before) : byPerson(before, { is: 'value', value: { kind: 'text', text } })))}
      />
    </span>
  );
}
