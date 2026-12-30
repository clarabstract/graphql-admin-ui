import { useCallback, useRef, type ReactNode } from 'react';
import { listPageOf } from '../../calls/list-page.ts';
import { OperationFormFields, type PickerFor } from '../../forms/controls/index.ts';
import { versionOfRecord } from '../../forms/record-version.ts';
import type { FormContext, FormProblem, FormState } from '../../forms/form-state.ts';
import { argumentPlaces } from '../../forms/places.ts';
import type { LabelReader } from '../../records/labels.ts';
import { sameId } from '../../records/records-in-answer.ts';
import { RecordName, RecordPicker } from '../record/index.ts';
import type { Visit } from '../visits/visit.ts';
import { tellHalfTyped, useFocusOnFirstProblem } from './filled-form.ts';
import { endLastPress, goesOnWithLastPress, stopHeldEnter } from './same-press.ts';
import { usePressOnce } from './use-press-once.ts';

/** What picks a page of a list query. The answer's own Load more does it for most people. */
const PAGING = { title: 'Pagination', names: ['first', 'after'] };

/** What the page sets itself, there to see and to change. An operation has one of the two at most. */
function foldedOf(context: FormContext): { readonly title: string; readonly names: readonly string[] } | undefined {
  if (listPageOf(context.description, context.operation)) return PAGING;
  const version = versionOfRecord(context);
  return version === null ? undefined : { title: 'Record version', names: [version] };
}

interface OperationFormProps {
  readonly visit: Visit;
  /** Whose labels show beside the IDs in it. */
  readonly labels: LabelReader;
  /** The service refused a query for the records to pick from. */
  readonly onRefused: () => void;
  readonly notes?: readonly FormProblem[];
  readonly disabled: boolean;
  readonly onChange: (change: (form: FormState) => FormState) => void;
  /** What one press can do, at most. */
  readonly turn: string | number;
  /** Says whether the press used the turn. */
  readonly onPress: () => boolean;
  /** The button and what else is below the fields. */
  readonly children: ReactNode;
}

/** The arguments of an operation as a form, whose button does one thing. */
export function OperationForm({ visit, labels, onRefused, notes, disabled, onChange, turn, onPress, children }: OperationFormProps) {
  const element = useRef<HTMLFormElement>(null);
  const { context, startedFrom, refusals } = visit;
  const press = usePressOnce(turn, onPress);
  useFocusOnFirstProblem(element, refusals);
  const labelFor = useCallback(
    (entity: string, id: string) => {
      const isIt = startedFrom?.entity === entity && sameId(startedFrom.id, id);
      return <RecordName entity={entity} id={id} labels={labels} holding={isIt ? startedFrom : undefined} idIsBeside />;
    },
    [labels, startedFrom],
  );
  const { description } = context;
  const pickerFor = useCallback<PickerFor>(
    (asked) => <RecordPicker description={description} labels={labels} onRefused={onRefused} {...asked} />,
    [description, labels, onRefused],
  );
  return (
    // eslint-disable-next-line jsx-a11y-x/no-noninteractive-element-interactions -- only hears keys pressed on the controls inside it
    <form
      ref={element}
      noValidate
      autoComplete="off"
      onKeyDown={stopHeldEnter}
      onInput={endLastPress}
      onClickCapture={(event) => {
        // The button that was pressed is gone, and another can have come under the pointer.
        const isSending = event.target instanceof Element && event.target.closest('.field-sending') !== null;
        if (isSending && goesOnWithLastPress(event)) event.stopPropagation();
      }}
      // Not `action`: React would then reset the form after each press, and
      // a select or a radio that it controls goes back to how it was drawn first.
      onSubmit={(event) => {
        event.preventDefault();
        if (!tellHalfTyped(event.currentTarget)) press();
      }}
    >
      {argumentPlaces(context).length === 0 ? (
        <p className="no-arguments">It takes no arguments.</p>
      ) : (
        <OperationFormFields
          context={context}
          form={visit.form}
          onChange={onChange}
          problems={visit.problems}
          notes={notes ?? []}
          labelFor={labelFor}
          pickerFor={pickerFor}
          disabled={disabled}
          folded={foldedOf(context)}
        />
      )}
      {children}
    </form>
  );
}
