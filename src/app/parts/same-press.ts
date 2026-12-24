import type { KeyboardEvent, MouseEvent } from 'react';

/** Longer than Windows takes two clicks for a double click, 500 ms unless changed. */
const APART_MS = 700;
/** How far a hand moves the pointer between the clicks of a double click. */
const NEAR_PX = 10;

interface Press {
  readonly at: number;
  readonly x: number;
  readonly y: number;
  /** For a press by keyboard, which has no place on the screen. */
  readonly button: EventTarget | null;
}

// One for the page, as a double click can start on one screen and end on
// the next, on a button that has just come to be there.
let last: Press | null = null;

/**
 * Whether a click goes on with the press before it: a double or triple
 * click, or a key pressed again and again. What the button does may have
 * changed in between, so it isn't what they mean. Each one counts from
 * the one before it, so to press again they have to stop for a moment or change something.
 */
export function goesOnWithLastPress(event: MouseEvent): boolean {
  const { detail, clientX: x, clientY: y, timeStamp: at } = event;
  const press = { at, x, y, button: detail === 0 ? event.currentTarget : null };
  const before = last;
  last = press;
  return (
    before !== null &&
    at - before.at < APART_MS &&
    before.button === press.button &&
    Math.abs(x - before.x) <= NEAR_PX &&
    Math.abs(y - before.y) <= NEAR_PX
  );
}

/** To call when they change a value: a press after that is a new one. */
export function endLastPress(): void {
  last = null;
}

/** Stops the presses that a held Enter key makes, but not its new lines. */
export function stopHeldEnter(event: KeyboardEvent): void {
  if (event.repeat && event.key === 'Enter' && !(event.target instanceof HTMLTextAreaElement)) event.preventDefault();
}
