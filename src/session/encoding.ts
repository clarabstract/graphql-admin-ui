import type { Browser } from './browser.ts';

export function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary)
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');
}

/** Throws when the text isn't base64url. */
export function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
  if (!/^[\w-]*$/.test(text)) throw new Error('Not base64url.');
  const binary = atob(text.replaceAll('-', '+').replaceAll('_', '/'));
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

/** 256 random bits, as 43 characters. */
export function randomText(browser: Browser): string {
  return toBase64Url(browser.crypto.getRandomValues(new Uint8Array(32)));
}

export function subtleOf(browser: Browser): SubtleCrypto {
  if (!browser.crypto.subtle) throw new Error('No WebCrypto here.');
  return browser.crypto.subtle;
}

/** The object the text holds, or null for anything else. */
export function readObject(text: string | null): Record<string, unknown> | null {
  if (text === null) return null;
  try {
    return asObject(JSON.parse(text));
  } catch {
    return null;
  }
}

export function asObject(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}
