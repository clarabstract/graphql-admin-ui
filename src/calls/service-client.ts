import { ApolloClient, ApolloLink, InMemoryCache } from '@apollo/client';
import { Observable } from 'rxjs';
import {
  DESCRIPTION_PATH,
  GRAPHQL_PATH,
  TENANT_HEADER,
} from '../service/addresses.ts';
import type { JsonValue } from '../service/description.ts';
import { type CallFailure, ServiceCallError } from './call-failure.ts';
import {
  DescriptionError,
  isDescription,
  readDescriptionAnswer,
} from './description-query.ts';
import { member } from './json.ts';
import { callOf, type DocumentCall } from './operation-document.ts';

/** Adds the bearer token to `headers`, for a call to `url`. */
export type Authorize = (url: string, headers: Headers) => void | Promise<void>;

export interface ServiceClientOptions {
  readonly fetch: typeof fetch;
  readonly authorize: Authorize;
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
            runOperation(options, call, operation.variables, signal),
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

async function send(
  { fetch, authorize }: ServiceClientOptions,
  url: string,
  headers: Headers,
  init: RequestInit,
): Promise<{ status: number; body: unknown }> {
  headers.set('Accept', 'application/json');
  await authorize(url, headers);
  const response = await fetch(url, {
    ...init,
    headers,
    cache: 'no-store',
    credentials: 'omit',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
  });
  const text = await response.text();
  let body: unknown = null;
  try {
    body = JSON.parse(text);
  } catch {
    // Not JSON, so not the service's own answer.
  }
  return { status: response.status, body };
}

async function runOperation(
  options: ServiceClientOptions,
  call: DocumentCall,
  variables: Record<string, unknown>,
  signal: AbortSignal | null,
): Promise<ApolloLink.Result> {
  let body: unknown;
  try {
    ({ body } = await send(
      options,
      GRAPHQL_PATH,
      new Headers({
        'Content-Type': 'application/json',
        [TENANT_HEADER]: call.tenantId,
      }),
      {
        method: 'POST',
        body: JSON.stringify({
          variables,
          extensions: {
            persistedQuery: { version: 1, sha256Hash: call.documentId },
          },
        }),
        signal,
      },
    ));
  } catch {
    throw new ServiceCallError({ is: 'unknown' });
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
  const errors = member(body, 'errors');
  if (Array.isArray(errors) && errors.length > 0) {
    const code = member(member(errors[0], 'extensions'), 'code');
    const message = member(errors[0], 'message');
    return code === 'BAD_USER_INPUT' ||
      code === 'FORBIDDEN' ||
      code === 'UNAUTHENTICATED'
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
    const { status, body } = await send(options, DESCRIPTION_PATH, headers, {
      method: 'GET',
      signal,
    });
    answer = readDescriptionAnswer(status, body);
  } catch {
    throw new DescriptionError({ is: 'unavailable' });
  }
  if (!isDescription(answer)) throw new DescriptionError(answer);
  return { data: { adminDescription: answer } };
}
