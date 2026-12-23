import { startTransition, useActionState } from 'react';

/**
 * A press that counts once for each `turn`, also when it comes twice before
 * anything is drawn again: React runs the presses one after the other, each
 * knowing what the one before it did. `act` says whether it used the turn.
 */
export function usePressOnce<What = void>(turn: string | number, act: (what: What) => boolean): (what: What) => void {
  const [, press] = useActionState<string | number | null, What>(
    (used, what) => (used !== turn && act(what) ? turn : used),
    null,
  );
  return (what) => startTransition(() => press(what));
}
