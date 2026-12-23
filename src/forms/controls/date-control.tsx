import { byPerson } from '../who-gave.ts';
import { CalendarButton } from './calendar-button.tsx';
import { textIn, type ControlProps } from './control-props.ts';
import { SingleLineInput } from './single-line-input.tsx';

export function DateControl(props: ControlProps) {
  const { shared, place, entry, onEntry } = props;
  return (
    <span className="date-control">
      <SingleLineInput {...props} input={{ className: 'date-input', placeholder: 'YYYY-MM-DD' }} />
      <CalendarButton
        label={place.name}
        date={textIn(entry)}
        timeZone={shared.context.timeZone}
        disabled={shared.disabled}
        onPick={(text) => onEntry((before) => byPerson(before, { is: 'value', value: { kind: 'text', text } }))}
      />
    </span>
  );
}
