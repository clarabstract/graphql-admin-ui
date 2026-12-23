/**
 * Everything of the browser the session touches, so that tests can run
 * several tabs over one shared storage.
 */
export interface Browser {
  readonly location: {
    readonly origin: string;
    readonly pathname: string;
    readonly search: string;
    /** Leaves for another page, in place of this history entry. */
    replace(url: string): void;
  };
  /** Changes the address of this history entry without loading it. */
  replaceAddress(path: string): void;
  /** sessionStorage. The browser copies it into a duplicated tab. */
  readonly tabStore: KeyStore;
  /** localStorage. */
  readonly sharedStore: KeyStore;
  readonly fetch: (url: string, init: RequestInit) => Promise<Response>;
  readonly clock: Clock;
  /** `subtle` is missing on an insecure origin other than localhost. */
  readonly crypto: {
    getRandomValues(array: Uint8Array<ArrayBuffer>): Uint8Array<ArrayBuffer>;
    readonly subtle?: SubtleCrypto;
  };
  /** Null where the browser has no Web Locks. */
  readonly locks: TabLocks | null;
  /** Messages between the open tabs of this origin, never to itself. */
  readonly channel: {
    post(message: unknown): void;
    listen(hear: (message: unknown) => void): void;
  };
  /** Another tab changed `sharedStore`. A null key means all of it. */
  onSharedChange(hear: (key: string | null) => void): void;
  /** The page is shown again from the back/forward cache. */
  onShownAgain(hear: () => void): void;
}

/** A storage that never throws: full or blocked, it just doesn't keep. */
export interface KeyStore {
  get(key: string): string | null;
  /** Whether it was kept. */
  set(key: string, value: string): boolean;
  remove(key: string): void;
  keys(): readonly string[];
}

export interface Clock {
  /** Wall clock, in milliseconds. It can be set back or forward. */
  now(): number;
  /** Milliseconds that only go up, comparable within one page load. */
  ticks(): number;
  /** Runs once after `ms`. Returns a function that cancels it. */
  after(ms: number, run: () => void): () => void;
}

export interface TabLocks {
  /** Holds the lock until `until` settles or the tab is gone. */
  hold(name: string, until: Promise<void>): void;
  /** Names held or asked for in any tab. */
  names(): Promise<readonly string[]>;
}

/** `storage` is a function because reading `localStorage` can throw. */
export function keyStore(storage: () => Storage): KeyStore {
  const attempt = <T>(run: (from: Storage) => T, otherwise: T): T => {
    try {
      return run(storage());
    } catch {
      return otherwise;
    }
  };
  return {
    get: (key) => attempt((from) => from.getItem(key), null),
    set: (key, value) =>
      attempt((from) => {
        from.setItem(key, value);
        return true;
      }, false),
    remove: (key) => attempt((from) => from.removeItem(key), undefined),
    keys: () =>
      attempt((from) => {
        const keys: string[] = [];
        for (let index = 0; index < from.length; index += 1) {
          const key = from.key(index);
          if (key !== null) keys.push(key);
        }
        return keys;
      }, []),
  };
}

export function realBrowser(): Browser {
  const channel =
    typeof BroadcastChannel === 'undefined'
      ? null
      : new BroadcastChannel('graphql-admin-ui');
  // Missing on an insecure origin, whatever the DOM types say.
  const locks = (navigator as { locks?: LockManager }).locks;
  return {
    location: {
      get origin() {
        return window.location.origin;
      },
      get pathname() {
        return window.location.pathname;
      },
      get search() {
        return window.location.search;
      },
      replace: (url) => window.location.replace(url),
    },
    replaceAddress: (path) => window.history.replaceState(null, '', path),
    tabStore: keyStore(() => window.sessionStorage),
    sharedStore: keyStore(() => window.localStorage),
    fetch: (url, init) => window.fetch(url, init),
    clock: {
      now: () => Date.now(),
      ticks: () => performance.now(),
      after(ms, run) {
        const timer = window.setTimeout(run, ms);
        return () => window.clearTimeout(timer);
      },
    },
    crypto: window.crypto,
    locks: locks
      ? {
          hold(name, until) {
            locks.request(name, () => until).catch(() => {});
          },
          async names() {
            const { held = [], pending = [] } = await locks.query();
            return [...held, ...pending].flatMap(({ name }) => name ?? []);
          },
        }
      : null,
    channel: {
      post: (message) => channel?.postMessage(message),
      listen: (hear) =>
        channel?.addEventListener('message', (event) => hear(event.data)),
    },
    onSharedChange: (hear) =>
      window.addEventListener('storage', (event) => {
        if (event.key === null || event.key.startsWith('graphql-admin-ui:')) {
          hear(event.key);
        }
      }),
    onShownAgain: (hear) =>
      window.addEventListener('pageshow', (event) => {
        if (event.persisted) hear();
      }),
  };
}
