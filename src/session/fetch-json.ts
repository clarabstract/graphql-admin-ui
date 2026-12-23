import type { Browser } from './browser.ts';

const TIMEOUT_MS = 30_000;

export interface JsonAnswer {
  readonly status: number;
  /** Undefined when it isn't JSON. */
  readonly body: unknown;
}

/**
 * Rejects when there is no answer in 30 seconds, body included, and
 * when `signal` fires. Follows no redirect, so nothing sent can end up
 * at another address.
 */
export async function fetchJson(
  browser: Browser,
  url: string,
  init: RequestInit,
  signal: AbortSignal,
): Promise<JsonAnswer> {
  signal.throwIfAborted();
  const ender = new AbortController();
  const end = (): void => ender.abort();
  signal.addEventListener('abort', end, { once: true });
  const cancelTimeout = browser.clock.after(TIMEOUT_MS, end);
  try {
    const response = await browser.fetch(url, {
      ...init,
      cache: 'no-store',
      credentials: 'omit',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      signal: ender.signal,
    });
    const text = await response.text();
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      body = undefined;
    }
    return { status: response.status, body };
  } finally {
    cancelTimeout();
    signal.removeEventListener('abort', end);
  }
}
