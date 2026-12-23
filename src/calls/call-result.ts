import type { JsonValue } from '../service/description.ts';

/** What came of one call to `/graphql`. */
export type CallResult =
  /** The operation's own value, taken out of `data`. */
  | { readonly is: 'answered'; readonly value: JsonValue }
  /** The service refused it and nothing ran. `message` is the service's. */
  | {
      readonly is: 'refused';
      readonly code: 'BAD_USER_INPUT' | 'FORBIDDEN' | 'UNAUTHENTICATED';
      readonly message: string;
    }
  /**
   * INTERNAL_SERVER_ERROR, an answer that isn't the service's own, or no
   * connection. For a mutation, whether anything ran isn't known.
   */
  | { readonly is: 'unknown' };

/** A mutation's value, read by the description. */
export type Settled =
  | { readonly is: 'worked'; readonly value: JsonValue }
  /** Returned a record directly, and answered with none. */
  | { readonly is: 'not-found' }
  /** The payload's `errors` had something in it. */
  | { readonly is: 'declared-errors'; readonly value: JsonValue }
  | {
      readonly is: 'refused';
      readonly code: 'BAD_USER_INPUT' | 'FORBIDDEN' | 'UNAUTHENTICATED';
      readonly message: string;
    };

export type SubmissionState =
  | {
      readonly is: 'sending';
      /** 1 for the first. */
      readonly attempt: number;
      /** An earlier try's outcome isn't known. */
      readonly retrying: boolean;
    }
  | {
      readonly is: 'unknown';
      /** Only a mutation declared idempotent can be tried again. */
      readonly canTryAgain: boolean;
    }
  | {
      readonly is: 'settled';
      readonly outcome: Settled;
      /** An earlier try of this submission may have changed something. */
      readonly earlierMayHaveRun: boolean;
    };
