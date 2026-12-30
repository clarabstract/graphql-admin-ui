import { member } from '../../calls/json.ts';
import type { Settled } from '../../calls/call-result.ts';
import { StoredText } from '../answer/index.ts';
import { notSentText } from '../parts/not-sent-text.ts';
import { isUnsettled, type MutationVisit, type Sent } from '../visits/visit.ts';

/** What came of the submission on the screen, in words. */
export function Outcome({ submission }: { readonly submission: Sent }) {
  const { state, context } = submission;
  if (state.is === 'sending') {
    return <p className="is-running">{state.retrying ? 'No answer yet. Trying again…' : 'Sending…'}</p>;
  }
  if (state.is === 'unknown') {
    return (
      <p className="outcome is-doubtful">
        {state.notSent !== null && `${notSentText(state.notSent)} This try changed nothing, but an earlier one may have. `}
        It isn’t known whether anything changed.
        {!context.operation.idempotent && ' The change may have been made: check before you send it again.'}
      </p>
    );
  }
  const { outcome, earlierMayHaveRun } = state;
  if (outcome.is === 'worked') return <p className="outcome is-good">It worked.</p>;
  return (
    <p className="outcome is-bad">
      <Refusal outcome={outcome} />{' '}
      {earlierMayHaveRun ? 'This try changed nothing, but an earlier one may have.' : 'Nothing was changed.'}
    </p>
  );
}

function Refusal({ outcome }: { readonly outcome: Exclude<Settled, { is: 'worked' }> }) {
  if (outcome.is === 'not-found') return 'There is no such record.';
  if (outcome.is === 'declared-errors') return 'The service refused this, as shown below.';
  if (outcome.is === 'not-sent') return notSentText(outcome.because);
  if (outcome.code === 'CONFLICT') return 'The record has changed since this form was filled in.';
  return (
    <>
      {outcome.code === 'FORBIDDEN' ? 'You may not run this.' : 'The service refused this.'} It said:{' '}
      <StoredText text={outcome.message} />
    </>
  );
}

/** What is known of submissions the person moved on from. */
export function EarlierSubmissions({ visit }: { readonly visit: MutationVisit }) {
  const { earlier, broughtBack, context } = visit;
  const again = !context.operation.idempotent && ' Sending it again may make the change twice.';
  const mayHave = 'The earlier submission may have gone through.';
  return (
    <>
      {broughtBack && !broughtBack.outcomeUnknown && (
        <p className="notice">
          {broughtBack.was === 'worked'
            ? 'This worked before you had to sign in again. Nothing was sent since.'
            : 'You had to sign in again, so this wasn’t sent.'}
        </p>
      )}
      {broughtBack?.outcomeUnknown && (
        <p className="notice notice-warn">
          {mayHave}
          {again}
        </p>
      )}
      {earlier.map((sent) => (
        <p key={sent.token} className="notice notice-warn">
          {isUnsettled(sent.state) ? (
            <>
              {mayHave}
              {again}
            </>
          ) : (
            <WhatItWas sent={sent} />
          )}
        </p>
      ))}
    </>
  );
}

function WhatItWas({ sent }: { readonly sent: Sent }) {
  const { state, context } = sent;
  if (state.is !== 'settled') return null;
  const { outcome } = state;
  switch (outcome.is) {
    case 'worked':
      return 'The earlier submission did go through: it worked.';
    case 'not-found':
      return 'The earlier submission changed nothing: there is no such record.';
    case 'not-sent':
      return 'The earlier submission wasn’t sent, so it changed nothing.';
    case 'refused':
      return (
        <>
          The earlier submission was refused and changed nothing. The service said: <StoredText text={outcome.message} />
        </>
      );
    case 'declared-errors': {
      const shape = context.operation.responseShape;
      const errors = (shape.kind === 'object' ? shape.fields : [])
        .filter((field) => field.shape.kind === 'errors')
        .flatMap((field) => {
          const given = member(outcome.value, field.name);
          return Array.isArray(given) ? given : [];
        });
      return (
        <>
          The earlier submission was refused and changed nothing:
          {errors.map((error, index) => (
            <span key={index}>
              {' '}
              <code>
                <StoredText text={textAt(error, '__typename')} />
              </code>{' '}
              <StoredText text={textAt(error, 'message')} />
            </span>
          ))}
        </>
      );
    }
  }
}

function textAt(value: unknown, name: string): string {
  const text = member(value, name);
  return typeof text === 'string' ? text : '';
}
