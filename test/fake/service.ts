/**
 * A stand-in for a service with the admin UI on: admin-ui-surface's answers,
 * and `/graphql` for the documents its description holds, over an in-memory library.
 */
import { graphql } from 'graphql';
import { readFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AdminDescription } from '../../src/service/description.ts';
import { argumentsOf, describe, mayRun, operationOf } from './domain/describe.ts';
import { HANDLERS, OutdatedEdit, RefusedInput, runCounted } from './domain/handlers.ts';
import { changeModel, LIBRARY, type Model, type ModelChange, type OperationDef } from './domain/model.ts';
import { argumentsSchema, schemaProblems, wireFields, type Schema } from './domain/schema-check.ts';
import { schemaOf } from './domain/sdl.ts';
import { seed, type TenantData } from './domain/store.ts';
import { breakConnection, listen, type LoggedRequest } from './http.ts';
import type { FakeIssuer } from './issuer.ts';
import { createSigner } from './tokens.ts';
import { AUDIENCE, CLAIMS, CLIENT_ID, claimsFor, READ_SCOPE, SIGN_IN_SCOPES, TENANTS, USERS, WRITE_SCOPE, type FakeUser, type UserName } from './users.ts';

export type ErrorCode = 'BAD_USER_INPUT' | 'FORBIDDEN' | 'UNAUTHENTICATED' | 'CONFLICT' | 'INTERNAL_SERVER_ERROR';

/** `before`: instead of or ahead of running. `after`: it has run. */
export type When = 'before' | 'after';

/** What happens to one request. */
export type Behaviour =
  | { readonly kind: 'pass' }
  | { readonly kind: 'delay'; readonly ms: number; readonly when?: When; readonly then?: Behaviour }
  /** No answer until the handle's `release()`. */
  | { readonly kind: 'hold'; readonly when?: When; readonly then?: Behaviour }
  /** The connection breaks. */
  | { readonly kind: 'drop'; readonly when?: When }
  /**
   * The service's own error answer. For sign-in.json and description.json, its
   * HTTP status with an `AdminRefusal`: 401, 403, 400 or 500.
   */
  | { readonly kind: 'error'; readonly code: ErrorCode; readonly message?: string; readonly when?: When }
  /** An answer that isn't the service's: an HTML page, plain text, or other JSON. */
  | { readonly kind: 'answer'; readonly as: 'html' | 'text' | 'json'; readonly status?: number; readonly when?: When }
  /** An `AdminRefusal` as given, such as a 400 that lists tenants. */
  | { readonly kind: 'refusal'; readonly status: number; readonly message: string; readonly tenants?: readonly string[] };

export interface Scripted {
  /** Resolves when a request has taken this behaviour. */
  readonly reached: Promise<void>;
  /** Lets a held request go on. Harmless otherwise, and before it is reached. */
  release(): void;
}

export interface FakeServiceOptions {
  /** Default: any free one. */
  readonly port?: number;
  /** The origin browsers use when something forwards to the port. Default: the port's own. */
  readonly reachedAt?: string;
  /** The issuer to sign in with. Without one there is no sign-in app. */
  readonly issuer?: FakeIssuer;
  /** Whether a sign-in app is set. Default: true when `issuer` is given. */
  readonly app?: boolean;
  /** Development mode's box for pasting a token. Default: true only with no app. */
  readonly tokenByHand?: boolean;
  /** The built page. Default: the package's `dist/page`. */
  readonly pageDir?: string;
}

export interface FakeService {
  /** Such as `http://127.0.0.1:9410`. */
  readonly origin: string;
  /** Every request, in order of arrival. */
  readonly requests: LoggedRequest[];
  /** What `sign-in.json` says, and whether the CSP names the issuer. May be changed. */
  readonly signIn: { app: boolean; tokenByHand: boolean };
  /**
   * Queues a behaviour for the next request of an operation, or of `sign-in.json`
   * or `description.json`. One request takes one.
   */
  next(target: string, behaviour: Behaviour): Scripted;
  /** How often the operation's handler ran. Replays of an idempotency key don't count. */
  ranCount(operation: string): number;
  /** Changes the service from now on: both the description and `/graphql`. */
  change(change: ModelChange): void;
  /**
   * A token the service accepts. `claims` are added or replace, and an
   * `undefined` one is left out.
   */
  tokenFor(user: UserName, claims?: Record<string, unknown>): Promise<string>;
  /** What `description.json` would answer. Default tenant: the user's default, or `main`. */
  describe(user: UserName, tenantId?: string): AdminDescription;
  /** A tenant's records, live: change them to change them behind the page's back. */
  data(tenantId?: string): TenantData;
  close(): Promise<void>;
}

const DEFAULT_PAGE = fileURLToPath(new URL('../../dist/page', import.meta.url));
/** Stands for the issuer of pasted tokens when there is no fake issuer. */
const NO_ISSUER = 'http://127.0.0.1:9/';

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.map': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};
const FILE_PATH = /^([A-Za-z0-9_-][A-Za-z0-9._-]*\/)*(?=[^/]*\.)[A-Za-z0-9_-][A-Za-z0-9._-]*$/;
const ID = /^[0-7][0-9a-hjkmnp-tv-z]{25}$/i;

export function contentSecurityPolicy(issuerOrigin: string | null): string {
  return [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self'",
    "font-src 'self'",
    `connect-src 'self'${issuerOrigin ? ` ${issuerOrigin}` : ''}`,
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join('; ');
}

type TokenResult =
  | { ok: true; userId: string; tenantId: string; tenants: string[]; tenantNames?: Record<string, string>; roles: string[]; scopes: string[] }
  | { ok: false; outcome: 'unauthenticated' | 'notAllowed' | 'badInput'; message: string }
  | { ok: false; outcome: 'tenantNotNamed'; message: string; tenants: string[]; tenantNames?: Record<string, string> };

interface Plan {
  readonly waits: { when: When; wait: () => Promise<void> }[];
  end: Extract<Behaviour, { kind: 'drop' | 'error' | 'answer' | 'refusal' }> | null;
}

export async function startFakeService(options: FakeServiceOptions = {}): Promise<FakeService> {
  const { issuer } = options;
  const signer = issuer?.signer ?? (await createSigner());
  const issuerUrl = issuer?.issuer ?? NO_ISSUER;
  const app = options.app ?? issuer !== undefined;
  if (app && !issuer) throw new Error('A sign-in app needs an issuer.');
  const signIn = { app, tokenByHand: options.tokenByHand ?? !app };
  const pageDir = options.pageDir ?? DEFAULT_PAGE;

  let model: Model = LIBRARY;
  /** For renamed arguments: the handler's name by the new one, per operation. */
  const renamed = new Map<string, Map<string, string>>();
  const store = seed();
  const requests: LoggedRequest[] = [];
  const ran = new Map<string, number>();
  const keys = new Map<string, { same: string; result: unknown }>();
  const scripts = new Map<string, { behaviour: Behaviour; taken: () => void; held: Promise<void> }[]>();
  const releases: (() => void)[] = [];
  const timers = new Set<NodeJS.Timeout>();

  const headers = (extra: Record<string, string>): Record<string, string> => ({
    'Content-Security-Policy': contentSecurityPolicy(signIn.app ? new URL(issuerUrl).origin : null),
    'X-Frame-Options': 'DENY',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'Cache-Control': 'no-store',
    ...extra,
  });

  function send(res: ServerResponse, status: number, extra: Record<string, string>, body: string | Buffer = ''): void {
    if (res.destroyed) return;
    res.writeHead(status, { 'Content-Length': String(Buffer.byteLength(body)), ...extra });
    res.end(res.req.method === 'HEAD' ? undefined : body);
  }
  const sendJson = (res: ServerResponse, status: number, value: unknown, extra: Record<string, string> = {}) =>
    send(res, status, { 'Content-Type': 'application/json', ...extra }, JSON.stringify(value));

  function refuse(
    res: ServerResponse,
    status: number,
    message: string,
    tenants?: readonly string[],
    tenantNames?: Readonly<Record<string, string>>,
  ): void {
    const extra: Record<string, string> = { Connection: 'close' };
    if (status === 401) extra['WWW-Authenticate'] = 'Bearer';
    sendJson(res, status, { message, ...(tenants ? { tenants } : {}), ...(tenantNames ? { tenantNames } : {}) }, headers(extra));
  }

  async function authenticate(req: IncomingMessage): Promise<TokenResult> {
    const no = (outcome: 'unauthenticated' | 'notAllowed' | 'badInput', message: string): TokenResult => ({ ok: false, outcome, message });
    const bearer = /^bearer +([^ ]+)$/i.exec(req.headers.authorization ?? '')?.[1];
    const claims = bearer ? await signer.verify(bearer, issuerUrl, AUDIENCE) : null;
    const userId = claims?.[CLAIMS.userId];
    if (!claims || typeof userId !== 'string' || !ID.test(userId)) return no('unauthenticated', 'A valid bearer token is required.');
    const listed = (claims[CLAIMS.tenants] ?? {}) as Record<string, unknown>;
    const tenants = Object.keys(listed);
    if (tenants.length === 0 || !tenants.every((t) => ID.test(t))) return no('notAllowed', 'You belong to no tenant of this service.');
    const fallback = claims[CLAIMS.defaultTenant];
    if (fallback !== undefined && !tenants.includes(String(fallback))) return no('notAllowed', 'Your default tenant is not one of yours.');
    const names = claims[CLAIMS.tenantNames] as Record<string, string> | undefined;
    const tenantNames = names === undefined ? {} : { tenantNames: names };
    const named = req.headers['tenant-id'];
    if (named !== undefined && (typeof named !== 'string' || !ID.test(named))) return no('badInput', 'The tenant is not an ID.');
    const tenantId = named?.toLowerCase() ?? (fallback as string | undefined) ?? (tenants.length === 1 ? tenants[0] : undefined);
    if (tenantId === undefined) return { ok: false, outcome: 'tenantNotNamed', message: 'Name the tenant to use.', tenants, ...tenantNames };
    if (!tenants.includes(tenantId)) return no('notAllowed', 'You don’t belong to that tenant.');
    const roles = listed[tenantId];
    return {
      ok: true,
      userId,
      tenantId,
      tenants,
      ...tenantNames,
      roles: Array.isArray(roles) ? (roles as string[]) : [],
      scopes: typeof claims['scope'] === 'string' ? claims['scope'].split(' ') : [],
    };
  }

  /** The caller, or null once the refusal is sent. */
  async function callerFor(req: IncomingMessage, res: ServerResponse) {
    const result = await authenticate(req);
    if (result.ok) return result;
    const status = { unauthenticated: 401, notAllowed: 403, badInput: 400, tenantNotNamed: 400 }[result.outcome];
    if (result.outcome === 'tenantNotNamed') refuse(res, status, result.message, result.tenants, result.tenantNames);
    else refuse(res, status, result.message);
    return null;
  }

  function planFor(target: string): Plan {
    const plan: Plan = { waits: [], end: null };
    const scripted = scripts.get(target)?.shift();
    if (!scripted) return plan;
    scripted.taken();
    let behaviour: Behaviour | undefined = scripted.behaviour;
    while (behaviour) {
      if (behaviour.kind === 'delay') {
        const { ms, when = 'before' } = behaviour;
        plan.waits.push({
          when,
          wait: () =>
            new Promise((resolve) => {
              const timer = setTimeout(() => {
                timers.delete(timer);
                resolve();
              }, ms);
              timers.add(timer);
            }),
        });
        behaviour = behaviour.then;
      } else if (behaviour.kind === 'hold') {
        plan.waits.push({ when: behaviour.when ?? 'before', wait: () => scripted.held });
        behaviour = behaviour.then;
      } else {
        if (behaviour.kind !== 'pass') plan.end = behaviour;
        break;
      }
    }
    return plan;
  }

  async function wait(plan: Plan, when: When): Promise<void> {
    for (const w of plan.waits) if (w.when === when) await w.wait();
  }

  /** Carries out the plan's last step if it falls here, and says whether it did. */
  function ended(plan: Plan, when: When, res: ServerResponse, graphqlAnswer: boolean): boolean {
    const end = plan.end;
    if (!end) return false;
    if ((end.kind === 'refusal' ? 'before' : (end.when ?? 'before')) !== when) return false;
    if (end.kind === 'drop') breakConnection(res);
    else if (end.kind === 'refusal') refuse(res, end.status, end.message, end.tenants);
    else if (end.kind === 'answer') {
      const [type, body] = {
        html: ['text/html; charset=utf-8', '<!doctype html><title>Gateway</title><h1>Something went wrong</h1>'],
        text: ['text/plain', 'upstream timed out'],
        json: ['application/json', '{"status":"down"}'],
      }[end.as] as [string, string];
      send(res, end.status ?? (end.as === 'json' ? 200 : 502), { 'Content-Type': type }, body);
    } else {
      const message = end.message ?? (end.code === 'INTERNAL_SERVER_ERROR' ? 'Unexpected error.' : `Scripted ${end.code}.`);
      if (graphqlAnswer) {
        sendJson(res, end.code === 'UNAUTHENTICATED' ? 401 : 200, { errors: [{ message, extensions: { code: end.code } }] });
      } else {
        const status = { UNAUTHENTICATED: 401, FORBIDDEN: 403, BAD_USER_INPUT: 400, CONFLICT: 409, INTERNAL_SERVER_ERROR: 500 }[end.code];
        refuse(res, status, message);
      }
    }
    return true;
  }

  async function run(req: IncomingMessage, res: ServerResponse, body: string): Promise<void> {
    const fail = (status: number, code: ErrorCode, message: string) =>
      sendJson(res, status, { errors: [{ message, extensions: { code } }] }, status === 200 ? {} : { Connection: 'close' });
    if (req.method !== 'POST') return send(res, 405, { Allow: 'POST' });
    if (!/^application\/json\b/i.test(req.headers['content-type'] ?? '')) return fail(415, 'BAD_USER_INPUT', 'The body must be JSON.');

    let sent: { query?: unknown; variables?: Record<string, unknown> };
    try {
      sent = JSON.parse(body);
    } catch {
      return fail(400, 'BAD_USER_INPUT', 'The body is not JSON.');
    }
    if (Object.keys(sent ?? {}).sort().join() !== 'query,variables') return fail(400, 'BAD_USER_INPUT', 'Send a query and its variables, and nothing else.');
    // A removed operation can still be scripted.
    const plan = planFor(operationOf(sent.query));
    const operation: OperationDef | undefined = model.operations.find((o) => o.name === operationOf(sent.query));
    await wait(plan, 'before');
    if (ended(plan, 'before', res, true)) return;

    const caller = await authenticate(req);
    if (!caller.ok) {
      if (caller.outcome === 'unauthenticated') return fail(401, 'UNAUTHENTICATED', caller.message);
      if (caller.outcome === 'notAllowed') return fail(403, 'FORBIDDEN', caller.message);
      return fail(400, 'BAD_USER_INPUT', caller.message);
    }
    if (!operation) return fail(400, 'BAD_USER_INPUT', 'There is no such operation.');
    if (!mayRun(operation, caller.roles, caller.scopes)) return fail(200, 'FORBIDDEN', 'You may not run this operation.');

    // The schema is the whole service's, whoever calls.
    const whole = describe(model, {
      tenantId: caller.tenantId,
      tenants: caller.tenants,
      roles: ['LIBRARIAN', 'READER'],
      scopes: [READ_SCOPE, WRITE_SCOPE],
    });
    const root = (args: Record<string, unknown>): unknown => {
      const variables = sent.variables ?? {};
      // IDs and custom scalars are checked here: GraphQL takes any string.
      const schema = argumentsSchema(model, argumentsOf(operation)) as Schema;
      const declared = Object.fromEntries(Object.entries(variables).filter(([k]) => argumentsOf(operation).some((a) => a.name === k)));
      const problem = schemaProblems(schema, declared)[0];
      if (problem) throw new RefusedInput(`${problem}.`);
      // Plain objects: GraphQL's argument objects have no prototype.
      const sentForm = JSON.parse(JSON.stringify(args)) as Record<string, unknown>;
      const names = renamed.get(operation.name);
      const given = Object.entries(wireFields(model, argumentsOf(operation), sentForm)).map(([k, v]) => [names?.get(k) ?? k, v]);
      const { idempotencyKey, ...plain } = Object.fromEntries(given) as Record<string, unknown>;
      let key: string | null = null;
      const same = JSON.stringify([operation.name, plain]);
      if (typeof idempotencyKey === 'string') {
        if (idempotencyKey.length < 1 || idempotencyKey.length > 255) throw new RefusedInput('idempotencyKey must be 1 to 255 characters.');
        key = JSON.stringify([caller.tenantId, caller.userId, idempotencyKey]);
        const first = keys.get(key);
        if (first) {
          if (first.same !== same) throw new RefusedInput('That idempotency key was used for something else.');
          return structuredClone(first.result);
        }
      }
      const data = store.get(caller.tenantId) ?? { shelves: [], books: [], members: [] };
      store.set(caller.tenantId, data);
      const handler = HANDLERS[operation.name];
      if (!handler) throw new Error(`No handler for ${operation.name}`);
      const { expectedVersion, ...taken } = plain;
      const result = runCounted(operation, data, taken, expectedVersion, handler);
      ran.set(operation.name, (ran.get(operation.name) ?? 0) + 1);
      const errors = (result as { errors?: unknown[] } | null)?.errors;
      if (key && !errors?.length) keys.set(key, { same, result: structuredClone(result) });
      return result;
    };

    const answer = await graphql({
      schema: schemaOf(whole),
      source: String(sent.query),
      rootValue: { [operation.name]: root },
      variableValues: sent.variables ?? {},
    });
    await wait(plan, 'after');
    if (ended(plan, 'after', res, true)) return;
    const error = answer.errors?.[0];
    if (error) {
      const own = error.originalError;
      if (own instanceof OutdatedEdit) return fail(200, 'CONFLICT', own.message);
      if (own && !(own instanceof RefusedInput) && own.name !== 'GraphQLError') {
        console.error('fake service handler failed', own);
        return fail(200, 'INTERNAL_SERVER_ERROR', 'Unexpected error.');
      }
      return fail(200, 'BAD_USER_INPUT', error.message);
    }
    sendJson(res, 200, { data: answer.data });
  }

  async function pageFile(relative: string): Promise<Buffer | null> {
    if (!FILE_PATH.test(relative)) return null;
    try {
      return await readFile(path.join(pageDir, relative));
    } catch {
      return null;
    }
  }

  async function admin(req: IncomingMessage, res: ServerResponse, at: string): Promise<void> {
    const get = req.method === 'GET' || req.method === 'HEAD';
    if (get && (at === '/admin/sign-in.json' || at === '/admin/description.json')) {
      const target = at.slice('/admin/'.length);
      const plan = planFor(target);
      await wait(plan, 'before');
      if (ended(plan, 'before', res, false)) return;
      let value: unknown;
      if (target === 'sign-in.json') {
        value = {
          app: signIn.app
            ? { issuer: issuerUrl, clientId: CLIENT_ID, audience: AUDIENCE, scopes: SIGN_IN_SCOPES }
            : null,
          tokenByHand: signIn.tokenByHand,
        };
      } else {
        const caller = await callerFor(req, res);
        if (!caller) return;
        value = describe(model, caller);
      }
      await wait(plan, 'after');
      if (ended(plan, 'after', res, false)) return;
      return sendJson(res, 200, value, headers({}));
    }
    if (get) {
      const relative = at.startsWith('/admin/') ? at.slice('/admin/'.length) : '';
      let body = await pageFile(relative);
      let name = relative;
      const inside = at === '/admin' || (at.startsWith('/admin/') && !at.slice(at.lastIndexOf('/')).includes('.'));
      if (!body && inside) {
        name = 'index.html';
        body = await pageFile(name);
        if (!body) return send(res, 500, headers({ 'Content-Type': 'text/plain' }), `No ${name} in ${pageDir}: build the page.`);
      }
      if (body) {
        const type = CONTENT_TYPES[path.extname(name)] ?? 'application/octet-stream';
        return send(res, 200, headers({ 'Content-Type': type }), body);
      }
    }
    if (!(await callerFor(req, res))) return;
    send(res, get ? 404 : 405, headers(get ? {} : { Allow: 'GET, HEAD' }));
  }

  const server = await listen(options.port ?? 0, requests, async (req, res, logged) => {
    const at = logged.path.split('?')[0] ?? '';
    if (at === '/graphql') return run(req, res, logged.body);
    if (at === '/admin' || at.startsWith('/admin/')) {
      // A request with a body is answered without it, and its connection closed.
      if (logged.body !== '') res.setHeader('Connection', 'close');
      return admin(req, res, at);
    }
    send(res, 404, {});
  }, options.reachedAt);
  issuer?.register({
    clientId: CLIENT_ID,
    redirectUri: `${server.origin}/admin/`,
    audience: AUDIENCE,
    scopes: SIGN_IN_SCOPES,
  });

  return {
    origin: server.origin,
    requests,
    signIn,
    next(target, behaviour) {
      const known = ['sign-in.json', 'description.json', ...model.operations.map((o) => o.name)];
      if (!known.includes(target)) throw new Error(`Nothing is called ${target}`);
      let taken!: () => void;
      let release!: () => void;
      const reached = new Promise<void>((resolve) => (taken = resolve));
      const held = new Promise<void>((resolve) => (release = resolve));
      releases.push(release);
      const queue = scripts.get(target) ?? [];
      queue.push({ behaviour, taken, held });
      scripts.set(target, queue);
      return { reached, release };
    },
    ranCount: (operation) => ran.get(operation) ?? 0,
    change(change) {
      model = changeModel(model, change);
      if ('renameArgument' in change) {
        const names = renamed.get(change.operation) ?? new Map<string, string>();
        const { from, to } = change.renameArgument;
        names.set(to, names.get(from) ?? from);
        renamed.set(change.operation, names);
      }
    },
    tokenFor: (user, claims = {}) => signer.sign({ iss: issuerUrl, ...claimsFor(user), ...claims }),
    describe(user, tenantId) {
      const u: FakeUser = USERS[user];
      const tenant = tenantId ?? u.defaultTenant ?? TENANTS.main;
      return describe(model, {
        tenantId: tenant,
        tenants: Object.keys(u.tenants),
        ...(u.tenantNames ? { tenantNames: u.tenantNames } : {}),
        roles: u.tenants[tenant] ?? [],
        scopes: [READ_SCOPE, WRITE_SCOPE],
      });
    },
    data(tenantId = TENANTS.main) {
      const data = store.get(tenantId);
      if (!data) throw new Error(`No tenant ${tenantId}`);
      return data;
    },
    async close() {
      for (const timer of timers) clearTimeout(timer);
      // Held requests are left unanswered: their connections are cut.
      await server.close();
      for (const release of releases) release();
    },
  };
}
