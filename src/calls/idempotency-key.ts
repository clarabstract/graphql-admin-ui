import type { AdminOperation } from '../service/description.ts';

export const IDEMPOTENCY_KEY = 'idempotencyKey';

/** Whether a mutation is declared idempotent: it takes no key. */
export function isDeclaredIdempotent(operation: AdminOperation): boolean {
  return !operation.arguments.some(({ name }) => name === IDEMPOTENCY_KEY);
}

/** A key for one submission. `randomUUID` would need a secure context. */
export function freshIdempotencyKey(
  random: Pick<Crypto, 'getRandomValues'> = crypto,
): string {
  return Array.from(random.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
}
