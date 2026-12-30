import {
  Auth0Client,
  type Cacheable,
  type ICache,
  type WrappedCacheEntry,
} from '@auth0/auth0-spa-js';
import { SIGN_IN_RETURN_PATH } from '../service/addresses.ts';
import type { Tokens } from './refresh-token.ts';
import { originToSignInAt, type SignInApp } from './sign-in-details.ts';

/** What a sign-in brings, and a renewal doesn't. */
export interface SignInTokens extends Tokens {
  /** The person's email address in the ID token, null without one. */
  readonly email: string | null;
}

/** What the session asks of the issuer, so that tests can stand in for it. */
export interface Issuer {
  /**
   * Makes a sign-in ready and hands `leave` where the tab has to go.
   * What finishes it is then in this tab's storage, under
   * `KEPT.libraryTripPrefix`. Nothing else runs between the two.
   */
  startSignIn(
    how: { readonly afresh: boolean },
    leave: (url: string, state: string) => void,
  ): Promise<void>;
  /** Trades the code of a sign-in this tab started for its tokens. */
  finishSignIn(answer: {
    readonly code: string;
    readonly state: string;
  }): Promise<SignInTokens>;
  /** Sends the tab to sign out there. It comes back with `state`. */
  leaveToSignOut(state: string): Promise<void>;
}

/** Throws when the page can't sign in at `app.issuer`. */
export type ConnectIssuer = (app: SignInApp) => Issuer;

/**
 * Auth0, through its own library. The library checks `state` and the
 * ID token's `iss`, `aud` and `nonce`. It is given nothing the person
 * typed, since it stores what it is given as plain text, and is never
 * asked for a token it doesn't have, since it would open a frame.
 * Renewing is `refresh-token.ts`'s: with `useRefreshTokens` the library
 * would start a worker, which the page's policy forbids, and keep the
 * refresh token where the page can't end it.
 */
export const connectAuth0: ConnectIssuer = (app) => {
  const origin = originToSignInAt(app.issuer);
  if (origin === null) throw new Error('The page can’t sign in there.');
  const returnAddress = window.location.origin + SIGN_IN_RETURN_PATH;
  const cache = createTokenCache();
  const client = new Auth0Client({
    domain: origin,
    clientId: app.clientId,
    authorizationParams: {
      audience: app.audience,
      // The library adds `openid`. `email` is for `who-is-signed-in`.
      scope: [...app.scopes, 'email'].join(' '),
      redirect_uri: returnAddress,
    },
    cache,
    anonymousSessionsCacheMode: 'memory',
    useRefreshTokens: false,
    legacySameSiteCookie: false,
  });
  return {
    startSignIn: ({ afresh }, leave) =>
      client.loginWithRedirect({
        authorizationParams: afresh ? { prompt: 'login' } : {},
        openUrl: (url) =>
          leave(url, new URL(url).searchParams.get('state') ?? ''),
      }),

    async finishSignIn(answer) {
      const query = new URLSearchParams(answer);
      try {
        await client.handleRedirectCallback(`${returnAddress}?${query}`);
        const given = await client.getTokenSilently({
          cacheMode: 'cache-only',
          detailedResponse: true,
        });
        if (given?.token_type.toLowerCase() !== 'bearer') {
          throw new Error('The issuer gave no bearer token.');
        }
        const email: unknown = (await client.getUser())?.email;
        return {
          email: typeof email === 'string' && email.trim() !== '' ? email : null,
          accessToken: given.access_token,
          refreshToken: cache.refreshToken(),
          expiresIn: Number.isFinite(given.expires_in)
            ? given.expires_in
            : null,
        };
      } finally {
        // It goes nowhere: the library lets go of its tokens, and of a
        // cookie that says someone is signed in.
        await client.logout({ openUrl: false });
        cache.clear();
      }
    },

    leaveToSignOut: (state) =>
      client.logout({
        logoutParams: { returnTo: `${returnAddress}?state=${state}` },
      }),
  };
};

/** The library's own kind of cache, in memory, but one the page can read. */
function createTokenCache(): ICache & {
  refreshToken(): string | null;
  clear(): void;
} {
  const entries = new Map<string, unknown>();
  return {
    get: <T = Cacheable>(key: string) => entries.get(key) as T | undefined,
    set: (key, entry) => void entries.set(key, entry),
    remove: (key) => void entries.delete(key),
    allKeys: () => [...entries.keys()],
    refreshToken() {
      for (const entry of entries.values()) {
        const token = (entry as Partial<WrappedCacheEntry>).body?.refresh_token;
        if (token) return token;
      }
      return null;
    },
    clear: () => entries.clear(),
  };
}
