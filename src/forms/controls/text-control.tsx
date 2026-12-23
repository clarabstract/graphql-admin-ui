import { keepLineEnds } from '../line-ends.ts';
import { byPerson } from '../who-gave.ts';
import { NOT_REMEMBERED, textIn, type ControlProps } from './control-props.ts';

export function TextControl(props: ControlProps) {
  return <TextBox {...props} rows={2} className="text-control" />;
}

export function LongTextControl(props: ControlProps) {
  return <TextBox {...props} rows={10} className="text-control text-control-long" />;
}

function TextBox({ shared, entry, onEntry, id, describedBy, invalid, rows, className }: ControlProps & { rows: number; className: string }) {
  return (
    <textarea
      {...NOT_REMEMBERED}
      id={id}
      className={className}
      rows={rows}
      dir="auto"
      value={textIn(entry)}
      disabled={shared.disabled}
      aria-describedby={describedBy}
      aria-invalid={invalid}
      onChange={({ target: { value } }) =>
        onEntry((before) => byPerson(before, { is: 'value', value: { kind: 'text', text: keepLineEnds(textIn(before), value) } }))
      }
    />
  );
}
