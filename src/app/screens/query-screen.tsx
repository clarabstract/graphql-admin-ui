import { useQuery } from '@apollo/client/react';
import { useEffect, useEffectEvent, useMemo, useRef, useState, type ReactNode } from 'react';
import { type CallFailure, callFailure } from '../../calls/call-failure.ts';
import { answerValue } from '../../calls/call-operation.ts';
import { appendPage, listPageOf, nextCursor } from '../../calls/list-page.ts';
import { returnsRecord } from '../../calls/settle.ts';
import { needsNoTyping } from '../../forms/needs-no-typing.ts';
import { toVariables } from '../../forms/to-variables.ts';
import { ReturnedFields, StoredText, type ListViews } from '../answer/index.ts';
import { FoldedStructure } from '../parts/folded-structure.tsx';
import { FormNotices } from '../parts/form-notices.tsx';
import { notSentText } from '../parts/not-sent-text.ts';
import { OperationForm } from '../parts/operation-form.tsx';
import { OperationHeading } from '../parts/operation-heading.tsx';
import { usePressOnce } from '../parts/use-press-once.ts';
import type { ActOnRecord } from '../record/index.ts';
import { runDocument } from '../visits/run-document.ts';
import { withForm } from '../visits/start-visit.ts';
import type { VisitActions } from '../visits/visit-actions.ts';
import type { QueryVisit, Run } from '../visits/visit.ts';

interface QueryScreenProps {
  readonly visitKey: string;
  readonly visit: QueryVisit;
  readonly actions: VisitActions;
  /** Something happened since its last run that could have changed the answer, or showed that somebody else may have. */
  readonly outdated: boolean;
  readonly listViews: ListViews;
  readonly onAct: ActOnRecord;
}

export function QueryScreen({ visitKey, visit, actions, outdated, listViews, onAct }: QueryScreenProps) {
  const { context, form, run, notRun, opened, gone } = visit;
  const { operation, description } = context;
  const labels = useMemo(() => actions.newLabels(description), [actions, description]);
  // Only coming back to it runs it again, not a change while it shows.
  const [outdatedRun] = useState(outdated ? run?.id : undefined);
  const isOutdated = run !== null && run.id === outdatedRun;

  useEffect(() => {
    if (!opened) {
      actions.changeQuery(visitKey, (now) => ({ ...now, opened: true }));
      if (needsNoTyping(context, form)) {
        const sent = toVariables(context, form);
        if ('variables' in sent) actions.run(visitKey, { context, form, variables: sent.variables }, true);
      }
    } else if (isOutdated && outdatedRun !== undefined) actions.runAsBefore(visitKey, outdatedRun);
  }, [actions, visitKey, opened, context, form, isOutdated, outdatedRun]);

  function pressRun(): boolean {
    const sent = toVariables(context, form);
    if ('variables' in sent) actions.run(visitKey, { context, form, variables: sent.variables }, false);
    else actions.changeQuery(visitKey, (now) => ({ ...now, problems: sent.problems, refusals: now.refusals + 1 }));
    // Running it twice does no harm, and only the last run shows.
    return false;
  }

  const structure = (
    <FoldedStructure headingId="comes-back">
      <ReturnedFields operation={operation} description={description} labels={labels} listViews={listViews} onAct={onAct} shown={null} />
    </FoldedStructure>
  );
  return (
    <>
      <OperationHeading operation={operation} />
      <FormNotices visit={visit} />
      <OperationForm
        visit={visit}
        labels={labels}
        onRefused={actions.refused}
        disabled={false}
        onChange={(change) => actions.changeQuery(visitKey, (now) => withForm(now, change))}
        turn="run"
        onPress={pressRun}
      >
        <div className="buttons">
          <button type="submit" className="button button-main" disabled={gone}>
            Run
          </button>
        </div>
      </OperationForm>
      <section className="comes-back" aria-labelledby="comes-back">
        <div role="status">{notRun && <p className="outcome is-bad">{notSentText(notRun.because)}</p>}</div>
        {notRun && !gone && (
          <div className="buttons">
            <button type="button" className="button" onClick={() => actions.runNotRun(visitKey)}>
              Try again
            </button>
          </div>
        )}
        {run && !isOutdated ? (
          <QueryAnswer key={run.id} visitKey={visitKey} run={run} actions={actions} listViews={listViews} onAct={onAct} structure={structure} canRun={!gone} />
        ) : (
          <>
            <div role="status">{isOutdated && <Running />}</div>
            {structure}
          </>
        )}
      </section>
    </>
  );
}

function Running() {
  return <p className="is-running">Running…</p>;
}

interface QueryAnswerProps {
  readonly visitKey: string;
  readonly run: Run;
  readonly actions: VisitActions;
  readonly listViews: ListViews;
  readonly onAct: ActOnRecord;
  /** What shows until there is an answer. */
  readonly structure: ReactNode;
  readonly canRun: boolean;
}

type MorePages = { readonly is: 'idle' | 'loading' } | { readonly is: 'failed'; readonly failure: CallFailure };

function QueryAnswer({ visitKey, run, actions, listViews, onAct, structure, canRun }: QueryAnswerProps) {
  const { context, variables, labels, shown, cursors, pagesWanted } = run;
  const { operation, description } = context;
  const document = useMemo(() => runDocument({ id: run.id, context }), [run.id, context]);
  const { data, error, fetchMore } = useQuery(document, { variables });
  const [more, setMore] = useState<MorePages>({ is: 'idle' });
  const answer = useMemo(() => (data === undefined ? undefined : answerValue(operation, data)), [operation, data]);
  const page = listPageOf(description, operation);
  const cursor = page && nextCursor(answer);

  const failure = error ? callFailure(error) : null;
  const refusal = failure?.is === 'refused' ? failure : null;
  const isRefused = refusal !== null;
  useEffect(() => {
    if (isRefused) actions.refused();
  }, [actions, isRefused]);

  const notSent = failure?.is === 'not-sent' ? failure.because : null;
  useEffect(() => {
    if (notSent !== null) actions.runNotSent(visitKey, run.id, notSent);
  }, [actions, notSent, run.id, visitKey]);

  const isNotFound = answer === null && returnsRecord(description, operation);
  const isRecordRefused = shown !== null && (isNotFound || refusal !== null);
  const tellRefused = useEffectEvent(() => actions.recordRefused(run));
  useEffect(() => {
    if (isRecordRefused) tellRefused();
  }, [isRecordRefused]);

  // Coming back to several pages, it goes on to the last one by itself.
  const isCatchingUp = cursors.length + 1 < pagesWanted && cursor !== null && more.is === 'idle';
  const isLoadingMore = isCatchingUp || more.is === 'loading';

  /** @spec(ui.screens.query.actions.next-page) */
  function askForMore(): void {
    if (!page || cursor === null) return;
    const append = appendPage(operation);
    fetchMore({
      variables: { ...variables, [page.after]: cursor },
      // Left and come back to, the same page can have been asked for twice.
      updateQuery: (previous, options) =>
        nextCursor(answerValue(operation, previous)) === cursor ? append(previous, options) : previous,
    }).then(
      () => {
        setMore({ is: 'idle' });
        actions.changeQuery(visitKey, (now) =>
          now.run?.id === run.id && !now.run.cursors.includes(cursor)
            ? { ...now, run: { ...now.run, cursors: [...now.run.cursors, cursor] } }
            : now,
        );
      },
      (thrown: unknown) => {
        const failed = callFailure(thrown);
        setMore({ is: 'failed', failure: failed });
        if (failed.is === 'refused') actions.refused();
      },
    );
  }
  const catchUp = useEffectEvent(askForMore);
  useEffect(() => {
    if (isCatchingUp) catchUp();
  }, [isCatchingUp, cursor]);

  const moreButton = useRef<HTMLButtonElement>(null);
  const allLoaded = useRef<HTMLParagraphElement>(null);
  const [hasPressedMore, setHasPressedMore] = useState(false);
  // The button loses the focus by being disabled, and after the last page by going.
  useEffect(() => {
    if (hasPressedMore && !isLoadingMore && window.document.activeElement === window.document.body) (moreButton.current ?? allLoaded.current)?.focus({ preventScroll: true });
  }, [hasPressedMore, isLoadingMore, cursor]);

  const pressMore = usePressOnce(`${cursor} ${more.is}`, () => {
    if (isLoadingMore) return false;
    setMore({ is: 'loading' });
    setHasPressedMore(true);
    askForMore();
    return true;
  });

  const hasAnswer = answer !== undefined && !isNotFound;
  return (
    <>
      {hasAnswer && <h2 id="comes-back">What came back</h2>}
      <div role="status">
        {answer === undefined && !failure && <Running />}
        {isNotFound && <p className="outcome">No such record was found.</p>}
        {refusal && (
          <p className="outcome is-bad">
            {refusal.code === 'FORBIDDEN' ? 'You may not run this.' : 'The service refused this.'} It said:{' '}
            <StoredText text={refusal.message} />
          </p>
        )}
        {failure?.is === 'unknown' && <p className="outcome is-bad">The query failed, or the service couldn’t be reached.</p>}
      </div>
      {failure?.is === 'unknown' && canRun && (
        <div className="buttons">
          <button type="button" className="button" onClick={() => actions.runAsBefore(visitKey, run.id)}>
            Try again
          </button>
        </div>
      )}
      {!hasAnswer ? (
        structure
      ) : (
        <ReturnedFields operation={operation} description={description} answer={answer} labels={labels} listViews={listViews} onAct={onAct} shown={shown} />
      )}
      {cursor !== null && (
        <div className="more">
          <div role="status">
            {isLoadingMore && <p className="is-running">Loading more…</p>}
            {more.is === 'failed' && (
              <p className="outcome is-bad">
                No more could be loaded.
                {more.failure.is === 'not-sent' && ` ${notSentText(more.failure.because)}`}
                {more.failure.is === 'refused' && (
                  <>
                    {' '}
                    The service said: <StoredText text={more.failure.message} />
                  </>
                )}
              </p>
            )}
          </div>
          <div className="buttons">
            <button ref={moreButton} type="button" className="button" disabled={isLoadingMore || !canRun} onClick={() => pressMore()}>
              {more.is === 'failed' ? 'Try again' : 'Load more'}
            </button>
          </div>
        </div>
      )}
      {cursor === null && hasPressedMore && (
        <p ref={allLoaded} tabIndex={-1} className="more">
          That’s all of them.
        </p>
      )}
    </>
  );
}
