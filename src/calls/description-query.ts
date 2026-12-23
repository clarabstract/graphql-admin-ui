import type { TypedDocumentNode } from '@apollo/client';
import { parse } from 'graphql';
import type { AdminDescription } from '../service/description.ts';
import { isJsonObject, member } from './json.ts';

/**
 * Reads the description through Apollo. The link answers it from
 * `/admin/description.json`. `tenant` is null for the token's default.
 */
export const DESCRIPTION_QUERY = parse(
  'query AdminDescription($tenant: ID) { adminDescription(tenant: $tenant) }',
  { noLocation: true },
) as TypedDocumentNode<
  { readonly adminDescription: AdminDescription },
  { readonly tenant: string | null }
>;

export type DescriptionFailure =
  /** 401. `message` is the service's, or null when it gave none. */
  | { readonly is: 'unauthenticated'; readonly message: string | null }
  /** Any other refusal, with the service's message. */
  | { readonly is: 'refused'; readonly message: string }
  | {
      readonly is: 'choose-tenant';
      readonly message: string;
      /** At least one, in the order given. */
      readonly tenants: readonly string[];
    }
  /** It failed, couldn't be reached, or the answer isn't the service's own. */
  | { readonly is: 'unavailable' };

export class DescriptionError extends Error {
  override readonly name = 'DescriptionError';
  readonly failure: DescriptionFailure;

  constructor(failure: DescriptionFailure) {
    super('The description of the service could not be read.');
    this.failure = failure;
  }
}

/** What an error from running `DESCRIPTION_QUERY` says. */
export function descriptionFailure(error: unknown): DescriptionFailure {
  return error instanceof DescriptionError
    ? error.failure
    : { is: 'unavailable' };
}

/** Reads an answer to a GET of the description. `body` is null if not JSON. */
export function readDescriptionAnswer(
  status: number,
  body: unknown,
): AdminDescription | DescriptionFailure {
  if (status === 200) {
    return isDescription(body) ? body : { is: 'unavailable' };
  }
  const message = member(body, 'message');
  if (status === 401) {
    return {
      is: 'unauthenticated',
      message: typeof message === 'string' ? message : null,
    };
  }
  if (typeof message !== 'string' || status < 400 || status > 499) {
    return { is: 'unavailable' };
  }
  const tenants = member(body, 'tenants');
  return Array.isArray(tenants) &&
    tenants.length > 0 &&
    tenants.every((tenant) => typeof tenant === 'string')
    ? { is: 'choose-tenant', message, tenants }
    : { is: 'refused', message };
}

export function isDescription(body: unknown): body is AdminDescription {
  return (
    isJsonObject(body) &&
    typeof member(body, 'name') === 'string' &&
    typeof member(body, 'tenantId') === 'string' &&
    ['tenants', 'operations', 'types', 'entities'].every((name) =>
      Array.isArray(member(body, name)),
    )
  );
}
