import { fromBase64Url, readObject } from './encoding.ts';

/** Who a token is for, as its issuer names them. */
export interface Person {
  readonly issuer: string;
  readonly subject: string;
}

/**
 * Whether it can be sent as a bearer token (RFC 6750). Anything else
 * would make `fetch` throw an error that may quote it.
 */
export function isBearerToken(text: unknown): text is string {
  return typeof text === 'string' && /^[\w.~+/-]+=*$/.test(text);
}

/**
 * Reads the payload without checking the signature: only for comparing
 * with a token the service itself has accepted. Null when either claim
 * can't be read.
 */
export function readPerson(token: string): Person | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(
      fromBase64Url(parts[1] ?? ''),
    );
    const claims = readObject(text);
    const issuer = claims?.['iss'];
    const subject = claims?.['sub'];
    return typeof issuer === 'string' &&
      issuer !== '' &&
      typeof subject === 'string' &&
      subject !== ''
      ? { issuer, subject }
      : null;
  } catch {
    return null;
  }
}
