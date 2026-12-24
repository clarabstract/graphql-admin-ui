import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { namedType, typeInWords } from '../../service/type-ref.ts';
import { withValue } from '../change-entry.ts';
import { controlFor, samePath, type ControlKind } from '../control-kind.ts';
import { defaultText } from '../default-text.ts';
import type { FormEntry, FormPath } from '../form-state.ts';
import type { Place } from '../places.ts';
import { BooleanControl } from './boolean-control.tsx';
import type { ChangeEntry, ControlProps, SharedProps } from './control-props.ts';
import { DateControl } from './date-control.tsx';
import { DateTimeControl } from './date-time-control.tsx';
import { EnumControl } from './enum-control.tsx';
import { IdControl } from './id-control.tsx';
import { ListControl } from './list-control.tsx';
import { NumberControl } from './number-control.tsx';
import { ObjectControl } from './object-control.tsx';
import { SendingButtons } from './sending-buttons.tsx';
import { LongTextControl, TextControl } from './text-control.tsx';

type FieldKind = ControlKind | 'list';

const CONTROLS: { readonly [kind in FieldKind]: (props: ControlProps) => ReactNode } = {
  number: NumberControl,
  date: DateControl,
  'date-time': DateTimeControl,
  boolean: BooleanControl,
  enum: EnumControl,
  id: IdControl,
  text: TextControl,
  'long-text': LongTextControl,
  object: ObjectControl,
  list: ListControl,
};

/** Named as a group, having no one element that a label could be for. */
const GROUPS: ReadonlySet<FieldKind> = new Set(['date-time', 'boolean', 'object', 'list']);
/** Types whose control tells what they are. */
const EVIDENT_TYPES: ReadonlySet<string> = new Set(['String', 'Boolean', 'Date', 'DateTime']);

interface PlaceFieldProps {
  readonly shared: SharedProps;
  readonly place: Place;
  readonly label: string;
  readonly path: FormPath;
  readonly entry: FormEntry;
  readonly onEntry: ChangeEntry;
}

/** One argument, field or list item: what it is, whether it is sent, its control and what is wrong with it. */
export function PlaceField({ shared, place, label, path, entry, onEntry }: PlaceFieldProps) {
  const id = useId();
  const { context, disabled } = shared;
  const kind: FieldKind = place.type.kind === 'list' ? 'list' : controlFor(context, place.type.name, place.refersTo);
  const Control = CONTROLS[kind];
  const grouped = GROUPS.has(kind);
  const typeName = namedType(place.type);
  const typeShown = kind !== 'list' && EVIDENT_TYPES.has(typeName) ? '' : typeInWords(place.type);
  const problems = shared.problems.filter((problem) => samePath(problem.path, path));
  const notes = shared.notes.filter((note) => samePath(note.path, path));
  const defaultShown = defaultText(context, place);
  // The problem under it already says that a blank one has to be filled in.
  const state = entry.is === 'blank' && problems.length > 0 ? null : stateText(kind, entry, defaultShown !== null);
  const canBeEmptyOnPurpose = entry.is === 'blank' && (kind === 'text' || kind === 'long-text' || kind === 'list');

  // The button that was pressed is gone afterwards, and the focus would be lost with it.
  const element = useRef<HTMLDivElement>(null);
  const focusNext = useRef(false);
  useEffect(() => {
    if (!focusNext.current) return;
    focusNext.current = false;
    const inIt = (what: string) => element.current?.querySelector<HTMLElement>(what);
    // Its control, and only where that has none the other ways: a second press of Enter would take one.
    (inIt('input, select, textarea') ?? inIt('button:not(.field-sending button)') ?? inIt('.field-sending button'))?.focus();
  });
  // Drawn anew after one, a date typed only in part is gone from the browser's input too.
  const [timesPressed, setTimesPressed] = useState(0);
  const onSending: ChangeEntry = (update) => {
    focusNext.current = true;
    setTimesPressed((times) => times + 1);
    onEntry(update);
  };

  const about = {
    description: place.description ? `${id}-description` : null,
    default: defaultShown !== null ? `${id}-default` : null,
    state: state !== null ? `${id}-state` : null,
    note: notes.length > 0 ? `${id}-note` : null,
    problem: problems.length > 0 ? `${id}-problem` : null,
  };
  const describedBy = Object.values(about).filter((one) => one !== null).join(' ') || undefined;

  const beside = (
    <>
      {typeShown !== '' && <span className="field-type">{typeShown}</span>}{' '}
      <span className="field-need">{place.omittable ? 'optional' : 'required'}</span>
    </>
  );
  const body = (
    <>
      {about.state && (
        <span id={about.state} className="field-state">
          {state}
        </span>
      )}
      <SendingButtons
        context={context}
        place={place}
        label={label}
        entry={entry}
        hasToBeAdded={kind === 'object'}
        onEntry={onSending}
        disabled={disabled}
      />
      {about.description && (
        <p id={about.description} className="field-description">
          <bdi>{place.description}</bdi>
        </p>
      )}
      {about.default && (
        <p id={about.default} className="field-default">
          Default: <bdi>{defaultShown}</bdi>
        </p>
      )}
      <Control
        key={timesPressed}
        shared={shared}
        place={place}
        path={path}
        entry={entry}
        onEntry={onEntry}
        id={id}
        describedBy={describedBy}
        invalid={problems.length > 0}
      />
      {canBeEmptyOnPurpose && (
        <button type="button" className="field-empty" disabled={disabled} onClick={() => onEntry((now) => withValue(context, place, now))}>
          {kind === 'list' ? 'Use an empty list' : 'Use an empty text'}
        </button>
      )}
      {about.note && (
        <p id={about.note} className="field-note">
          {notes.map((note) => note.message).join(' ')}
        </p>
      )}
      {about.problem && (
        <p id={about.problem} className="field-problem">
          <bdi>{problems.map((problem) => problem.message).join(' ')}</bdi>
        </p>
      )}
    </>
  );

  const classes = `field field-${kind} field-is-${entry.is}${problems.length > 0 ? ' field-invalid' : ''}`;
  return grouped ? (
    <div ref={element} className={classes} role="group" aria-labelledby={`${id}-name`} aria-describedby={describedBy}>
      <div className="field-heading">
        <span id={`${id}-name`} className="field-name">
          {label}
        </span>{' '}
        {beside}
      </div>
      {body}
    </div>
  ) : (
    <div ref={element} className={classes}>
      <div className="field-heading">
        <label className="field-name" htmlFor={id}>
          {label}
        </label>{' '}
        {beside}
      </div>
      {body}
    </div>
  );
}

/** Tells apart what would look the same: left out, no value, and an empty text or list. */
function stateText(kind: FieldKind, entry: FormEntry, hasDefault: boolean): string | null {
  switch (entry.is) {
    case 'left-out':
      return hasDefault ? 'Left out, so the default is used' : 'Left out';
    case 'null':
      return 'Sent as no value';
    case 'blank':
      return 'Not filled in yet.';
    case 'value':
      if ((kind === 'text' || kind === 'long-text') && entry.value.kind === 'text' && entry.value.text === '') return 'Sent as an empty text.';
      return entry.value.kind === 'list' && entry.value.items.length === 0 ? 'Sent as an empty list.' : null;
  }
}
