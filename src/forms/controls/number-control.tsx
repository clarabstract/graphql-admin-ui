import type { KeyboardEvent } from 'react';
import { namedType } from '../../service/type-ref.ts';
import { stepNumber } from '../step-number.ts';
import { byPerson } from '../who-gave.ts';
import { textIn, type ControlProps } from './control-props.ts';
import { SingleLineInput } from './single-line-input.tsx';

/** Not `type="number"`, which loses or rounds what was typed. */
export function NumberControl(props: ControlProps) {
  const { shared, place, entry, onEntry } = props;
  const typeName = namedType(place.type);
  const text = textIn(entry);
  const step = (by: 1 | -1) =>
    onEntry((before) => {
      const next = stepNumber(textIn(before), by, typeName);
      return next === null ? before : byPerson(before, { is: 'value', value: { kind: 'text', text: next } });
    });
  const onKeyDown = (event: KeyboardEvent) => {
    if ((event.key !== 'ArrowUp' && event.key !== 'ArrowDown') || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    step(event.key === 'ArrowUp' ? 1 : -1);
  };
  const number = text.trim() === '' ? NaN : Number(text);
  // The arrow keys do what these do, so Tab needn't stop at them.
  const button = (by: 1 | -1, label: string, sign: string) => (
    <button
      type="button"
      className="number-step"
      tabIndex={-1}
      aria-label={`${label} ${place.name}`}
      disabled={shared.disabled || stepNumber(text, by, typeName) === null}
      onClick={() => step(by)}
    >
      {sign}
    </button>
  );
  return (
    <span className="number-control">
      <SingleLineInput
        {...props}
        input={{
          className: 'number-input',
          role: 'spinbutton',
          inputMode: typeName === 'Int' ? 'numeric' : 'decimal',
          'aria-valuenow': Number.isFinite(number) ? number : undefined,
          'aria-valuetext': text === '' ? undefined : text,
          onKeyDown,
        }}
      />
      {button(-1, 'Lower', '−')}
      {button(1, 'Raise', '+')}
    </span>
  );
}
