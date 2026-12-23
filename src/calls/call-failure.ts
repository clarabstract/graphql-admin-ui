import type { CallResult } from './call-result.ts';

/** Every `CallResult` that holds no answer. */
export type CallFailure = Exclude<CallResult, { readonly is: 'answered' }>;

/**
 * What the link fails with. Its own message is fixed, because an error that
 * nobody catches ends up in the console and the service's message can
 * repeat what was typed.
 */
export class ServiceCallError extends Error {
  override readonly name = 'ServiceCallError';
  readonly failure: CallFailure;

  constructor(failure: CallFailure) {
    super('The call to the service gave no answer to show.');
    this.failure = failure;
  }
}

/** What an error from Apollo's `useQuery`, `refetch` or `fetchMore` says. */
export function callFailure(error: unknown): CallFailure {
  return error instanceof ServiceCallError ? error.failure : { is: 'unknown' };
}
