import type { Browser } from './browser.ts';
import { randomText } from './encoding.ts';
import { KEPT } from './kept.ts';

/** What every tab knows of the last sign-out, also after a restart. */
export interface SignOutMark {
  /** The last sign-out's ID, or `none`. */
  id(): string;
  /** Nobody has signed in since the last sign-out. */
  isSignedOut(): boolean;
  /** The issuer may still know them from before the last sign-out. */
  issuerMayKnowThem(): boolean;
  /**
   * Whether a sign-out could be written down here. Where it couldn't,
   * the page can't tell that nobody signed out.
   */
  canBeKept(): boolean;
  /** Removes all that goes with a sign-out. `kept`: tabs opened later know. */
  signOut(): { readonly id: string; readonly kept: boolean };
  /** Someone signed in, having asked after the sign-out `id`. */
  signedInAfter(id: string): void;
  /** The issuer ended or renewed its own sign-in after `id`. */
  issuerDoneAfter(id: string): void;
}

export function createSignOutMark(browser: Browser): SignOutMark {
  const store = browser.sharedStore;
  const id = (): string => store.get(KEPT.signOut) ?? 'none';
  const holdRoom = (): boolean => store.set(KEPT.room, '-'.repeat(256));
  const canBeKept = holdRoom();
  const isPast = (key: string): boolean => {
    const last = id();
    return last === 'none' || store.get(key) === last;
  };
  return {
    id,
    isSignedOut: () => !isPast(KEPT.signedInAfter),
    issuerMayKnowThem: () => !isPast(KEPT.issuerDoneAfter),
    canBeKept: () => canBeKept,
    signOut() {
      for (const key of store.keys()) {
        if (key.startsWith(KEPT.broughtBackPrefix)) store.remove(key);
      }
      store.remove(KEPT.listView);
      store.remove(KEPT.room);
      const next = randomText(browser);
      const kept = store.set(KEPT.signOut, next);
      holdRoom();
      return { id: next, kept };
    },
    signedInAfter: (last) => void store.set(KEPT.signedInAfter, last),
    issuerDoneAfter: (last) => void store.set(KEPT.issuerDoneAfter, last),
  };
}
