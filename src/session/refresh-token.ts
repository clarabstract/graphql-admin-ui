import type { Browser } from './browser.ts';
import { asObject } from './encoding.ts';
import { fetchJson, type JsonAnswer } from './fetch-json.ts';
import type { SignInApp } from './sign-in-details.ts';
import { isBearerToken } from './token.ts';

/** What the issuer gave in one go. */
export interface Tokens {
  readonly accessToken: string;
  /** Null when it gave none. */
  readonly refreshToken: string | null;
  /** Seconds the access token lasts, null when it didn't say. */
  readonly expiresIn: number | null;
}

export type Renewal =
  | { readonly is: 'renewed'; readonly tokens: Tokens }
  /** `isTokenDead`: the refresh token is no good any more. */
  | { readonly is: 'refused'; readonly isTokenDead: boolean }
  /** `refreshToken`: the answer was no good, but had a new one in it. */
  | { readonly is: 'no-answer'; readonly refreshToken: string | null };

/** What the Action at the issuer says when it is broken itself. */
const TRY_AGAIN_LATER =
  "Signing in isn't working right now. Try again in a few minutes.";

/**
 * Never rejects. Gives up after 30 seconds, as `fetchJson` does.
 * @spec(ui.everywhere.renews-by-itself)
 */
export async function renewTokens(
  browser: Browser,
  app: SignInApp,
  refreshToken: string,
): Promise<Renewal> {
  try {
    const answer = await fetchJson(
      browser,
      `${app.issuer}oauth/token`,
      form({
        grant_type: 'refresh_token',
        client_id: app.clientId,
        refresh_token: refreshToken,
      }),
      new AbortController().signal,
    );
    return readRenewal(answer);
  } catch {
    return { is: 'no-answer', refreshToken: null };
  }
}

/** @spec(ui.everywhere.renewal-fails) */
function readRenewal({ status, body }: JsonAnswer): Renewal {
  const answer = asObject(body);
  const error = answer?.['error'];
  if (typeof error === 'string') {
    if (error === 'invalid_grant') return { is: 'refused', isTokenDead: true };
    const isRefused =
      error === 'access_denied'
        ? answer?.['error_description'] !== TRY_AGAIN_LATER
        : status >= 400 && status <= 499 && status !== 429;
    return isRefused
      ? { is: 'refused', isTokenDead: false }
      : { is: 'no-answer', refreshToken: null };
  }
  if (status !== 200) return { is: 'no-answer', refreshToken: null };
  const accessToken = answer?.['access_token'];
  const type = answer?.['token_type'];
  const expiresIn = answer?.['expires_in'];
  const next = answer?.['refresh_token'];
  const refreshToken = typeof next === 'string' && next !== '' ? next : null;
  return isBearerToken(accessToken) &&
    typeof type === 'string' &&
    type.toLowerCase() === 'bearer'
    ? {
        is: 'renewed',
        tokens: {
          accessToken,
          refreshToken,
          expiresIn: typeof expiresIn === 'number' ? expiresIn : null,
        },
      }
    : { is: 'no-answer', refreshToken };
}

/**
 * Asks the issuer to end a refresh token. The request is on its way when
 * this returns, and leaving the page doesn't cut it off. The promise
 * settles when it is over, and never says how it went: the issuer sends
 * no CORS headers there, so the page can't read the answer. `no-cors`
 * can't refuse a redirect, but the page's `connect-src` lets one reach
 * only the issuer and the service.
 * @spec(ui.everywhere.leaves-nothing-behind)
 */
export async function endRefreshToken(
  browser: Browser,
  app: SignInApp,
  refreshToken: string,
): Promise<void> {
  try {
    await browser.fetch(`${app.issuer}oauth/revoke`, {
      ...form({ client_id: app.clientId, token: refreshToken }),
      mode: 'no-cors',
      keepalive: true,
      cache: 'no-store',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    });
  } catch {
    // Nothing can be done about it, and nobody can be told more.
  }
}

/** Form-encoded, so that the browser asks the issuer nothing first. */
function form(fields: Record<string, string>): RequestInit {
  return {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(fields).toString(),
  };
}
