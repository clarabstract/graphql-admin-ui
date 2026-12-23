import type { ComponentProps } from 'react';
import { emptied } from '../change-entry.ts';
import { byPerson } from '../who-gave.ts';
import { NOT_REMEMBERED, textIn, type ControlProps } from './control-props.ts';

type SingleLineInputProps = ControlProps & {
  readonly input?: Omit<ComponentProps<'input'>, 'id' | 'value' | 'onChange' | 'name' | 'type'>;
};

/** A box of one line for a value that isn't text, holding exactly what was typed. */
export function SingleLineInput({ shared, place, entry, onEntry, id, describedBy, invalid, input }: SingleLineInputProps) {
  return (
    <input
      {...NOT_REMEMBERED}
      {...input}
      type="text"
      id={id}
      value={textIn(entry)}
      disabled={shared.disabled}
      aria-describedby={describedBy}
      aria-invalid={invalid}
      onChange={({ target: { value } }) =>
        onEntry((before) => (value === '' ? emptied(place, before) : byPerson(before, { is: 'value', value: { kind: 'text', text: value } })))
      }
    />
  );
}
