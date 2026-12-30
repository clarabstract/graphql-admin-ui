import { type DocumentNode, Kind, parse } from 'graphql';
import type { TypedDocumentNode } from '@apollo/client';
import type { AdminOperation, JsonValue } from '../service/description.ts';

/** What an operation's document gives: its value, under its name. */
export type OperationData = { readonly [operation: string]: JsonValue };
export type OperationVariables = { readonly [argument: string]: JsonValue };
export type OperationDocument = TypedDocumentNode<
  OperationData,
  OperationVariables
>;

const DIRECTIVE = 'adminCall';

const documents = new WeakMap<AdminOperation, Map<string, OperationDocument>>();

/**
 * The operation's document for Apollo, the same object each time it is
 * asked for.
 *
 * Its root field has a directive of the page's own, holding the text to send
 * and naming the tenant. What Apollo makes of the document is never sent, so
 * the service never sees the directive. The link reads the call from it, so `useQuery`, `refetch` and `fetchMore`
 * need no context, and it is part of the cache's key, so one tenant's
 * answers are never shown in another.
 */
export function operationDocument(
  operation: AdminOperation,
  tenantId: string,
): OperationDocument {
  let byTenant = documents.get(operation);
  if (!byTenant) documents.set(operation, (byTenant = new Map()));
  let document = byTenant.get(tenantId);
  if (!document) {
    document = withCall(operation, tenantId);
    byTenant.set(tenantId, document);
  }
  return document;
}

function withCall(
  operation: AdminOperation,
  tenantId: string,
): OperationDocument {
  const parsed = parse(operation.document, { noLocation: true });
  const argument = (name: string, value: string) => ({
    kind: Kind.ARGUMENT,
    name: { kind: Kind.NAME, value: name },
    value: { kind: Kind.STRING, value },
  }) as const;
  return {
    ...parsed,
    definitions: parsed.definitions.map((definition) =>
      definition.kind !== Kind.OPERATION_DEFINITION
        ? definition
        : {
            ...definition,
            selectionSet: {
              ...definition.selectionSet,
              selections: definition.selectionSet.selections.map((selection) =>
                selection.kind !== Kind.FIELD
                  ? selection
                  : {
                      ...selection,
                      directives: [
                        ...(selection.directives ?? []),
                        {
                          kind: Kind.DIRECTIVE,
                          name: { kind: Kind.NAME, value: DIRECTIVE },
                          arguments: [
                            argument('text', operation.document),
                            argument('tenant', tenantId),
                          ],
                        },
                      ],
                    },
              ),
            },
          },
    ),
  } as OperationDocument;
}

export interface DocumentCall {
  readonly kind: 'query' | 'mutation';
  /** The operation's name, which its value is under in `data`. */
  readonly name: string;
  /** The operation's `document`, unchanged. */
  readonly text: string;
  readonly tenantId: string;
}

/** The call an `operationDocument` makes, or null for any other document. */
export function callOf(document: DocumentNode): DocumentCall | null {
  for (const definition of document.definitions) {
    if (definition.kind !== Kind.OPERATION_DEFINITION) continue;
    for (const field of definition.selectionSet.selections) {
      if (field.kind !== Kind.FIELD) continue;
      const directive = field.directives?.find(
        ({ name }) => name.value === DIRECTIVE,
      );
      const given = (name: string) => {
        const value = directive?.arguments?.find((a) => a.name.value === name)
          ?.value;
        return value?.kind === Kind.STRING ? value.value : null;
      };
      const text = given('text');
      const tenantId = given('tenant');
      if (text === null || tenantId === null) continue;
      return {
        kind: definition.operation === 'mutation' ? 'mutation' : 'query',
        name: field.name.value,
        text,
        tenantId,
      };
    }
  }
  return null;
}
