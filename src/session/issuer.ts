import type { SignInDetails } from '../service/description.ts';
import {
  SIGN_IN_DETAILS_PATH,
  SIGN_IN_RETURN_PATH,
} from '../service/addresses.ts';
import type { Browser } from './browser.ts';
import { asObject, subtleOf, toBase64Url } from './encoding.ts';
import { fetchJson } from './fetch-json.ts';
import { isBearerToken } from './token.ts';

export type SignInApp = NonNullable<SignInDetails['app']>;

export interface IssuerEndpoints {
  readonly authorization: string;
  readonly token: string;
  /** Null when there is none on the issuer's own origin. */
  readonly endSession: string | null;
}

/** Rejects when they can't be fetched or aren't `SignInDetails`. */
export async function fetchSignInDetails(
  browser: Browser,
  signal: AbortSignal,
): Promise<SignInDetails> {
  const { status, body } = await fetchJson(
    browser,
    browser.location.origin + SIGN_IN_DETAILS_PATH,
    {},
    signal,
  );
  const details = status === 200 ? asObject(body) : null;
  if (!details || typeof details['tokenByHand'] !== 'boolean') {
    throw new Error('The sign-in details are not as expected.');
  }
  const { tokenByHand } = details;
  if (details['app'] === null) return { app: null, tokenByHand };
  const app = asObject(details['app']);
  const { issuer, clientId, audience, scopes } = app ?? {};
  const [read, write]: unknown[] = Array.isArray(scopes) ? scopes : [];
  if (
    typeof issuer !== 'string' ||
    typeof clientId !== 'string' ||
    typeof audience !== 'string' ||
    typeof read !== 'string' ||
    typeof write !== 'string'
  ) {
    throw new Error('The sign-in details are not as expected.');
  }
  return {
    app: { issuer, clientId, audience, scopes: [read, write] },
    tokenByHand,
  };
}

/** Rejects unless the document is as `SignInDetails` requires. */
export async function discover(
  browser: Browser,
  issuer: string,
  signal: AbortSignal,
): Promise<IssuerEndpoints> {
  const { protocol, origin } = new URL(issuer);
  if (protocol !== 'https:' && protocol !== 'http:') {
    throw new Error('The issuer is not a web address.');
  }
  const base = issuer.endsWith('/') ? issuer : `${issuer}/`;
  const { status, body } = await fetchJson(
    browser,
    `${base}.well-known/openid-configuration`,
    {},
    signal,
  );
  const document = status === 200 ? asObject(body) : null;
  const onIssuer = (name: string): string | null => {
    const url = document?.[name];
    return typeof url === 'string' &&
      URL.canParse(url) &&
      new URL(url).origin === origin
      ? url
      : null;
  };
  const authorization = onIssuer('authorization_endpoint');
  const token = onIssuer('token_endpoint');
  if (document?.['issuer'] !== issuer || !authorization || !token) {
    throw new Error('The discovery document is not as required.');
  }
  return { authorization, token, endSession: onIssuer('end_session_endpoint') };
}

export async function signInUrl(
  browser: Browser,
  app: SignInApp,
  endpoints: IssuerEndpoints,
  trip: {
    readonly state: string;
    readonly verifier: string;
    readonly afresh: boolean;
  },
): Promise<string> {
  const challenge = await subtleOf(browser).digest(
    'SHA-256',
    new TextEncoder().encode(trip.verifier),
  );
  return withQuery(endpoints.authorization, {
    response_type: 'code',
    client_id: app.clientId,
    redirect_uri: returnAddress(browser),
    audience: app.audience,
    scope: app.scopes.join(' '),
    state: trip.state,
    code_challenge: toBase64Url(new Uint8Array(challenge)),
    code_challenge_method: 'S256',
    ...(trip.afresh ? { prompt: 'login' } : {}),
  });
}

export function signOutUrl(
  browser: Browser,
  app: SignInApp,
  endSession: string,
  state: string,
): string {
  return withQuery(endSession, {
    client_id: app.clientId,
    post_logout_redirect_uri: returnAddress(browser),
    state,
  });
}

/** Trades the code for an access token. Anything else in it is dropped. */
export async function fetchToken(
  browser: Browser,
  app: SignInApp,
  endpoints: IssuerEndpoints,
  code: string,
  verifier: string,
  signal: AbortSignal,
): Promise<string> {
  const { status, body } = await fetchJson(
    browser,
    endpoints.token,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: app.clientId,
        redirect_uri: returnAddress(browser),
        code,
        code_verifier: verifier,
      }).toString(),
    },
    signal,
  );
  const answer = status === 200 ? asObject(body) : null;
  const token = answer?.['access_token'];
  const type = answer?.['token_type'];
  if (
    !isBearerToken(token) ||
    typeof type !== 'string' ||
    type.toLowerCase() !== 'bearer'
  ) {
    throw new Error('The issuer gave no bearer token.');
  }
  return token;
}

function returnAddress(browser: Browser): string {
  return browser.location.origin + SIGN_IN_RETURN_PATH;
}

function withQuery(address: string, query: Record<string, string>): string {
  const url = new URL(address);
  url.hash = '';
  for (const [name, value] of Object.entries(query)) {
    url.searchParams.set(name, value);
  }
  return url.href;
}
