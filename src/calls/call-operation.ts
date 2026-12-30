import type { ApolloClient } from '@apollo/client';
import type {
  AdminOperation,
  JsonValue,
  ObjectShape,
  ResponseShape,
} from '../service/description.ts';
import { callFailure } from './call-failure.ts';
import type { CallResult } from './call-result.ts';
import { isJsonObject, member } from './json.ts';
import {
  operationDocument,
  type OperationVariables,
} from './operation-document.ts';

/**
 * Runs an operation once, past the cache. It never rejects, and never gives
 * up waiting: whoever calls it decides how long an answer matters. When
 * it could only be sent later, `maySend` is asked first.
 */
export async function callOperation(
  client: ApolloClient,
  operation: AdminOperation,
  variables: OperationVariables,
  tenantId: string,
  maySend: () => boolean = () => true,
): Promise<CallResult> {
  try {
    const document = operationDocument(operation, tenantId);
    const { data } =
      operation.kind === 'mutation'
        ? await client.mutate({
            mutation: document,
            variables,
            context: { maySend },
            fetchPolicy: 'no-cache',
          })
        : await client.query({
            query: document,
            variables,
            context: { maySend },
            fetchPolicy: 'no-cache',
          });
    const value = answerValue(operation, data);
    return value === undefined
      ? { is: 'unknown' }
      : { is: 'answered', value };
  } catch (error) {
    return callFailure(error);
  }
}

/**
 * The operation's value out of `data`, or undefined when it isn't there.
 * Every field is under its own name: what the document gave an alias is put
 * back, so nothing after this has to know of `aliases`. Without aliases it
 * is the very same object, so it can be compared between renders.
 */
export function answerValue(
  operation: AdminOperation,
  data: unknown,
): JsonValue | undefined {
  const value = member(data, operation.name);
  return value === undefined || operation.aliases.length === 0
    ? value
    : unaliased(operation, operation.responseShape, value);
}

function unaliased(
  operation: AdminOperation,
  shape: ResponseShape,
  value: JsonValue,
): JsonValue {
  if (shape.kind === 'list' || shape.kind === 'errors') {
    return Array.isArray(value)
      ? value.map((item: JsonValue) => {
          const itemShape =
            shape.kind === 'list' ? shape.item : memberShape(shape, item);
          return itemShape
            ? unaliased(operation, { nullable: true, ...itemShape }, item)
            : item;
        })
      : value;
  }
  if (shape.kind !== 'object' || !isJsonObject(value)) return value;
  const named: Record<string, JsonValue> = {};
  const typeName = member(value, '__typename');
  if (typeName !== undefined) named.__typename = typeName;
  for (const field of shape.fields) {
    const alias = operation.aliases.find(
      (a) => a.type === shape.type && a.field === field.name,
    );
    const sent = member(value, alias?.responseKey ?? field.name);
    if (sent !== undefined) {
      named[field.name] = unaliased(operation, field.shape, sent);
    }
  }
  return named;
}

/** Which of the declared errors an item is, by its `__typename`. */
export function memberShape(
  shape: Extract<ResponseShape, { kind: 'errors' }>,
  item: JsonValue,
): ObjectShape | null {
  const typeName = member(item, '__typename');
  return shape.members.find(({ type }) => type === typeName) ?? null;
}
