import { ApolloClient, ApolloLink, InMemoryCache } from '@apollo/client';
import { Observable } from 'rxjs';
import {
  DESCRIPTION_PATH,
  GRAPHQL_PATH,
  TENANT_HEADER,
} from '../service/addresses.ts';
import type { JsonValue } from '../service/description.ts';
import { type CallFailure, ServiceCallError } from './call-failure.ts';
import type { NotSent } from './call-result.ts';
import {
  DescriptionError,
  isDescription,
  readDescriptionAnswer,
} from './description-query.ts';
import { member } from './json.ts';
import { callOf, type DocumentCall } from './operation-document.ts';
import {
  firstError,
  firstErrorCode,
  NotSentError,
  sendWithSignIn,
  type CallSignIn,
} from './sending-with-sign-in.ts';

export interface ServiceClientOptions {
  readonly fetch: typeof fetch;
  readonly signIn: CallSignIn;
}

/**
 * Apollo Client for one service. It takes `DESCRIPTION_QUERY` and the
 * documents `operationDocument` makes, and no other.
 */
export function createServiceClient(
  options: ServiceClientOptions,
): ApolloClient {
  return new ApolloClient({
    link: new ApolloLink((operation) => {
      const call = callOf(operation.query);
      return call
        ? once(call.kind === 'query', (signal) =>
            runOperation(
              options,
              call,
              operation.variables,
              signal,
              maySendIn(operation.getContext()),
            ),
          )
        : once(true, (signal) =>
            readDescription(options, operation.variables, signal),
          );
    }),
    // An answer shows what the service said then, so no record in it is
    // ever updated from another answer.
    cache: new InMemoryCache({ dataIdFromObject: () => undefined }),
    // Running a query again must not be given the answer to an earlier run.
    queryDeduplication: false,
    devtools: { enabled: false },
  });
}

/**
 * Only a query is aborted when nobody waits for it any more. A mutation may
 * have run by then, and its answer is the only way to know.
 */
function once(
  abortable: boolean,
  run: (signal: AbortSignal | null) => Promise<ApolloLink.Result>,
): Observable<ApolloLink.Result> {
  return new Observable((observer) => {
    const abort = abortable ? new AbortController() : null;
    run(abort?.signal ?? null).then(
      (result) => {
        observer.next(result);
        observer.complete();
      },
      (error: unknown) => observer.error(error),
    );
    return () => abort?.abort();
  });
}

/** What `callOperation` put in the operation's context. */
function maySendIn({ maySend }: Record<string, unknown>): () => boolean {
  return typeof maySend === 'function' ? () => maySend() === true : () => true;
}

function notSentOr<T>(error: unknown, otherwise: T): NotSent | T {
  return error instanceof NotSentError
    ? { is: 'not-sent', because: error.because }
    : otherwise;
}

async function runOperation(
  options: ServiceClientOptions,
  call: DocumentCall,
  variables: Record<string, unknown>,
  signal: AbortSignal | null,
  maySend: () => boolean,
): Promise<ApolloLink.Result> {
  let body: unknown;
  try {
    ({ body } = await sendWithSignIn(options.fetch, options.signIn, {
      url: GRAPHQL_PATH,
      headers: new Headers({
        'Content-Type': 'application/json',
        [TENANT_HEADER]: call.tenantId,
      }),
      init: {
        method: 'POST',
        body: JSON.stringify({ query: call.text, variables }),
        signal,
      },
      maySend,
      isTokenRefused: (answer) =>
        firstErrorCode(answer.body) === 'UNAUTHENTICATED',
      messageIn: (refusal) => member(firstError(refusal), 'message'),
    }));
  } catch (error) {
    throw new ServiceCallError(notSentOr(error, { is: 'unknown' }));
  }
  const answer = readAnswer(body, call.name);
  if (answer.is !== 'answered') throw new ServiceCallError(answer);
  return { data: { [call.name]: answer.value } };
}

/** The status isn't looked at: the contract says to go by the code. */
function readAnswer(
  body: unknown,
  name: string,
): { readonly is: 'answered'; readonly value: JsonValue } | CallFailure {
  const error = firstError(body);
  if (error !== undefined) {
    const code = firstErrorCode(body);
    const message = member(error, 'message');
    return code === 'BAD_USER_INPUT' || code === 'FORBIDDEN' || code === 'CONFLICT'
      ? {
          is: 'refused',
          code,
          message: typeof message === 'string' ? message : '',
        }
      : { is: 'unknown' };
  }
  const value = member(member(body, 'data'), name);
  return value === undefined ? { is: 'unknown' } : { is: 'answered', value };
}

async function readDescription(
  options: ServiceClientOptions,
  variables: Record<string, unknown>,
  signal: AbortSignal | null,
): Promise<ApolloLink.Result> {
  const headers = new Headers();
  if (typeof variables.tenant === 'string') {
    headers.set(TENANT_HEADER, variables.tenant);
  }
  let answer;
  try {
    const { status, body } = await sendWithSignIn(
      options.fetch,
      options.signIn,
      {
        url: DESCRIPTION_PATH,
        headers,
        init: { method: 'GET', signal },
        maySend: () => true,
        isTokenRefused: (refusal) => refusal.status === 401,
        messageIn: (refusal) => member(refusal, 'message'),
      },
    );
    answer = readDescriptionAnswer(status, body);
  } catch (error) {
    throw new DescriptionError(notSentOr(error, { is: 'unavailable' }));
  }
  if (!isDescription(answer)) throw new DescriptionError(answer);
  return { data: { adminDescription: answer } };
}
