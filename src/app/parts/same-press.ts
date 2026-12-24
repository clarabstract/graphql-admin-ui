import type { KeyboardEvent } from 'react';

/** Longer than Windows takes two clicks for a double click, 500 ms unless changed. */
const APART_MS = 700;
/** How far apart the clicks of a double click, or a finger's two taps, can be. */
const NEAR_PX = 30;

interface Press {
  readonly at: number;
  readonly x: number;
  readonly y: number;
  /** For a press by keyboard, which has no place on the screen. */
  readonly button: Element | null;
}

// One for the page, as a double click can start on one screen and end on
// the next, on a button that has just come to be there.
let last: Press | null = null;
const goingOn = new WeakSet<Event>();

/** Notes every click on the page, before the button it is on hears of it. */
export function watchPresses(): () => void {
  const note = (event: MouseEvent) => {
    const { detail, clientX: x, clientY: y, timeStamp: at, target } = event;
    const button = detail === 0 && target instanceof Element ? (target.closest('button') ?? target) : null;
    const before = last;
    last = { at, x, y, button };
    const isPartOfIt =
      before !== null &&
      at - before.at < APART_MS &&
      before.button === button &&
      Math.abs(x - before.x) <= NEAR_PX &&
      Math.abs(y - before.y) <= NEAR_PX;
    if (isPartOfIt) goingOn.add(event);
  };
  document.addEventListener('click', note, true);
  return () => document.removeEventListener('click', note, true);
}

/**
 * Whether a click goes on with the press before it: a double or triple
 * click, or a key pressed again and again. What is under it may have
 * changed in between, so it isn't what they mean. Each one counts from
 * the one before it, so to press again they have to stop for a moment or
 * change something.
 */
export function goesOnWithLastPress(event: { readonly nativeEvent: Event }): boolean {
  return goingOn.has(event.nativeEvent);
}

/** To call when they change a value: a press after that is a new one. */
export function endLastPress(): void {
  last = null;
}

/** Stops the presses that a held Enter key makes, but not its new lines. */
export function stopHeldEnter(event: KeyboardEvent): void {
  if (event.repeat && event.key === 'Enter' && !(event.target instanceof HTMLTextAreaElement)) event.preventDefault();
}
