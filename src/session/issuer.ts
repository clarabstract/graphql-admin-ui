import { Auth0Client } from '@auth0/auth0-spa-js';
import { SIGN_IN_RETURN_PATH } from '../service/addresses.ts';
import { originToSignInAt, type SignInApp } from './sign-in-details.ts';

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
  /** Trades the code of a sign-in this tab started for an access token. */
  finishSignIn(answer: {
    readonly code: string;
    readonly state: string;
  }): Promise<string>;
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
 */
export const connectAuth0: ConnectIssuer = (app) => {
  const origin = originToSignInAt(app.issuer);
  if (origin === null) throw new Error('The page can’t sign in there.');
  const returnAddress = window.location.origin + SIGN_IN_RETURN_PATH;
  const client = new Auth0Client({
    domain: origin,
    clientId: app.clientId,
    authorizationParams: {
      audience: app.audience,
      // The library adds `openid`.
      scope: app.scopes.join(' '),
      redirect_uri: returnAddress,
    },
    cacheLocation: 'memory',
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
        return given.access_token;
      } finally {
        // It goes nowhere: the library lets go of its tokens, and of a
        // cookie that says someone is signed in.
        await client.logout({ openUrl: false });
      }
    },

    leaveToSignOut: (state) =>
      client.logout({
        logoutParams: { returnTo: `${returnAddress}?state=${state}` },
      }),
  };
};
