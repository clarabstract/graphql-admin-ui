/**
 * A small stand-in for Auth0 on its own port: `/authorize` with PKCE, `/oauth/token`,
 * `/oauth/revoke` and `/v2/logout`. */
import { createHash, randomBytes } from 'node:crypto';
import type { ServerResponse } from 'node:http';
import { listen, type LoggedRequest } from './http.ts';
import { createSigner, type Signer } from './tokens.ts';
import { claimsFor, emailOf, USERS, type UserName } from './users.ts';

export interface IssuerClient {
  readonly clientId: string;
  /** The one address it may send back to, compared exactly. */
  readonly redirectUri: string;
  readonly audience: string;
  readonly scopes: readonly string[];
}

export interface IssuerKnobs {
  /** `stays`: signing out shows a page and doesn't send back. */
  endSession: 'returns' | 'stays';
  /** `fail`: 400 `invalid_grant`. */
  token: 'ok' | 'fail' | 'html' | 'drop';
  /** What the ID token says in place of the truth. `undefined` leaves a claim out. */
  idToken: Record<string, unknown>;
  /** The token answer's own words in place of the truth. */
  tokenAnswer: Record<string, unknown>;
  /** Sends back with `error=` this, such as `access_denied`, in place of a code. */
  authorizeError: string | null;
  /**
   * Of a renewal. `drop` breaks the connection, `lost` renews and then breaks
   * it, `hang` never answers, and an object is an answer with that error.
   */
  renewal: 'ok' | 'drop' | 'lost' | 'hang' | 'html' | { readonly status: number; readonly error?: string; readonly error_description?: string };
  /** False: signing in gets no refresh token. */
  givesRefreshToken: boolean;
  /** Whom a renewal is for, in place of the one who signed in. */
  renewsFor: UserName | null;
  /** Seconds an access token lasts. */
  tokenLifetime: number;
}

export interface FakeIssuer {
  /** As in `SignInDetails.app.issuer`, with its final `/`. */
  readonly issuer: string;
  readonly origin: string;
  readonly requests: LoggedRequest[];
  readonly knobs: IssuerKnobs;
  readonly signer: Signer;
  register(client: IssuerClient): void;
  /** Whether a renewal with this refresh token would work. */
  isLive(refreshToken: string): boolean;
  /** The refresh tokens that work now. */
  liveRefreshTokens(): readonly string[];
  /** Ends every refresh token, as an administrator could. */
  endRefreshTokens(): void;
  /** Forgets every signed-in browser. */
  forgetSessions(): void;
  close(): Promise<void>;
}

const escape = (text: string) => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

export async function startFakeIssuer(options: { readonly port?: number; readonly reachedAt?: string } = {}): Promise<FakeIssuer> {
  const signer = await createSigner();
  const requests: LoggedRequest[] = [];
  const knobs: IssuerKnobs = {
    endSession: 'returns',
    token: 'ok',
    idToken: {},
    tokenAnswer: {},
    authorizeError: null,
    renewal: 'ok',
    givesRefreshToken: true,
    renewsFor: null,
    tokenLifetime: 3600,
  };
  const clients: IssuerClient[] = [];
  const sessions = new Map<string, UserName>();
  const codes = new Map<string, { user: UserName; client: IssuerClient; challenge: string; scope: string; nonce: string }>();

  /** By refresh token, used ones included. Those of one sign-in share a `family`. */
  const refreshTokens = new Map<string, { user: UserName; client: IssuerClient; scope: string; family: { isLive: boolean }; isUsed: boolean }>();
  const isLive = (token: string) => {
    const held = refreshTokens.get(token);
    return held !== undefined && held.family.isLive && !held.isUsed;
  };
  function newRefreshToken(user: UserName, client: IssuerClient, scope: string, family = { isLive: true }): string {
    const token = `refresh-${randomBytes(24).toString('base64url')}`;
    refreshTokens.set(token, { user, client, scope, family, isUsed: false });
    return token;
  }
  const accessToken = (user: UserName, client: IssuerClient, scope: string) =>
    signer.sign(
      { iss: `${server.origin}/`, ...claimsFor(user, scope), aud: client.audience, jti: randomBytes(9).toString('base64url') },
      knobs.tokenLifetime,
    );

  async function renew(res: ServerResponse, form: URLSearchParams, cors: Record<string, string>): Promise<void> {
    const { renewal } = knobs;
    if (renewal === 'hang') return;
    if (renewal === 'drop') return void res.socket?.destroy();
    if (renewal === 'html') {
      res.writeHead(502, { 'Content-Type': 'text/html', ...cors });
      return void res.end('<h1>Bad gateway</h1>');
    }
    if (typeof renewal === 'object') {
      const { status, ...answer } = renewal;
      return json(res, status, answer, cors);
    }
    const token = form.get('refresh_token') ?? '';
    const held = refreshTokens.get(token);
    if (!held || !isLive(token) || form.get('client_id') !== held.client.clientId) {
      // One used twice may be stolen: Auth0 then ends all of its sign-in.
      if (held?.isUsed) held.family.isLive = false;
      return json(res, 403, { error: 'invalid_grant', error_description: 'Unknown or invalid refresh token.' }, cors);
    }
    held.isUsed = true;
    const next = newRefreshToken(held.user, held.client, held.scope, held.family);
    if (renewal === 'lost') return void res.socket?.destroy();
    const access = await accessToken(knobs.renewsFor ?? held.user, held.client, held.scope);
    json(res, 200, { access_token: access, refresh_token: next, token_type: 'Bearer', expires_in: knobs.tokenLifetime, scope: held.scope }, cors);
  }

  function page(res: ServerResponse, status: number, body: string): void {
    res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(`<!doctype html><meta charset="utf-8"><title>Fake issuer</title>${body}`);
  }
  function redirect(res: ServerResponse, to: string, params: Record<string, string>, extra: Record<string, string> = {}): void {
    const url = new URL(to);
    for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value);
    res.writeHead(302, { Location: url.href, 'Cache-Control': 'no-store', ...extra });
    res.end();
  }
  function json(res: ServerResponse, status: number, value: unknown, extra: Record<string, string>): void {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...extra });
    res.end(JSON.stringify(value));
  }

  /** Signs `user` in for the request, or says why not. */
  function grant(res: ServerResponse, query: URLSearchParams, user: UserName, cookie: Record<string, string> = {}): void {
    const client = clientFor(query)!;
    const code = randomBytes(24).toString('base64url');
    codes.set(code, { user, client, challenge: query.get('code_challenge')!, scope: query.get('scope')!, nonce: query.get('nonce')! });
    redirect(res, client.redirectUri, { code, state: query.get('state')! }, cookie);
  }
  const clientFor = (query: URLSearchParams) =>
    clients.find((c) => c.clientId === query.get('client_id') && c.redirectUri === query.get('redirect_uri'));

  /** Whether the authorization request is good; answers it when it isn't. */
  function acceptable(res: ServerResponse, query: URLSearchParams): boolean {
    const client = clientFor(query);
    if (!client) {
      page(res, 400, '<h1>Unknown client or return address</h1>');
      return false;
    }
    const scopes = (query.get('scope') ?? '').split(' ');
    const wrong =
      query.get('response_type') !== 'code' ? 'response_type'
      : query.get('code_challenge_method') !== 'S256' || !query.get('code_challenge') ? 'code_challenge'
      : !query.get('state') ? 'state'
      : !query.get('nonce') ? 'nonce'
      : query.get('audience') !== client.audience ? 'audience'
      : ![...client.scopes, 'openid', 'email'].every((s) => scopes.includes(s)) ? 'scope'
      : null;
    const error = wrong ? 'invalid_request' : knobs.authorizeError;
    if (error === null) return true;
    redirect(res, client.redirectUri, {
      error,
      error_description: wrong ? `Bad ${wrong}` : 'The issuer <b>says no</b>',
      state: query.get('state') ?? '',
    });
    return false;
  }

  const server = await listen(options.port ?? 0, requests, async (req, res, logged) => {
    const url = new URL(logged.path, server.origin);
    const cors: Record<string, string> = {};
    const from = req.headers.origin;
    if (from && clients.some((c) => new URL(c.redirectUri).origin === from)) {
      cors['Access-Control-Allow-Origin'] = from;
      cors['Vary'] = 'Origin';
    }
    const cookieName = `fake_issuer_${server.port}`;
    const sid = new RegExp(`(?:^|; )${cookieName}=([^;]+)`).exec(req.headers.cookie ?? '')?.[1];

    if (req.method === 'OPTIONS' && url.pathname !== '/oauth/revoke') {
      res.writeHead(204, { ...cors, 'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Allow-Headers': 'content-type, auth0-client' });
      res.end();
    } else if (url.pathname === '/authorize' && req.method === 'GET') {
      const query = url.searchParams;
      if (!acceptable(res, query)) return;
      const user = sid ? sessions.get(sid) : undefined;
      if (user && query.get('prompt') !== 'login') return grant(res, query, user);
      const buttons = Object.keys(USERS).map((name) => `<p><button name="user" value="${name}">${name}</button></p>`);
      page(res, 200, `<h1>Sign in</h1><form method="post" action="/login"><input type="hidden" name="request" value="${escape(url.search)}">${buttons.join('')}</form>`);
    } else if (url.pathname === '/login' && req.method === 'POST') {
      const form = new URLSearchParams(logged.body);
      const query = new URLSearchParams(form.get('request') ?? '');
      const user = form.get('user') as UserName;
      if (!Object.hasOwn(USERS, user)) return page(res, 400, '<h1>No such user</h1>');
      if (!acceptable(res, query)) return;
      const id = randomBytes(18).toString('base64url');
      sessions.set(id, user);
      grant(res, query, user, { 'Set-Cookie': `${cookieName}=${id}; Path=/; HttpOnly; SameSite=Lax` });
    } else if (url.pathname === '/oauth/token' && req.method === 'POST') {
      if (knobs.token === 'drop') return void res.socket?.destroy();
      if (knobs.token === 'html') {
        res.writeHead(502, { 'Content-Type': 'text/html', ...cors });
        return void res.end('<h1>Bad gateway</h1>');
      }
      const form = new URLSearchParams(logged.body);
      if (form.get('grant_type') === 'refresh_token') return renew(res, form, cors);
      const code = form.get('code') ?? '';
      const held = codes.get(code);
      codes.delete(code);
      const challenge = createHash('sha256').update(form.get('code_verifier') ?? '').digest('base64url');
      const good =
        knobs.token === 'ok' &&
        held !== undefined &&
        form.get('grant_type') === 'authorization_code' &&
        form.get('client_id') === held.client.clientId &&
        form.get('redirect_uri') === held.client.redirectUri &&
        challenge === held.challenge;
      if (!good) return json(res, 400, { error: 'invalid_grant' }, cors);
      const access = await accessToken(held.user, held.client, held.scope);
      const refresh = knobs.givesRefreshToken ? { refresh_token: newRefreshToken(held.user, held.client, held.scope) } : {};
      const { sub } = claimsFor(held.user, held.scope) as { sub: string };
      const id = await signer.sign({ iss: `${server.origin}/`, sub, email: emailOf(held.user), aud: held.client.clientId, nonce: held.nonce, ...knobs.idToken });
      const answer = { ...refresh, access_token: access, id_token: id, token_type: 'Bearer', expires_in: knobs.tokenLifetime, scope: held.scope };
      json(res, 200, { ...answer, ...knobs.tokenAnswer }, cors);
    } else if (url.pathname === '/oauth/revoke' && req.method === 'POST') {
      // As Auth0: no CORS headers, and 200 whatever the token is.
      const form = new URLSearchParams(logged.body);
      const held = refreshTokens.get(form.get('token') ?? '');
      if (held && held.client.clientId === form.get('client_id')) held.family.isLive = false;
      res.writeHead(200, { 'Cache-Control': 'no-store' });
      res.end();
    } else if (url.pathname === '/v2/logout' && req.method === 'GET') {
      // Auth0 leaves the query out when it compares this address.
      const back = url.searchParams.get('returnTo') ?? '';
      const client = clients.find((c) => c.clientId === url.searchParams.get('client_id') && c.redirectUri === back.split('?')[0]);
      if (!client) return page(res, 400, '<h1>Unknown client or return address</h1>');
      if (sid) sessions.delete(sid);
      if (knobs.endSession === 'stays') return page(res, 200, '<h1>You are signed out here</h1>');
      redirect(res, back, {}, {
        'Set-Cookie': `${cookieName}=; Path=/; Max-Age=0`,
      });
    } else {
      page(res, 404, '<h1>Not found</h1>');
    }
  }, options.reachedAt);

  return {
    issuer: `${server.origin}/`,
    origin: server.origin,
    requests,
    knobs,
    signer,
    isLive,
    liveRefreshTokens: () => [...refreshTokens.keys()].filter(isLive),
    endRefreshTokens: () => refreshTokens.forEach(({ family }) => (family.isLive = false)),
    register: (client) => void clients.push(client),
    forgetSessions: () => sessions.clear(),
    close: () => server.close(),
  };
}
