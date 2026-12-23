/** A small OpenID issuer on its own port: authorization code with PKCE, and sign-out. */
import { createHash, randomBytes } from 'node:crypto';
import type { ServerResponse } from 'node:http';
import { listen, type LoggedRequest } from './http.ts';
import { createSigner, type Signer } from './tokens.ts';
import { claimsFor, USERS, type UserName } from './users.ts';

export interface IssuerClient {
  readonly clientId: string;
  /** The one address it may send back to, compared exactly. */
  readonly redirectUri: string;
  readonly audience: string;
  readonly scopes: readonly string[];
}

export interface IssuerKnobs {
  /** `none`: discovery has no `end_session_endpoint`. `stays`: it shows a page and doesn't send back. */
  endSession: 'returns' | 'stays' | 'none';
  /** Endpoints discovery puts on another origin (`localhost` for `127.0.0.1`). */
  elsewhere: ('authorization' | 'token' | 'endSession')[];
  /** What discovery says its issuer is, when not the truth. */
  discoveryIssuer: string | null;
  /** `fail`: 500. `html`: not JSON. `drop`: the connection breaks. */
  discovery: 'ok' | 'fail' | 'html' | 'drop';
  /** `fail`: 400 `invalid_grant`. */
  token: 'ok' | 'fail' | 'html' | 'drop';
  /** Sends back with `error=` this, such as `access_denied`, in place of a code. */
  authorizeError: string | null;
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
  /** Forgets every signed-in browser. */
  forgetSessions(): void;
  close(): Promise<void>;
}

const escape = (text: string) => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

export async function startFakeIssuer(options: { readonly port?: number } = {}): Promise<FakeIssuer> {
  const signer = await createSigner();
  const requests: LoggedRequest[] = [];
  const knobs: IssuerKnobs = {
    endSession: 'returns',
    elsewhere: [],
    discoveryIssuer: null,
    discovery: 'ok',
    token: 'ok',
    authorizeError: null,
    tokenLifetime: 3600,
  };
  const clients: IssuerClient[] = [];
  const sessions = new Map<string, UserName>();
  const codes = new Map<string, { user: UserName; client: IssuerClient; challenge: string; scope: string }>();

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
    codes.set(code, { user, client, challenge: query.get('code_challenge')!, scope: query.get('scope')! });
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
      : query.get('audience') !== client.audience ? 'audience'
      : !client.scopes.every((s) => scopes.includes(s)) || scopes.includes('offline_access') ? 'scope'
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

    if (req.method === 'OPTIONS') {
      res.writeHead(204, { ...cors, 'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Allow-Headers': 'content-type' });
      res.end();
    } else if (url.pathname === '/.well-known/openid-configuration') {
      if (knobs.discovery === 'drop') return void res.socket?.destroy();
      if (knobs.discovery === 'html') return page(res, 200, 'not JSON');
      if (knobs.discovery === 'fail') return json(res, 500, { error: 'server_error' }, cors);
      const at = (endpoint: IssuerKnobs['elsewhere'][number], path: string) =>
        `${knobs.elsewhere.includes(endpoint) ? `http://localhost:${server.port}` : server.origin}${path}`;
      json(res, 200, {
        issuer: knobs.discoveryIssuer ?? `${server.origin}/`,
        authorization_endpoint: at('authorization', '/authorize'),
        token_endpoint: at('token', '/token'),
        ...(knobs.endSession === 'none' ? {} : { end_session_endpoint: at('endSession', '/logout') }),
        response_types_supported: ['code'],
        code_challenge_methods_supported: ['S256'],
      }, cors);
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
    } else if (url.pathname === '/token' && req.method === 'POST') {
      if (knobs.token === 'drop') return void res.socket?.destroy();
      if (knobs.token === 'html') {
        res.writeHead(502, { 'Content-Type': 'text/html', ...cors });
        return void res.end('<h1>Bad gateway</h1>');
      }
      const form = new URLSearchParams(logged.body);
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
      const access = await signer.sign(
        { iss: `${server.origin}/`, ...claimsFor(held.user, held.scope), aud: held.client.audience },
        knobs.tokenLifetime,
      );
      json(res, 200, { access_token: access, token_type: 'Bearer', expires_in: knobs.tokenLifetime }, cors);
    } else if (url.pathname === '/logout' && req.method === 'GET') {
      const back = url.searchParams.get('post_logout_redirect_uri');
      const client = clients.find((c) => c.clientId === url.searchParams.get('client_id') && c.redirectUri === back);
      if (!client) return page(res, 400, '<h1>Unknown client or return address</h1>');
      if (sid) sessions.delete(sid);
      if (knobs.endSession === 'stays') return page(res, 200, '<h1>You are signed out here</h1>');
      const state = url.searchParams.get('state');
      redirect(res, client.redirectUri, state === null ? {} : { state }, {
        'Set-Cookie': `${cookieName}=; Path=/; Max-Age=0`,
      });
    } else {
      page(res, 404, '<h1>Not found</h1>');
    }
  });

  return {
    issuer: `${server.origin}/`,
    origin: server.origin,
    requests,
    knobs,
    signer,
    register: (client) => void clients.push(client),
    forgetSessions: () => sessions.clear(),
    close: () => server.close(),
  };
}
