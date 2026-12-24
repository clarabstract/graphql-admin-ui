import { useState } from 'react';
import { readDate } from '../date-time.ts';
import { NOT_REMEMBERED } from './control-props.ts';

interface NativeInputProps {
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly id: string;
  readonly disabled: boolean;
  readonly describedBy: string | undefined;
  readonly invalid: boolean;
}

/** Without it Chrome takes six digits for the year, so a date typed straight through goes wrong. */
const LAST_DAY = '9999-12-31';

/** The browser's date input, or a text box for a date that it can't hold. */
export function DateInput(props: NativeInputProps) {
  const asText = useOnceTrue(props.value !== '' && readDate(props.value) === null);
  return <NativeInput {...props} type={asText ? 'text' : 'date'} max={asText ? undefined : LAST_DAY} className="date-input" placeholder={asText ? 'YYYY-MM-DD' : undefined} />;
}

/** The browser's time input, or a text box for a time finer than its milliseconds. */
export function TimeInput(props: NativeInputProps) {
  const asText = useOnceTrue(props.value !== '' && !/^\d\d:\d\d(:\d\d(\.\d{1,3})?)?$/.test(props.value));
  return (
    <NativeInput
      {...props}
      type={asText ? 'text' : 'time'}
      className="time-input"
      placeholder={asText ? 'HH:MM:SS' : undefined}
      step={asText ? undefined : props.value.includes('.') ? 0.001 : 1}
    />
  );
}

/** Stays true, so that the box doesn't change under someone who is typing in it. */
function useOnceTrue(now: boolean): boolean {
  const [ever, setEver] = useState(now);
  if (now && !ever) setEver(true);
  return ever || now;
}

interface InputProps extends NativeInputProps {
  readonly type: 'text' | 'date' | 'time';
  readonly className: string;
  readonly placeholder: string | undefined;
  readonly step?: number | undefined;
  readonly max?: string | undefined;
}

function NativeInput({ value, onChange, describedBy, invalid, ...rest }: InputProps) {
  return (
    <input
      {...NOT_REMEMBERED}
      {...rest}
      value={value}
      aria-describedby={describedBy}
      aria-invalid={invalid}
      onChange={({ target }) => onChange(target.value)}
    />
  );
}
