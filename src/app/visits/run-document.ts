import { Kind } from 'graphql';
import { operationDocument, type OperationDocument } from '../../calls/operation-document.ts';
import type { Run } from './visit.ts';

/**
 * The document of one run, with the run's ID in a directive the service
 * never sees. It makes the run's answer an entry of its own in Apollo's
 * cache: two visits with the same arguments keep their own answers and
 * pages, and running again doesn't show the last answer meanwhile.
 */
export function runDocument({ id, context }: Pick<Run, 'id' | 'context'>): OperationDocument {
  const document = operationDocument(context.operation, context.description.tenantId);
  return {
    ...document,
    definitions: document.definitions.map((definition) =>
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
                          name: { kind: Kind.NAME, value: 'adminRun' },
                          arguments: [
                            {
                              kind: Kind.ARGUMENT,
                              name: { kind: Kind.NAME, value: 'id' },
                              value: { kind: Kind.STRING, value: id },
                            },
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
