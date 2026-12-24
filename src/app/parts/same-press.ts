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
  /** The screen that the first of the presses going on was on. */
  readonly address: string;
}

// One for the page, as a double click can start on one screen and end on
// the next, on a button that has just come to be there.
let last: Press | null = null;
const goingOn = new WeakSet<Event>();

/**
 * Notes every click on the page, before the button it is on hears of it.
 * One that goes on with a press on another screen does nothing at all:
 * what they pressed is gone, and anything can be under it now.
 */
export function watchPresses(): () => void {
  const pressOf = ({ detail, clientX: x, clientY: y, timeStamp: at, target }: MouseEvent, isByKey: boolean): Press => ({
    at,
    x,
    y,
    button: isByKey && detail === 0 && target instanceof Element ? (target.closest('button') ?? target) : null,
    address: location.href,
  });
  const stop = (event: Event) => {
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  const click = (event: MouseEvent) => {
    const before = last;
    const now = pressOf(event, true);
    if (before === null || !isPartOf(before, now)) {
      last = now;
      return;
    }
    last = { ...now, address: before.address };
    goingOn.add(event);
    if (before.address !== now.address) stop(event);
  };
  // Some controls open before the click, as the button goes down.
  const down = (event: MouseEvent) => {
    const now = pressOf(event, false);
    if (last !== null && isPartOf(last, now) && last.address !== now.address) stop(event);
  };
  document.addEventListener('click', click, true);
  document.addEventListener('pointerdown', down, true);
  document.addEventListener('mousedown', down, true);
  return () => {
    document.removeEventListener('click', click, true);
    document.removeEventListener('pointerdown', down, true);
    document.removeEventListener('mousedown', down, true);
  };
}

function isPartOf(before: Press, now: Press): boolean {
  return (
    now.at - before.at < APART_MS &&
    before.button === now.button &&
    Math.abs(now.x - before.x) <= NEAR_PX &&
    Math.abs(now.y - before.y) <= NEAR_PX
  );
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
