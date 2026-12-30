import { useEffect, useMemo, useRef, useState } from 'react';
import type { FormProblem } from '../../forms/form-state.ts';
import { entryAt, recordIdIn } from '../../forms/record-id.ts';
import { versionOfRecord, withoutVersion } from '../../forms/record-version.ts';
import { toVariables } from '../../forms/to-variables.ts';
import { isTouched } from '../../forms/who-gave.ts';
import type { ChangedField } from '../../records/changed-fields.ts';
import { isDestructive } from '../../records/id-only.ts';
import { ReturnedFields, ValueText, type ListViews } from '../answer/index.ts';
import { FoldedStructure } from '../parts/folded-structure.tsx';
import { FormNotices } from '../parts/form-notices.tsx';
import { OperationForm } from '../parts/operation-form.tsx';
import { OperationHeading } from '../parts/operation-heading.tsx';
import { goesOnWithLastPress } from '../parts/same-press.ts';
import type { ActOnRecord } from '../record/index.ts';
import { freshId } from '../visits/fresh-id.ts';
import { withForm } from '../visits/start-visit.ts';
import type { Filled, VisitActions } from '../visits/visit-actions.ts';
import { isLocked, isOnChangedRecord, isUnsettled, type MutationVisit, type Reading } from '../visits/visit.ts';
import { ConfirmScreen } from './confirm-screen.tsx';
import { EarlierSubmissions, Outcome } from './mutation-outcome.tsx';

interface MutationScreenProps {
  readonly visitKey: string;
  readonly visit: MutationVisit;
  readonly actions: VisitActions;
  readonly listViews: ListViews;
  readonly onAct: ActOnRecord;
  /** The question whether to send that this history entry asks, if it does. */
  readonly confirmId: string | null;
  /** Adds the history entry that asks it. */
  readonly onAsk: (confirmId: string) => void;
  /** Leaves that entry for the form's. */
  readonly onAnswered: () => void;
}

export function MutationScreen(props: MutationScreenProps) {
  const { visitKey, visit, actions, confirmId, onAsk, onAnswered } = props;
  const { opensConfirm, confirming } = visit;
  const handle = visit.submission?.handle;

  // Leaving the screen ends the page's own tries, going to the question
  // and back doesn't.
  useEffect(() => () => handle?.stopTrying(), [handle]);

  function ask({ context, form, variables }: Filled): void {
    const id = freshId();
    actions.changeMutation(visitKey, (now) => ({ ...now, problems: [], opensConfirm: false, confirming: { id, context, form, variables } }));
    onAsk(id);
  }

  useEffect(() => {
    if (!opensConfirm) return;
    const { context, form } = visit;
    const sent = toVariables(context, form);
    if ('variables' in sent) ask({ context, form, variables: sent.variables });
    else actions.changeMutation(visitKey, (now) => ({ ...now, opensConfirm: false }));
    // Once, as the screen opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (opensConfirm) return null;
  if (confirming && confirming.id === confirmId) {
    return (
      <ConfirmScreen
        visit={visit}
        confirming={confirming}
        actions={actions}
        onConfirm={() => {
          actions.send(visitKey, confirming);
          onAnswered();
        }}
        onCancel={() => {
          actions.changeMutation(visitKey, (now) => ({ ...now, confirming: null, turn: now.turn + 1 }));
          onAnswered();
        }}
      />
    );
  }
  return <MutationForm {...props} onSend={(filled) => (isDestructive(filled.context.operation) ? ask(filled) : actions.send(visitKey, filled))} />;
}

function MutationForm({ visitKey, visit, actions, listViews, onAct, onSend }: MutationScreenProps & { readonly onSend: (filled: Filled) => void }) {
  const { submission, reading, gone, turn, toPutBack } = visit;
  const locked = isLocked(visit);
  // What was sent stays as it was sent, whatever the service says of the operation by now.
  const shown = locked && submission ? { ...visit, context: submission.context, form: submission.form, problems: [] } : visit;
  const { context, form } = shown;
  const { description, operation } = context;
  const button = useRef<HTMLButtonElement>(null);
  const [timesReopened, setTimesReopened] = useState(0);
  // Read anew for each time the form opens, as what was sent can have changed what the record is called.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const labelsBefore = useMemo(() => actions.newLabels(description), [actions, description, timesReopened]);
  // For the same reason, those read since it was sent. Never made here: while an
  // answer comes in, React can draw this over and over, each time with new ones.
  const labels = submission?.state.is === 'settled' ? submission.labels : labelsBefore;

  const recordId = locked ? null : recordIdIn(context, form);
  const isToRead = recordId !== null && reading?.id !== recordId;
  const isReading = isToRead || (!locked && reading?.is === 'reading');
  useEffect(() => {
    if (isToRead) actions.readRecord(visitKey, context, recordId);
  }, [actions, visitKey, context, isToRead, recordId]);

  const state = submission?.state;
  const now = state?.is;
  // A control that had the focus loses it by being disabled, and Try again by going.
  useEffect(() => {
    if (locked && document.activeElement === document.body) button.current?.focus();
  }, [locked, now]);

  const toForm = () => {
    setTimesReopened((times) => times + 1);
    actions.changeMutation(visitKey, (now) => ({
      ...now,
      // What worked gave the record another version, so it is read again.
      ...(outcome?.is === 'worked' && versionOfRecord(now.context) !== null
        ? { form: withoutVersion(now.context, now.form), reading: null, filledFrom: [], versionBefore: null }
        : {}),
      submission: null,
      earlier: now.submission && isUnsettled(now.submission.state) ? [...now.earlier, now.submission] : now.earlier,
      turn: now.turn + 1,
    }));
  };
  const isOnChanged = isOnChangedRecord(visit);
  const changed = !isReading && !isOnChanged && !locked && reading?.id === recordId ? reading?.changed : null;
  const readAgain = (id: string) => {
    actions.changeMutation(visitKey, (now) => ({ ...now, form: isOnChangedRecord(now) ? withoutVersion(now.context, now.form) : now.form }));
    actions.readRecord(visitKey, context, id);
  };
  const isIdle = locked || gone || isReading || isOnChanged;

  function press(): boolean {
    if (isIdle) return false;
    const sent = toVariables(context, form);
    if ('problems' in sent) {
      // Without a record there is no version to ask for yet.
      const version = recordId === null ? versionOfRecord(context) : null;
      const problems = sent.problems.filter(({ path }) => version === null || path[0] !== version);
      actions.changeMutation(visitKey, (now) => ({ ...now, problems, refusals: now.refusals + 1 }));
      return false;
    }
    onSend({ context, form, variables: sent.variables });
    return true;
  }

  const outcome = state?.is === 'settled' ? state.outcome : null;
  const answer = outcome?.is === 'worked' || outcome?.is === 'declared-errors' ? outcome.value : undefined;
  const from = answer !== undefined && submission ? submission : { context, labels };
  const comesBack = (
    <ReturnedFields
      operation={from.context.operation}
      description={from.context.description}
      answer={answer}
      labels={from.labels}
      listViews={listViews}
      onAct={onAct}
      shown={null}
    />
  );
  return (
    <>
      {/* Drawn anew it takes the focus, which was on a button that is gone. */}
      <OperationHeading key={timesReopened} operation={operation} />
      <FormNotices visit={visit} />
      <div role="status">
        <EarlierSubmissions visit={visit} />
      </div>
      {!locked && <RecordNotice visit={visit} isReading={isReading} isOnChanged={isOnChanged} onReadAgain={readAgain} />}
      <OperationForm
        visit={shown}
        labels={labels}
        onRefused={actions.refused}
        notes={locked ? [] : notesOf(visit)}
        disabled={locked || toPutBack !== null}
        onChange={(change) => actions.changeMutation(visitKey, (now) => withForm(now, change))}
        turn={turn}
        onPress={press}
      >
        <div role="status">{changed && <ChangedRecord visit={visit} changed={changed} />}</div>
        <div className="buttons">
          <button
            ref={button}
            type="submit"
            className="button button-main"
            aria-disabled={isIdle}
            onClick={(event) => {
              // Refused at once, it can be pressed again at once.
              if (goesOnWithLastPress(event)) event.preventDefault();
            }}
          >
            Send
          </button>
          {isOnChanged && !isReading && recordId !== null && (
            <button type="button" className="button" onClick={() => readAgain(recordId)}>
              Show what changed
            </button>
          )}
          {/* Beside Send and never in its place: pressed over and over, Send then sends once. */}
          {state?.is === 'unknown' && state.canTryAgain && (
            // @spec(ui.screens.mutation.actions.try-again)
            <button type="button" className="button" aria-disabled={gone} onClick={() => !gone && submission?.handle?.tryAgain()}>
              Try again
            </button>
          )}
          {state?.is === 'unknown' && (
            <button type="button" className="button" onClick={toForm}>
              Change it
            </button>
          )}
          {locked && state?.is === 'settled' && (
            <button type="button" className="button" onClick={toForm}>
              Run it again
            </button>
          )}
        </div>
      </OperationForm>
      <div role="status">{submission && <Outcome submission={submission} />}</div>
      <section className="comes-back" aria-labelledby="comes-back">
        {answer === undefined ? (
          <FoldedStructure headingId="comes-back">{comesBack}</FoldedStructure>
        ) : (
          <>
            <h2 id="comes-back">What came back</h2>
            {comesBack}
          </>
        )}
      </section>
    </>
  );
}

interface RecordNoticeProps {
  readonly visit: MutationVisit;
  readonly isReading: boolean;
  /** The last try was refused because the record had changed, and it hasn't been read since. */
  readonly isOnChanged: boolean;
  readonly onReadAgain: (id: string) => void;
}

/** Whether the form holds the record's values as they are now. */
function RecordNotice({ visit, isReading, isOnChanged, onReadAgain }: RecordNoticeProps) {
  const { reading } = visit;
  const notes = notesOf(visit);
  const isInDoubt = !isReading && reading !== null && (reading.is === 'not-found' || notes.length > 0);
  return (
    <>
      <div role="status">
        {isReading && <p className="is-running">Reading the record…</p>}
        {isInDoubt && (
          <p className="notice notice-warn">
            {reading.is === 'not-found'
              ? 'There is no such record.'
              : `${whyInDoubt(reading)} Some values below may be out of date or aren’t known. Each says so.`}
            {/* The version is then that of the older record, and stays so however often it is read. */}
            {isOnChanged && reading.is === 'read' && reading.outOfDate.length > 0 && ' To send this, enter those values yourself, then read the record again.'}
          </p>
        )}
      </div>
      {isInDoubt && (
        <div className="buttons">
          <button type="button" className="button" onClick={() => onReadAgain(reading.id)}>
            Read the record again
          </button>
        </div>
      )}
    </>
  );
}

/** @spec(ui.screens.mutation.rules.changed-since) */
function ChangedRecord({ visit: { context }, changed }: { readonly visit: MutationVisit; readonly changed: readonly ChangedField[] }) {
  const { description } = context;
  if (changed.length === 0) return <p className="notice notice-warn">The record has changed since this form was filled in, but in nothing that shows here.</p>;
  return (
    <div className="notice notice-warn">
      <p>The record has changed since this form was filled in. Check these before you send it:</p>
      <ul>
        {changed.map(({ name, typeName, was, now }) => (
          <li key={name}>
            <code>{name}</code>{' '}
            {was !== undefined && (
              <>
                was <ValueText value={was} typeName={typeName} description={description} clampAs={`${name} before`} /> and{' '}
              </>
            )}
            is now{' '}
            <ValueText value={now} typeName={typeName} description={description} clampAs={`${name} now`} />
          </li>
        ))}
      </ul>
      <p>What you entered yourself is still in the form, and would replace what the record has now.</p>
    </div>
  );
}

function whyInDoubt({ is, notSent }: Reading): string {
  if (is !== 'not-read') return 'Not all of the record could be read.';
  if (notSent === 'not-renewed') return 'The record couldn’t be read, because your sign-in couldn’t be renewed.';
  return notSent === 'ended' ? 'The record couldn’t be read, because your sign-in has ended.' : 'The record couldn’t be read just now.';
}

/** What to know of each value the person has left alone. */
function notesOf({ reading, form }: MutationVisit): readonly FormProblem[] {
  if (!reading || reading.is === 'not-found' || reading.is === 'reading') return [];
  const isLeftAlone = ({ path }: FormProblem) => {
    const entry = entryAt(form, path);
    return entry !== undefined && !isTouched(entry);
  };
  return [
    ...reading.unknown.map((path) => ({
      path,
      message:
        entryAt(form, path)?.is === 'left-out'
          ? 'The record’s current value isn’t known. Left out, the service decides what becomes of it.'
          : 'The record’s current value isn’t known.',
    })),
    ...reading.outOfDate.map((path) => ({ path, message: 'This may be out of date: it is from the answer you came from.' })),
  ].filter(isLeftAlone);
}
