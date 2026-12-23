import type { ApolloClient } from '@apollo/client';
import { callOperation } from '../calls/call-operation.ts';
import type { CallFailure } from '../calls/call-failure.ts';
import type { Clock } from '../calls/clock.ts';
import type { AdminDescription, AdminOperation } from '../service/description.ts';
import { entityNamed, queryNamed, typeNameOf } from './description-index.ts';
import { needsOnlyTheId, variablesWithId } from './id-only.ts';
import {
  recordOf,
  sameRecord,
  type RecordInHand,
  type RecordRef,
} from './records-in-answer.ts';

export const READ_LIMIT_MS = 10_000;

export type Lookup =
  | { readonly is: 'read'; readonly record: RecordInHand }
  | { readonly is: 'not-found' }
  /** The query answered with some other record. */
  | { readonly is: 'other-record' }
  | CallFailure;

/** Asks a query that acts on the record's entity for the record. */
export async function lookUp(
  client: ApolloClient,
  description: AdminDescription,
  tenantId: string,
  query: AdminOperation,
  record: RecordRef,
): Promise<Lookup> {
  if (!query.actsOn) return { is: 'unknown' };
  const result = await callOperation(
    client,
    query,
    variablesWithId(query.actsOn.idPath, record.id),
    tenantId,
  );
  if (result.is !== 'answered') return result;
  if (result.value === null) return { is: 'not-found' };
  const found = recordOf(description, typeNameOf(query.returns), result.value);
  return found && sameRecord(found, record)
    ? { is: 'read', record: found }
    : { is: 'other-record' };
}

export type CurrentRecord =
  | { readonly is: 'read'; readonly record: RecordInHand }
  /** The query answered that there is no such record. */
  | { readonly is: 'not-found' }
  /** The description has no query to read it with. */
  | { readonly is: 'no-query' }
  /** The sign-in is over, and the page has to act on it. */
  | { readonly is: 'unauthenticated'; readonly message: string }
  /**
   * It failed, took over 10 seconds or gave another record. When it was
   * refused, the description has to be read again.
   */
  | { readonly is: 'failed'; readonly refused: boolean };

/** Reads a record as it is now, as the rule reads-the-record says. */
export async function readCurrentRecord(options: {
  readonly client: ApolloClient;
  readonly description: AdminDescription;
  readonly tenantId: string;
  readonly record: RecordRef;
  readonly clock: Clock;
}): Promise<CurrentRecord> {
  const { client, description, tenantId, record, clock } = options;
  const query = readingQuery(description, record.entity);
  if (!query) return { is: 'no-query' };
  const timeout = Promise.withResolvers<null>();
  const cancel = clock.after(READ_LIMIT_MS, () => timeout.resolve(null));
  const lookup = await Promise.race([
    lookUp(client, description, tenantId, query, record),
    timeout.promise,
  ]);
  cancel();
  if (lookup?.is === 'read' || lookup?.is === 'not-found') return lookup;
  if (lookup?.is !== 'refused') return { is: 'failed', refused: false };
  return lookup.code === 'UNAUTHENTICATED'
    ? { is: 'unauthenticated', message: lookup.message }
    : { is: 'failed', refused: true };
}

/** The query that reads one of the entity's records, or null. */
export function readingQuery(
  description: AdminDescription,
  entity: string,
): AdminOperation | null {
  const findById = entityNamed(description, entity)?.findById;
  return (
    (findById ? queryNamed(description, findById.operation) : null) ??
    description.operations.find(
      (operation) =>
        operation.kind === 'query' &&
        operation.actsOn?.entity === entity &&
        needsOnlyTheId(description, operation),
    ) ??
    null
  );
}
