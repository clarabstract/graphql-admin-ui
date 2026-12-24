import type { AdminDescription, AdminOperation } from '../service/description.ts';
import { namedType, parseTypeRef } from '../service/type-ref.ts';
import { objectType } from './description-index.ts';

export interface OperationGroup {
  /** Null for the operations that are about no kind of record. */
  readonly entity: string | null;
  readonly operations: readonly AdminOperation[];
}

/**
 * The operations by the kind of record they are about, in the service's
 * order both ways, with those about none last.
 */
export function operationsByEntity(description: AdminDescription): readonly OperationGroup[] {
  const about = new Map(description.operations.map((operation) => [operation, entityOf(description, operation)]));
  return [...description.entities.map(({ name }) => name), null]
    .map((entity) => ({ entity, operations: description.operations.filter((operation) => about.get(operation) === entity) }))
    .filter(({ operations }) => operations.length > 0);
}

/** What it acts on, or else the outermost record in what comes back. */
function entityOf(description: AdminDescription, { actsOn, returns }: AdminOperation): string | null {
  if (actsOn) return actsOn.entity;
  const names = new Set([namedType(parseTypeRef(returns))]);
  // A set goes on to what is added to it on the way, so this is level by level.
  for (const name of names) {
    const type = objectType(description, name);
    if (type?.refersTo?.kind === 'entity') return type.refersTo.entity;
    for (const field of type?.fields ?? []) names.add(namedType(parseTypeRef(field.type)));
  }
  return null;
}
