import { IDEMPOTENCY_KEY } from '../calls/idempotency-key.ts';
import type { OperationVariables } from '../calls/operation-document.ts';
import type {
  AdminDescription,
  AdminInputField,
  AdminOperation,
} from '../service/description.ts';
import { parseTypeRef } from '../service/type-ref.ts';

export function isDestructive(operation: AdminOperation): boolean {
  return operation.effect === 'DESTRUCTIVE';
}

/**
 * Whether picking it on a record opens the confirm screen at once: it
 * destroys and takes no value but the ID, not even one that may be left
 * out.
 */
export function goesStraightToConfirm(
  description: AdminDescription,
  operation: AdminOperation,
  /** Where the record's ID goes. */
  path: readonly string[],
): boolean {
  return (
    isDestructive(operation) &&
    everyOtherValue(description, operation, path, () => false)
  );
}

/** Whether it can be run with nothing but the record's ID. */
export function needsOnlyTheId(
  description: AdminDescription,
  operation: AdminOperation,
): boolean {
  if (!operation.actsOn) return false;
  return everyOtherValue(
    description,
    operation,
    operation.actsOn.idPath,
    (field) => parseTypeRef(field.type).nullable || field.default !== undefined,
  );
}

/** The arguments that hold a record's ID and nothing else. */
export function variablesWithId(
  idPath: readonly [string, ...string[]],
  id: string,
): OperationVariables {
  const [first, ...below] = idPath;
  return {
    [first]: below.reduceRight<string | OperationVariables>(
      (inside, name) => ({ [name]: inside }),
      id,
    ),
  };
}

/** Whether `test` holds for every value it takes beside the record's ID. */
function everyOtherValue(
  description: AdminDescription,
  operation: AdminOperation,
  path: readonly string[],
  test: (field: AdminInputField) => boolean,
): boolean {
  let fields = operation.arguments.filter(
    ({ name }) => name !== IDEMPOTENCY_KEY,
  );
  for (const step of path) {
    const next = fields.find(({ name }) => name === step);
    if (!next || !fields.every((field) => field === next || test(field))) {
      return false;
    }
    const ref = parseTypeRef(next.type);
    const type =
      ref.kind === 'named'
        ? description.types.find(({ name }) => name === ref.name)
        : undefined;
    fields = type?.kind === 'input' ? [...type.fields] : [];
  }
  return true;
}
