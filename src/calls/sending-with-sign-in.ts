import type { Authorization } from '../session/session.ts';
import { member } from './json.ts';

/** Why a call came to nothing without the service having acted on it. */
export type NotSentReason =
  /** The sign-in couldn't be renewed just now. */
  | 'not-renewed'
  /** The sign-in has ended. */
  | 'ended'
  /** They had left its screen by the time it could be sent. */
  | 'left';

/** What a sign-in does for the calls sent with it. */
export interface CallSignIn {
  authorizationFor(url: string): Promise<Authorization>;
  /** The service didn't accept it. What it gives is for sending it again. */
  refused(refusal: {
    readonly header: string;
    readonly message: string | null;
    readonly isLast: boolean;
  }): Promise<Authorization>;
}

export class NotSentError extends Error {
  override readonly name = 'NotSentError';
  readonly because: NotSentReason;

  constructor(because: NotSentReason) {
    super('The call was not sent.');
    this.because = because;
  }
}

export interface ServiceAnswer {
  readonly status: number;
  /** Null when it isn't JSON, so not the service's own. */
  readonly body: unknown;
}

export interface CallToSend {
  readonly url: string;
  readonly headers: Headers;
  readonly init: RequestInit;
  /** Asked right before each time it is sent. */
  readonly maySend: () => boolean;
  /** Whether the answer says that the token isn't accepted. */
  readonly isTokenRefused: (answer: ServiceAnswer) => boolean;
  readonly messageIn: (body: unknown) => unknown;
}

/**
 * Sends it with the sign-in's token, and once more as it was when the
 * service didn't accept that one. Rejects with a `NotSentError` when the
 * service has not acted on it, and with whatever `fetch` does.
 * @spec(ui.everywhere.renews-by-itself)
 * @spec(ui.everywhere.renewal-fails)
 */
export async function sendWithSignIn(
  fetch: typeof globalThis.fetch,
  signIn: CallSignIn,
  call: CallToSend,
): Promise<ServiceAnswer> {
  let authorization = await signIn.authorizationFor(call.url);
  for (let isLast = false; ; isLast = true) {
    if (authorization.is !== 'given') throw new NotSentError(authorization.is);
    if (!call.maySend()) throw new NotSentError('left');
    const { header } = authorization;
    const headers = new Headers(call.headers);
    headers.set('Accept', 'application/json');
    headers.set('Authorization', header);
    const response = await fetch(call.url, {
      ...call.init,
      headers,
      cache: 'no-store',
      credentials: 'omit',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
    });
    const answer = {
      status: response.status,
      body: parsed(await response.text()),
    };
    if (!call.isTokenRefused(answer)) return answer;
    const message = call.messageIn(answer.body);
    authorization = await signIn.refused({
      header,
      message: typeof message === 'string' ? message : null,
      isLast,
    });
    if (isLast && authorization.is === 'given') {
      throw new NotSentError('not-renewed');
    }
  }
}

function parsed(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** The code of the first error in an answer from `/graphql`. */
export const firstErrorCode = (body: unknown): unknown =>
  member(member(firstError(body), 'extensions'), 'code');

export function firstError(body: unknown): unknown {
  const errors = member(body, 'errors');
  return Array.isArray(errors) ? errors[0] : undefined;
}
