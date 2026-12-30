import { createHash, randomBytes, webcrypto } from 'node:crypto';
import type { Browser, KeyStore } from '../../../src/session/browser.ts';
import type { ConnectIssuer } from '../../../src/session/issuer.ts';
import type { Tokens } from '../../../src/session/refresh-token.ts';
import { originToSignInAt } from '../../../src/session/sign-in-details.ts';
import { createSession, type Session } from '../../../src/session/session.ts';

export const ORIGIN = 'https://service.example';
export const ISSUER = 'https://issuer.example/';
export const TENANT = '01h455vb4pex5vsknk084sn02q';
export const OTHER_TENANT = '01h455vb4pex5vsknk084sn02r';

export function jwt(claims: object): string {
  const part = (value: object): string =>
    Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${part({ alg: 'RS256' })}.${part(claims)}.c2ln`;
}

type Answer = (init: RequestInit, url: URL) => Response | Promise<Response>;

export const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status });

/** One browser with its shared storage, one service and one issuer. */
export class World {
  readonly shared = new Map<string, string>();
  readonly tabs = new Set<Tab>();
  readonly locks = new Map<string, Tab>();
  readonly requests: { url: string; init: RequestInit }[] = [];
  readonly routes = new Map<string, Answer>();
  now = Date.UTC(2026, 11, 23);
  ticks = 0;
  timers: { at: number; run: () => void; tab: Tab }[] = [];
  /** How many characters fit in the shared storage, keys included. */
  quota = Infinity;
  /** Holds storage events and channel messages back until `deliver`. */
  isSlow = false;
  waiting: (() => void)[] = [];
  /** Whom the issuer signs in. */
  subject = 'clara';
  details: unknown = {
    app: {
      issuer: ISSUER,
      clientId: 'admin-page',
      audience: 'https://api.example',
      scopes: ['svc:read', 'svc:write', 'svc:admin', 'offline_access'],
    },
    tokenByHand: false,
  };
  /** The issuer's library waits for this before the tab leaves. */
  leaving: Promise<void> = Promise.resolve();
  readonly challenges = new Map<string, string>();
  /** False: the issuer gives no refresh tokens. */
  givesRefreshToken = true;
  tokenLifetime = 3600;
  /** The refresh tokens that work. */
  readonly live = new Set<string>();
  /** Those the page asked to end, in order. */
  readonly ended: string[] = [];
  /** Answers a renewal in place of the issuer when set. */
  onRenewal: Answer | null = null;
  #given = 0;

  constructor() {
    this.routes.set(`${ORIGIN}/admin/sign-in.json`, () => json(this.details));
    this.routes.set(`${ISSUER}oauth/revoke`, (init) => {
      const token = new URLSearchParams(String(init.body)).get('token') ?? '';
      this.ended.push(token);
      this.live.delete(token);
      return new Response();
    });
    this.routes.set(`${ISSUER}oauth/token`, (init, url) => {
      const form = new URLSearchParams(String(init.body));
      if (form.get('grant_type') === 'refresh_token') {
        if (this.onRenewal) return this.onRenewal(init, url);
        return this.live.delete(form.get('refresh_token') ?? '')
          ? json(this.tokens())
          : json({ error: 'invalid_grant' }, 403);
      }
      const code = form.get('code') ?? '';
      const challenge = createHash('sha256')
        .update(form.get('code_verifier') ?? '')
        .digest('base64url');
      if (this.challenges.get(code) !== challenge) return json({}, 400);
      this.challenges.delete(code);
      return json(this.tokens());
    });
  }

  token(): string {
    return jwt({ iss: ISSUER, sub: this.subject });
  }

  /** What the issuer answers with. Each access token is another one. */
  tokens(claims: object = {}): Record<string, unknown> {
    this.#given += 1;
    const refreshToken = `refresh-${this.#given}`;
    if (this.givesRefreshToken) this.live.add(refreshToken);
    return {
      access_token: jwt({
        iss: ISSUER,
        sub: this.subject,
        jti: this.#given,
        ...claims,
      }),
      token_type: 'Bearer',
      expires_in: this.tokenLifetime,
      ...(this.givesRefreshToken ? { refresh_token: refreshToken } : {}),
    };
  }

  renewals(): number {
    return this.requests.filter(({ init }) =>
      String(init.body).includes('grant_type=refresh_token'),
    ).length;
  }

  /** What the issuer does with a person it knows. Gives the way back. */
  authorize(url: string): string {
    const query = new URL(url).searchParams;
    const code = `code-${this.challenges.size}-${Math.random()}`;
    this.challenges.set(code, query.get('code_challenge') ?? '');
    const back = new URL(query.get('redirect_uri') ?? '');
    back.searchParams.set('code', code);
    back.searchParams.set('state', query.get('state') ?? '');
    return back.pathname + back.search;
  }

  signOutAtIssuer(url: string): string {
    const back = new URL(new URL(url).searchParams.get('returnTo') ?? '');
    return back.pathname + back.search;
  }

  /** All that is in the browser's storage, as one text. */
  stored(): string {
    return JSON.stringify([
      [...this.shared],
      ...[...this.tabs].map((tab) => [...tab.own]),
    ]);
  }

  fill(): void {
    this.quota = sizeOf(this.shared);
  }

  tell(run: () => void): void {
    if (this.isSlow) this.waiting.push(run);
    else run();
  }

  deliver(): void {
    this.isSlow = false;
    for (const run of this.waiting.splice(0)) run();
  }

  async pass(ms: number, wallMs = ms): Promise<void> {
    this.ticks += ms;
    this.now += wallMs;
    const due = this.timers.filter(({ at }) => at <= this.ticks);
    this.timers = this.timers.filter(({ at }) => at > this.ticks);
    for (const { run, tab } of due) if (tab.isOpen) run();
    await settle();
  }
}

/** One tab. Loading a page in it starts a new session. */
export class Tab {
  readonly own: Map<string, string>;
  readonly world: World;
  address = '/admin/';
  /** Every address this tab's current page has had. */
  addresses: string[] = [];
  /** Where `location.replace` last went. */
  wentTo: string | null = null;
  isOpen = false;
  views: string[] = [];
  #session: Session | null = null;
  /** Counts page loads, so that an old page's events are ignored. */
  #load = 0;
  #hear: {
    shared: ((key: string | null) => void)[];
    channel: ((message: unknown) => void)[];
    shown: (() => void)[];
  } = { shared: [], channel: [], shown: [] };

  constructor(world: World, copied?: Tab) {
    this.world = world;
    this.own = new Map(copied?.own);
    world.tabs.add(this);
  }

  get session(): Session {
    if (!this.#session) throw new Error('No page is open in this tab.');
    return this.#session;
  }

  get view() {
    return this.session.getView();
  }

  get sessionId(): string {
    const { view } = this;
    if (view.is !== 'signed-in') throw new Error(`Not signed in: ${view.is}`);
    return view.sessionId;
  }

  async open(address: string): Promise<this> {
    this.leave();
    this.address = address;
    this.addresses = [address];
    this.wentTo = null;
    this.isOpen = true;
    this.views = [];
    this.#session = createSession(this.#browser(), this.#connect());
    this.views.push(this.view.is);
    this.#session.subscribe(() => this.views.push(this.view.is));
    await settle();
    return this;
  }

  /** The page is gone: the tab is at another site, or closed. */
  leave(): void {
    this.isOpen = false;
    this.#load += 1;
    this.#hear = { shared: [], channel: [], shown: [] };
    for (const [name, tab] of this.world.locks) {
      if (tab === this) this.world.locks.delete(name);
    }
  }

  /** At the issuer, which knows the person, and back. */
  async throughIssuer(): Promise<this> {
    if (!this.wentTo) throw new Error('The tab did not go to the issuer.');
    const url = this.wentTo;
    this.leave();
    return this.open(this.world.authorize(url));
  }

  hearShared(key: string | null): void {
    for (const hear of this.#hear.shared) hear(key);
  }

  hearChannel(message: unknown): void {
    for (const hear of this.#hear.channel) hear(message);
  }

  showAgain(): void {
    for (const hear of this.#hear.shown) hear();
  }

  /** Stands in for Auth0's library, down to where it keeps its trip. */
  #connect(): ConnectIssuer {
    const { world, own } = this;
    const { fetch, location } = this.#browser();
    const random = (): string => randomBytes(32).toString('base64url');
    return ({ issuer, clientId }) => {
      if (originToSignInAt(issuer) === null) throw new Error('Not there.');
      const key = `a0.spajs.txs.${clientId}`;
      return {
        async startSignIn({ afresh }, leave) {
          await world.leaving;
          const [state, verifier] = [random(), random()];
          own.set(key, JSON.stringify({ state, verifier }));
          const query = new URLSearchParams({
            redirect_uri: `${ORIGIN}/admin/`,
            state,
            code_challenge: createHash('sha256')
              .update(verifier)
              .digest('base64url'),
            ...(afresh ? { prompt: 'login' } : {}),
          });
          leave(`${issuer}authorize?${query}`, state);
        },
        async finishSignIn({ code, state }) {
          const trip = JSON.parse(own.get(key) ?? '{}') as Record<string, string>;
          own.delete(key);
          if (trip['state'] !== state) throw new Error('Invalid state');
          const { signal } = new AbortController();
          const response = await fetch(`${issuer}oauth/token`, {
            signal,
            body: new URLSearchParams({
              code,
              code_verifier: trip['verifier'] ?? '',
            }).toString(),
          });
          if (!response.ok) throw new Error('No token.');
          const answer = (await response.json()) as {
            access_token: string;
            refresh_token?: string;
            expires_in?: number;
          };
          return {
            accessToken: answer.access_token,
            refreshToken: answer.refresh_token ?? null,
            expiresIn: answer.expires_in ?? null,
          } satisfies Tokens;
        },
        async leaveToSignOut(state) {
          await world.leaving;
          const returnTo = `${ORIGIN}/admin/?state=${state}`;
          const query = new URLSearchParams({ returnTo });
          location.replace(`${issuer}v2/logout?${query}`);
        },
      };
    };
  }

  #browser(): Browser {
    const { world } = this;
    const load = this.#load;
    const isCurrent = (): boolean => this.isOpen && this.#load === load;
    const others = (tell: (tab: Tab) => void): void => {
      for (const tab of world.tabs) {
        if (tab !== this) world.tell(() => tell(tab));
      }
    };
    const store = (map: Map<string, string>, isShared: boolean): KeyStore => {
      const changed = (key: string): void => {
        if (isShared) others((tab) => tab.hearShared(key));
      };
      return {
        get: (key) => map.get(key) ?? null,
        set(key, value) {
          const others = sizeOf(map) - (map.has(key) ? sizeOf([[key, map.get(key) ?? '']]) : 0);
          if (isShared && others + key.length + value.length > world.quota) {
            return false;
          }
          if (map.get(key) === value) return true;
          map.set(key, value);
          changed(key);
          return true;
        },
        remove(key) {
          if (map.delete(key)) changed(key);
        },
        keys: () => [...map.keys()],
      };
    };
    const url = (): URL => new URL(this.address, ORIGIN);
    return {
      location: {
        origin: ORIGIN,
        get pathname() {
          return url().pathname;
        },
        get search() {
          return url().search;
        },
        replace: (to) => {
          if (isCurrent()) this.wentTo = to;
        },
      },
      replaceAddress: (path) => {
        this.address = path;
        this.addresses.push(path);
      },
      tabStore: store(this.own, false),
      sharedStore: store(world.shared, true),
      async fetch(to, init) {
        world.requests.push({ url: to, init });
        const answer = world.routes.get(to);
        if (!answer) throw new TypeError('Failed to fetch');
        const aborted = new Promise<never>((_, reject) => {
          init.signal?.addEventListener('abort', () =>
            reject(new DOMException('Aborted', 'AbortError')),
          );
        });
        return Promise.race([answer(init, new URL(to)), aborted]);
      },
      clock: {
        now: () => world.now,
        ticks: () => world.ticks,
        after: (ms, run) => {
          const timer = { at: world.ticks + ms, run, tab: this };
          world.timers.push(timer);
          return () => {
            world.timers = world.timers.filter((other) => other !== timer);
          };
        },
      },
      crypto: {
        getRandomValues: (array) => webcrypto.getRandomValues(array),
        subtle: webcrypto.subtle as SubtleCrypto,
      },
      locks: {
        hold: (name, until) => {
          world.locks.set(name, this);
          void until.then(() => world.locks.delete(name));
        },
        names: async () => [...world.locks.keys()],
      },
      channel: {
        post: (message) => others((tab) => tab.hearChannel(message)),
        listen: (hear) => this.#hear.channel.push(hear),
      },
      onSharedChange: (hear) => this.#hear.shared.push(hear),
      onShownAgain: (hear) => this.#hear.shown.push(hear),
    };
  }
}

function sizeOf(entries: Iterable<readonly [string, string]>): number {
  let size = 0;
  for (const [key, value] of entries) size += key.length + value.length;
  return size;
}

/** Lets fetches and WebCrypto, which runs on other threads, finish. */
export async function settle(): Promise<void> {
  for (let turn = 0; turn < 12; turn += 1) {
    await new Promise((resolve) => setTimeout(resolve, 1));
  }
}

/** A promise a test settles when it wants the answer to arrive. */
export function later<T>(): PromiseWithResolvers<T> {
  return Promise.withResolvers<T>();
}

export async function signedInTab(
  world: World,
  address = `/admin/?tenant=${TENANT}`,
): Promise<Tab> {
  const tab = await new Tab(world).open(address);
  await tab.throughIssuer();
  tab.session.serviceAccepted({
    sessionId: tab.sessionId,
    tenantId: TENANT,
  });
  return tab;
}

/** What a call would be sent with now, or why it wouldn't be. */
export async function headerIn({ session, sessionId }: Tab): Promise<string> {
  const given = await session.authorizationFor(sessionId, '/graphql');
  return given.is === 'given' ? given.header : given.is;
}

/** The service refuses the token the tab has now. */
export async function refuseToken(
  tab: Tab,
  message: string | null = null,
  isLast = false,
): Promise<string> {
  const { session, sessionId } = tab;
  const header = await headerIn(tab);
  const refusal = { sessionId, header, message, isLast };
  const next = await session.serviceRefusedToken(refusal);
  return next.is === 'given' ? next.header : next.is;
}
