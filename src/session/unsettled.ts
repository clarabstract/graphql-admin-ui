import type { Browser } from './browser.ts';
import { randomText } from './encoding.ts';

const LOCK_PREFIX = 'graphql-admin-ui:unsettled:';

/**
 * Submissions being sent or of unknown outcome, in every open tab. A
 * Web Lock each, because the browser lets go of it when a tab closes
 * or crashes.
 */
export interface UnsettledSubmissions {
  /** Returns a function that ends it, safe to call twice. */
  track(): () => void;
  anyHere(): boolean;
  /** Where locks can't be asked about, it says yes. */
  anyInOpenTabs(): Promise<boolean>;
}

export function createUnsettled(browser: Browser): UnsettledSubmissions {
  const here = new Set<string>();
  return {
    track() {
      const name = LOCK_PREFIX + randomText(browser);
      const { promise, resolve } = Promise.withResolvers<void>();
      here.add(name);
      browser.locks?.hold(name, promise);
      return () => {
        here.delete(name);
        resolve();
      };
    },
    anyHere: () => here.size > 0,
    async anyInOpenTabs() {
      if (here.size > 0) return true;
      if (!browser.locks) return false;
      try {
        const names = await browser.locks.names();
        return names.some((name) => name.startsWith(LOCK_PREFIX));
      } catch {
        return true;
      }
    },
  };
}
