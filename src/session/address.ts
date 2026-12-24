import { SIGN_IN_RETURN_PATH } from '../service/addresses.ts';
import type { Browser } from './browser.ts';

/** What was in the address. Nobody has checked that it was asked for. */
export interface IssuerAnswer {
  /** Null when missing or given more than once. */
  readonly state: string | null;
  readonly code: string | null;
  /** The `iss` of RFC 9207, when the issuer sends it. */
  readonly issuer: string | null;
  /** The issuer's own words aren't kept. */
  readonly isError: boolean;
}

/** Takes an answer out of the address and the history entry. */
export function takeIssuerAnswer(browser: Browser): IssuerAnswer | null {
  const { pathname } = browser.location;
  // The service gives the page without the last slash too.
  if (pathname !== SIGN_IN_RETURN_PATH && pathname !== '/admin') return null;
  const query = new URLSearchParams(browser.location.search);
  if (!['code', 'state', 'error'].some((name) => query.has(name))) return null;
  browser.replaceAddress(SIGN_IN_RETURN_PATH);
  const only = (name: string): string | null => {
    const values = query.getAll(name);
    return values.length === 1 ? (values[0] ?? null) : null;
  };
  return {
    state: only('state'),
    code: only('code'),
    issuer: only('iss'),
    isError: query.has('error'),
  };
}

/**
 * A stored return address as a path and query under `/admin/` on this
 * origin, or the start screen for anything else.
 */
export function safeReturnAddress(address: unknown, origin: string): string {
  if (typeof address !== 'string' || !URL.canParse(address, origin)) {
    return SIGN_IN_RETURN_PATH;
  }
  const url = new URL(address, origin);
  const path = url.pathname === '/admin' ? SIGN_IN_RETURN_PATH : url.pathname;
  return url.origin === origin && path.startsWith(SIGN_IN_RETURN_PATH)
    ? path + url.search
    : SIGN_IN_RETURN_PATH;
}
