// The browser has no list that a person can filter.
import { Combobox } from '@base-ui/react/combobox';
import { use, useCallback, useId, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import type { CallFailure } from '../../calls/call-failure.ts';
import { OperationFormFields, type PickerFor } from '../../forms/controls/index.ts';
import type { FormContext, FormProblem, FormState } from '../../forms/form-state.ts';
import { PAGE_ARGUMENTS, takesValues } from '../../forms/listing-form.ts';
import type { LabelReader } from '../../records/labels.ts';
import { StoredText } from '../answer/stored-text.tsx';
import { tellHalfTyped, useFocusOnFirstProblem } from '../parts/filled-form.ts';
import { notSentText } from '../parts/not-sent-text.ts';
import { SignInAgain } from '../parts/sign-in-again.ts';
import { RecordLinks } from './record-address.ts';
import type { ListedRecord } from './record-list.ts';
import { RecordName } from './record-name.tsx';
import type { Listed } from './record-picker.tsx';

interface PickDialogProps {
  readonly entity: string;
  /** The query that lists them. */
  readonly context: FormContext;
  readonly form: FormState;
  readonly problems: readonly FormProblem[];
  readonly refusals: number;
  readonly listed: Listed;
  readonly labels: LabelReader;
  readonly pickerFor: PickerFor;
  readonly onChange: (change: (form: FormState) => FormState) => void;
  readonly onSubmit: () => void;
  readonly onLoad: (asked: NonNullable<Listed['next']>) => void;
  readonly onPick: (id: string) => void;
  readonly onClose: () => void;
}

/** Combobox filters by `label`, so an ID can be looked for too. */
interface Item {
  readonly value: string;
  readonly label: string;
  readonly record: ListedRecord;
}

/**
 * The records of one entity to pick from, beside what narrows them down.
 * @spec(ui.screens.mutation.rules.picks-a-record)
 */
export function PickDialog({ entity, context, form, problems, refusals, listed, labels, pickerFor, onChange, onSubmit, onLoad, onPick, onClose }: PickDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const formElement = useRef<HTMLFormElement>(null);
  const titleId = useId();
  useFocusOnFirstProblem(formElement, refusals);
  // Closed while it is still in the page, it gives the focus back to its button.
  useLayoutEffect(() => {
    const shown = dialog.current;
    shown?.showModal();
    return () => shown?.close();
  }, []);
  const labelFor = useCallback((of: string, id: string) => <RecordName entity={of} id={id} labels={labels} idIsBeside />, [labels]);

  const { records, next, asking, failed } = listed;
  const signInAgain = use(SignInAgain);
  const hasEnded = failed?.failure.is === 'not-sent' && failed.failure.because === 'ended';
  const items = (records ?? []).map(itemOf);
  // Beside the page and not in it: a form can't be in another one.
  return createPortal(
    <dialog
      ref={dialog}
      className="pick-dialog"
      aria-labelledby={titleId}
      onCancel={(event) => {
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        onClose();
      }}
    >
      <div className="pick-head">
        <h2 id={titleId}>Pick {entity}</h2>
        <button type="button" className="button" onClick={onClose}>
          Close
        </button>
      </div>
      <p className="pick-from">
        From <code>{context.operation.name}</code>
      </p>
      {takesValues(context) && (
        <form
          ref={formElement}
          noValidate
          autoComplete="off"
          aria-label="What to list"
          onSubmit={(event) => {
            event.preventDefault();
            // React has it go on to the form that the button is in.
            event.stopPropagation();
            if (!tellHalfTyped(event.currentTarget)) onSubmit();
          }}
        >
          {/* A label that opened its record would leave this list, and what was entered with it. */}
          <RecordLinks value={null}>
            <OperationFormFields context={context} form={form} onChange={onChange} problems={problems} labelFor={labelFor} pickerFor={pickerFor} without={PAGE_ARGUMENTS} />
          </RecordLinks>
          <div className="buttons">
            <button type="submit" className="button button-main">
              List
            </button>
          </div>
        </form>
      )}
      {records !== null && (
        <Combobox.Root<Item>
          inline
          open
          items={items}
          value={null}
          autoComplete="list"
          onValueChange={(item) => {
            if (item) onPick(item.value);
          }}
        >
          {records.length > 0 && <Combobox.Input className="record-filter" aria-label="Filter by label or ID" placeholder="Filter by label or ID" />}
          <Combobox.List className="record-choices" aria-label={`Each ${entity}`}>
            {(item: Item) => (
              <Combobox.Item key={item.value} value={item} className="popup-item record-choice">
                {item.record.label !== null && <StoredText text={item.record.label} />}
                <code className="record-id">
                  <StoredText text={item.value} />
                </code>
              </Combobox.Item>
            )}
          </Combobox.List>
          <Combobox.Empty className="popup-note">{records.length === 0 ? 'There are none.' : `None of the ${records.length} loaded matches.`}</Combobox.Empty>
        </Combobox.Root>
      )}
      <div role="status" className="popup-note">
        {asking && 'Loading…'}
        {failed && <Failure failure={failed.failure} />}
        {records === null && !asking && !failed && 'Fill in what it needs, then press List.'}
      </div>
      <div className="buttons">
        {/* The page's own button for it is behind this. */}
        {hasEnded && signInAgain && (
          <button type="button" className="button button-main" onClick={signInAgain}>
            Sign in again
          </button>
        )}
        {failed && !hasEnded && (
          <button type="button" className="button" onClick={() => onLoad(failed.asked)}>
            Try again
          </button>
        )}
        {next && !hasEnded && failed?.asked !== next && (
          <button type="button" className="button" disabled={asking !== null} onClick={() => onLoad(next)}>
            Load more
          </button>
        )}
      </div>
    </dialog>,
    document.body,
  );
}

function Failure({ failure }: { readonly failure: CallFailure }) {
  switch (failure.is) {
    case 'refused':
      return (
        <>
          The service refused it: <StoredText text={failure.message} />
        </>
      );
    case 'not-sent':
      return notSentText(failure.because);
    case 'unknown':
      return 'It couldn’t be loaded.';
  }
}

function itemOf(record: ListedRecord): Item {
  return { value: record.id, label: `${record.label ?? ''} ${record.id}`.trim(), record };
}
