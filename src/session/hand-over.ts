import type { JsonValue } from '../service/description.ts';
import type { Browser } from './browser.ts';
import {
  fromBase64Url,
  randomText,
  readObject,
  subtleOf,
  toBase64Url,
} from './encoding.ts';
import { BROUGHT_BACK_FOR_MS, KEPT } from './kept.ts';
import type { Person } from './token.ts';

/** What the app wants back once the same person has signed in again. */
export interface HandOver {
  /** Opaque here. Only what the person entered or changed. */
  readonly value: JsonValue;
  readonly tenantId: string;
  /** An earlier try's outcome wasn't known. */
  readonly outcomeUnknown: boolean;
}

export type HandOverFor = HandOver & { readonly person: Person };

/** One entry in localStorage. Any page can sweep it, none can read it. */
interface KeptEntry {
  readonly expires: number;
  /** The last sign-out when it was written. */
  readonly signOutId: string;
  readonly unsettled: boolean;
  readonly sealed: Sealed | null;
}

interface Sealed {
  readonly iv: string;
  readonly data: string;
}

/** A sealed hand-over, and the key that belongs in this tab only. */
export interface SealedHandOver {
  readonly id: string;
  readonly key: string;
  readonly sealed: Sealed;
}

/** The small steps back a computer makes when it corrects its clock. */
const CLOCK_CORRECTION_MS = 1000;

/** The clock set back must not make an entry last longer. */
export function isExpired(expires: number, now: number): boolean {
  const left = expires - now;
  return !(left > 0 && left <= BROUGHT_BACK_FOR_MS + CLOCK_CORRECTION_MS);
}

export async function sealHandOver(
  browser: Browser,
  id: string,
  handOver: HandOverFor,
): Promise<SealedHandOver> {
  const subtle = subtleOf(browser);
  const rawKey = browser.crypto.getRandomValues(new Uint8Array(32));
  const iv = browser.crypto.getRandomValues(new Uint8Array(12));
  const key = await subtle.importKey('raw', rawKey, 'AES-GCM', false, [
    'encrypt',
  ]);
  const data = await subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(id) },
    key,
    new TextEncoder().encode(JSON.stringify(handOver)),
  );
  return {
    id,
    key: toBase64Url(rawKey),
    sealed: { iv: toBase64Url(iv), data: toBase64Url(new Uint8Array(data)) },
  };
}

/** Null when it isn't what `sealHandOver` made with this key and ID. */
export async function openHandOver(
  browser: Browser,
  { id, key: rawKey, sealed }: SealedHandOver,
): Promise<HandOverFor | null> {
  try {
    const subtle = subtleOf(browser);
    const key = await subtle.importKey(
      'raw',
      fromBase64Url(rawKey),
      'AES-GCM',
      false,
      ['decrypt'],
    );
    const text = await subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: fromBase64Url(sealed.iv),
        additionalData: new TextEncoder().encode(id),
      },
      key,
      fromBase64Url(sealed.data),
    );
    // Authenticated, so it has the shape `sealHandOver` was given.
    return JSON.parse(new TextDecoder().decode(text)) as HandOverFor;
  } catch {
    return null;
  }
}

export interface HandOverStore {
  newId(): string;
  keep(id: string, entry: KeptEntry): boolean;
  /** Reads it and removes it. */
  take(id: string): KeptEntry | null;
  /** Removes what is too old or from before the last sign-out. */
  sweep(): void;
  /** A tab at the issuer has a submission of unknown outcome. */
  anyUnsettled(): boolean;
}

export function createHandOverStore(
  browser: Browser,
  lastSignOut: () => string,
): HandOverStore {
  const store = browser.sharedStore;
  let cancelNextSweep = (): void => {};

  function entries(): [string, KeptEntry | null][] {
    return store
      .keys()
      .filter((key) => key.startsWith(KEPT.broughtBackPrefix))
      .map((key) => [key, readEntry(store.get(key))]);
  }

  function sweep(): void {
    cancelNextSweep();
    cancelNextSweep = () => {};
    const now = browser.clock.now();
    const signOutId = lastSignOut();
    let next = Infinity;
    for (const [key, entry] of entries()) {
      if (
        !entry ||
        isExpired(entry.expires, now) ||
        entry.signOutId !== signOutId
      ) {
        store.remove(key);
      } else {
        next = Math.min(next, entry.expires - now);
      }
    }
    if (next !== Infinity) cancelNextSweep = browser.clock.after(next, sweep);
  }

  return {
    newId: () => randomText(browser),
    keep: (id, entry) =>
      store.set(KEPT.broughtBackPrefix + id, JSON.stringify(entry)),
    take(id) {
      const key = KEPT.broughtBackPrefix + id;
      const entry = readEntry(store.get(key));
      store.remove(key);
      return entry;
    },
    sweep,
    anyUnsettled() {
      sweep();
      return entries().some(([, entry]) => entry?.unsettled);
    },
  };
}

function readEntry(text: string | null): KeptEntry | null {
  const entry = readObject(text);
  if (
    typeof entry?.['expires'] !== 'number' ||
    typeof entry['signOutId'] !== 'string' ||
    typeof entry['unsettled'] !== 'boolean'
  ) {
    return null;
  }
  return entry as unknown as KeptEntry;
}
