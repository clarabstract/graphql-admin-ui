import type { SignInDetails } from '../service/description.ts';
import { SIGN_IN_DETAILS_PATH } from '../service/addresses.ts';
import type { Browser } from './browser.ts';
import { asObject } from './encoding.ts';
import { fetchJson } from './fetch-json.ts';

export type SignInApp = NonNullable<SignInDetails['app']>;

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
  const [read, write, admin, offline]: unknown[] = Array.isArray(scopes)
    ? scopes
    : [];
  if (
    typeof issuer !== 'string' ||
    typeof clientId !== 'string' ||
    typeof audience !== 'string' ||
    typeof read !== 'string' ||
    typeof write !== 'string' ||
    typeof admin !== 'string' ||
    offline !== 'offline_access'
  ) {
    throw new Error('The sign-in details are not as expected.');
  }
  return {
    app: { issuer, clientId, audience, scopes: [read, write, admin, offline] },
    tokenByHand,
  };
}

/**
 * The origin of an issuer the page can sign in at: an Auth0 tenant or
 * its custom domain, written `https://<domain>/`, or in development
 * one on this computer over http. Null for any other.
 */
export function originToSignInAt(issuer: string): string | null {
  if (!URL.canParse(issuer)) return null;
  const { protocol, hostname, origin } = new URL(issuer);
  const isHere = ['localhost', '127.0.0.1', '[::1]'].includes(hostname);
  const isAllowed = protocol === 'https:' || (protocol === 'http:' && isHere);
  return isAllowed && issuer === `${origin}/` ? origin : null;
}
