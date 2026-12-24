import { useEffect, useEffectEvent, useMemo, useState } from 'react';
import { sameRecord } from '../../records/records-in-answer.ts';
import { StoredText } from '../answer/index.ts';
import { OperationMarks } from '../parts/operation-marks.tsx';
import { ScreenHeading } from '../parts/screen-heading.tsx';
import { goesOnWithLastPress, stopHeldEnter } from '../parts/same-press.ts';
import { usePressOnce } from '../parts/use-press-once.ts';
import { RecordName } from '../record/index.ts';
import type { VisitActions } from '../visits/visit-actions.ts';
import type { Confirming, MutationVisit } from '../visits/visit.ts';
import { recordsNamed, SentValues } from './sent-values.tsx';

const LABEL_LIMIT_MS = 10_000;

interface ConfirmScreenProps {
  readonly visit: MutationVisit;
  readonly confirming: Confirming;
  readonly actions: VisitActions;
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
}

export function ConfirmScreen({ visit, confirming, actions, onConfirm, onCancel }: ConfirmScreenProps) {
  const { context, variables } = confirming;
  const { operation, description } = context;
  const [labels] = useState(() => actions.newLabels(description));
  const { actsOn, others } = useMemo(() => recordsNamed(context, variables), [context, variables]);
  const { startedFrom } = visit;
  const holding = actsOn && startedFrom && sameRecord(actsOn, startedFrom) ? startedFrom : undefined;
  const [labelsAreThere, setLabelsAreThere] = useState(actsOn === null && others.length === 0);

  useEffect(() => {
    const done = () => setLabelsAreThere(true);
    const timer = setTimeout(done, LABEL_LIMIT_MS);
    void Promise.all([
      actsOn && labels.labelOf(actsOn.entity, actsOn.id, holding),
      ...others.map(({ entity, id }) => labels.labelOf(entity, id)),
    ]).then(done);
    return () => clearTimeout(timer);
  }, [labels, actsOn, others, holding]);

  // Either answer is the only one: a second press would go back twice.
  const answer = usePressOnce<'confirm' | 'cancel'>('answered', (given) => {
    if (given === 'confirm') onConfirm();
    else onCancel();
    return true;
  });

  const cancel = useEffectEvent(() => answer('cancel'));
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // Not one that closed a list, the menu or a dialog.
      if (event.key === 'Escape' && !event.repeat && !event.defaultPrevented && !document.querySelector('dialog[open]')) cancel();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="confirm">
      <ScreenHeading>
        Send <code>{operation.name}</code>?
      </ScreenHeading>
      <p>
        <OperationMarks operation={operation} words />
      </p>
      <p>It can’t be undone from this page.</p>
      {operation.description !== null && (
        <p className="lead">
          <StoredText text={operation.description} />
        </p>
      )}
      {actsOn && (
        <section aria-labelledby="confirm-record">
          <h2 id="confirm-record">Record</h2>
          <p className="confirm-record">
            <span className="record-kind">{actsOn.entity}</span>{' '}
            <RecordName entity={actsOn.entity} id={actsOn.id} labels={labels} holding={holding} />
          </p>
        </section>
      )}
      <section aria-labelledby="confirm-values">
        <h2 id="confirm-values">{actsOn ? 'Other values' : 'Values'}</h2>
        <SentValues context={context} variables={variables} labels={labels} />
      </section>
      <div role="status">{!labelsAreThere && <p className="is-running">Looking up what the records are called…</p>}</div>
      {/* eslint-disable-next-line jsx-a11y-x/no-static-element-interactions -- only hears keys pressed on the controls inside it */}
      <div className="buttons" onKeyDown={stopHeldEnter}>
        <button type="button" className="button" onClick={() => answer('cancel')}>
          Cancel
        </button>
        <button
          type="button"
          className="button button-danger"
          disabled={!labelsAreThere}
          onClick={(event) => {
            // A double click on Send, or on what a record offers, can end here.
            if (!goesOnWithLastPress(event)) answer('confirm');
          }}
        >
          Confirm
        </button>
      </div>
    </div>
  );
}
