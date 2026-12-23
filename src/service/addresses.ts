/** Everything the page talks to on its own origin. */
export const SIGN_IN_DETAILS_PATH = '/admin/sign-in.json';
export const DESCRIPTION_PATH = '/admin/description.json';
export const GRAPHQL_PATH = '/graphql';
/** The one address the issuer sends a person back to. */
export const SIGN_IN_RETURN_PATH = '/admin/';
export const TENANT_HEADER = 'Tenant-Id';

/** An ID's wire form: a UUIDv7 as 26 Crockford base32 characters. */
const ID_PATTERN = /^[0-7][0-9a-hjkmnp-tv-z]{25}$/i;

/** The ID in lower case, or null for anything that isn't one. */
export function readId(text: string | null | undefined): string | null {
  return typeof text === 'string' && ID_PATTERN.test(text)
    ? text.toLowerCase()
    : null;
}
