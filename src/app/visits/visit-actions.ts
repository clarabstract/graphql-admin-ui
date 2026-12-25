import type { ApolloClient } from '@apollo/client';
import { callOperation } from '../../calls/call-operation.ts';
import type { SubmissionState } from '../../calls/call-result.ts';
import type { Clock } from '../../calls/clock.ts';
import { freshIdempotencyKey, IDEMPOTENCY_KEY, isDeclaredIdempotent } from '../../calls/idempotency-key.ts';
import type { OperationVariables } from '../../calls/operation-document.ts';
import { settle } from '../../calls/settle.ts';
import { startSubmission } from '../../calls/submission.ts';
import type { FormContext, FormState } from '../../forms/form-state.ts';
import { recordIdIn } from '../../forms/record-id.ts';
import { createLabelReader, type LabelReader } from '../../records/labels.ts';
import { readCurrentRecord } from '../../records/read-record.ts';
import type { AdminDescription } from '../../service/description.ts';
import { browserTimeZone } from '../answer/value-text.tsx';
import { freshId } from './fresh-id.ts';
import { withChange, withNews, withVisit, type Memory } from './memory.ts';
import { withRecordRead } from './start-visit.ts';
import { isUnsettled, type MutationVisit, type QueryVisit, type Run, type Sent, type Visit } from './visit.ts';

/** What was filled in, checked and ready to go. */
export interface Filled {
  readonly context: FormContext;
  readonly form: FormState;
  readonly variables: OperationVariables;
}

/** What the screens do to a visit. The same object for a whole sign-in. */
export interface VisitActions {
  /** Nothing when the visit is gone. */
  changeQuery(key: string, change: (visit: QueryVisit) => QueryVisit): void;
  changeMutation(key: string, change: (visit: MutationVisit) => MutationVisit): void;
  /** `byItself`: nobody pressed anything, so what the screen says of the form stays. */
  run(key: string, filled: Filled, byItself: boolean): void;
  /** Runs this run again as it was, for as many pages as were shown. */
  runAsBefore(key: string, runId: string): void;
  /** A query on a record was refused, or found none. */
  recordRefused(run: Run): void;
  readRecord(key: string, context: FormContext, id: string): void;
  send(key: string, filled: Filled): void;
  newLabels(description: AdminDescription): LabelReader;
  /** The service refused a call that isn't a submission. */
  refused(refusal: { readonly code: string; readonly message: string }): void;
}

export interface VisitActionsOptions {
  readonly client: ApolloClient;
  readonly clock: Clock;
  /** Ends with the sign-in. */
  readonly signal: AbortSignal;
  readonly trackUnsettled: () => () => void;
  readonly update: (change: (memory: Memory) => Memory) => void;
  /** The service said that the token is no good any more. */
  readonly onSignInEnded: (message: string) => void;
  /** What the service said means that its description may have changed. */
  readonly onDescriptionInDoubt: () => void;
}

export function createVisitActions(options: VisitActionsOptions): VisitActions {
  const { client, clock, signal, trackUnsettled, update, onSignInEnded, onDescriptionInDoubt } = options;

  function change(key: string, to: (visit: Visit, memory: Memory) => Visit): void {
    update((memory) => {
      const visit = memory.visits.get(key);
      return visit ? withVisit(memory, key, to(visit, memory)) : memory;
    });
  }
  const changeMutation: VisitActions['changeMutation'] = (key, to) =>
    change(key, (visit) => (visit.kind === 'mutation' ? to(visit) : visit));

  const refused: VisitActions['refused'] = ({ code, message }) => {
    if (code === 'UNAUTHENTICATED') onSignInEnded(message);
    else onDescriptionInDoubt();
  };

  const newLabels = (description: AdminDescription): LabelReader =>
    createLabelReader({ client, description, tenantId: description.tenantId, timeZone: browserTimeZone(), onRefused: refused });

  /** The submission has moved on, whether it is still on the screen or not. */
  function follow(key: string, token: string, to: (sent: Sent) => Sent): void {
    changeMutation(key, (visit) => ({
      ...visit,
      submission: visit.submission?.token === token ? to(visit.submission) : visit.submission,
      earlier: visit.earlier.map((sent) => (sent.token === token ? to(sent) : sent)),
    }));
  }

  function send(key: string, { context, form, variables }: Filled): void {
    if (signal.aborted) return;
    const { operation, description } = context;
    const { tenantId } = description;
    const token = freshId();
    const settled = trackUnsettled();
    signal.addEventListener('abort', settled, { once: true });
    const idempotent = isDeclaredIdempotent(operation);
    const sent = idempotent ? variables : { ...variables, [IDEMPOTENCY_KEY]: freshIdempotencyKey() };
    const labels = newLabels(description);
    const isOnRecord = recordIdIn(context, form) !== null;

    function onChange(state: SubmissionState): void {
      if (!isUnsettled(state)) settled();
      update((memory) => withChange(memory, token, tenantId, state, isOnRecord));
      follow(key, token, (one) => ({ ...one, state }));
      if (state.is !== 'sending') changeMutation(key, (visit) => ({ ...visit, turn: visit.turn + 1 }));
      if (state.is === 'settled' && state.outcome.is === 'refused') refused(state.outcome);
    }

    changeMutation(key, (visit) => ({
      ...visit,
      form,
      lastSent: form,
      problems: [],
      followed: null,
      confirming: null,
      broughtBack: visit.broughtBack?.outcomeUnknown ? { ...visit.broughtBack, toCheck: [], misfits: [] } : null,
      reading: visit.reading ?? {
        token,
        id: recordIdIn(context, form) ?? '',
        is: 'not-needed',
        unknown: [],
        outOfDate: [],
      },
      earlier:
        visit.submission && isUnsettled(visit.submission.state) ? [...visit.earlier, visit.submission] : visit.earlier,
      submission: { token, context, form, state: { is: 'sending', attempt: 1, retrying: false }, handle: null, labels },
    }));
    const handle = startSubmission({
      send: async () => settle(operation, description, await callOperation(client, operation, sent, tenantId)),
      idempotent,
      onChange,
      stop: signal,
      clock,
    });
    follow(key, token, (one) => ({ ...one, handle }));
  }

  return {
    changeQuery: (key, to) => change(key, (visit) => (visit.kind === 'query' ? to(visit) : visit)),
    changeMutation,

    run(key, { context, form, variables }, byItself) {
      const id = freshId();
      const labels = newLabels(context.description);
      const recordId = recordIdIn(context, form);
      const shown = recordId === null ? null : { query: context.operation.name, recordId };
      change(key, (visit, { changeCount }) =>
        visit.kind === 'query'
          ? {
              ...visit,
              problems: [],
              ...(byItself ? {} : { followed: null, broughtBack: null }),
              run: { id, context, variables, shown, labels, cursors: [], pagesWanted: 1, at: changeCount },
            }
          : visit,
      );
    },

    runAsBefore(key, runId) {
      const id = freshId();
      change(key, (visit, memory) =>
        visit.kind === 'query' && visit.run?.id === runId
          ? {
              ...visit,
              run: {
                ...visit.run,
                id,
                labels: newLabels(visit.run.context.description),
                cursors: [],
                pagesWanted: Math.max(visit.run.pagesWanted, visit.run.cursors.length + 1),
                at: memory.changeCount,
              },
            }
          : visit,
      );
    },

    recordRefused({ id, context }) {
      update((memory) => withNews(memory, id, context.description.tenantId));
    },

    readRecord(key, context, id) {
      const { operation, description } = context;
      if (!operation.actsOn) return;
      const token = freshId();
      changeMutation(key, (visit) => ({ ...visit, reading: { token, id, is: 'reading', unknown: [], outOfDate: [] } }));
      const { tenantId } = description;
      const record = { entity: operation.actsOn.entity, id };
      void readCurrentRecord({ client, description, tenantId, record, clock }).then((current) => {
        changeMutation(key, (visit) => withRecordRead(visit, token, current));
        if (current.is === 'not-found') update((memory) => withNews(memory, token, tenantId));
        if (current.is === 'unauthenticated') onSignInEnded(current.message);
        if (current.is === 'failed' && current.refused) onDescriptionInDoubt();
      });
    },

    send,
    newLabels,
    refused,
  };
}
