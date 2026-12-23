import type {
  AdminDescription,
  AdminOperation,
} from '../service/description.ts';
import { parseTypeRef } from '../service/type-ref.ts';
import type { CallResult, Settled } from './call-result.ts';
import { member } from './json.ts';

/** What one try of a mutation came to. */
export type TryResult = Settled | { readonly is: 'unknown' };

/** Reads a mutation's answer as the description says to. */
export function settle(
  operation: AdminOperation,
  description: AdminDescription,
  result: CallResult,
): TryResult {
  if (result.is !== 'answered') return result;
  const { value } = result;
  if (value === null && returnsRecord(description, operation)) {
    return { is: 'not-found' };
  }
  const shape = operation.responseShape;
  if (shape.kind === 'object') {
    for (const field of shape.fields) {
      if (field.shape.kind !== 'errors') continue;
      const errors = member(value, field.name);
      if (Array.isArray(errors) && errors.length > 0) {
        return { is: 'declared-errors', value };
      }
    }
  }
  return { is: 'worked', value };
}

/** Whether it returns an entity itself, not in a payload, page or list. */
export function returnsRecord(
  description: AdminDescription,
  operation: AdminOperation,
): boolean {
  const returns = parseTypeRef(operation.returns);
  if (returns.kind !== 'named') return false;
  const type = description.types.find(({ name }) => name === returns.name);
  return type?.kind === 'object' && type.refersTo?.kind === 'entity';
}
