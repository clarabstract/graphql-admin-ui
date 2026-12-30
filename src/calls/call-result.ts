import type { JsonValue } from '../service/description.ts';
import type { NotSentReason } from './sending-with-sign-in.ts';

/** `CONFLICT`: the record has changed since the version the edit was based on. */
export type RefusalCode = 'BAD_USER_INPUT' | 'FORBIDDEN' | 'CONFLICT';

/** What came of one call to `/graphql`. */
export type CallResult =
  /** The operation's own value, taken out of `data`. */
  | { readonly is: 'answered'; readonly value: JsonValue }
  /** The service refused it and nothing ran. `message` is the service's. */
  | {
      readonly is: 'refused';
      readonly code: RefusalCode;
      readonly message: string;
    }
  | NotSent
  /**
   * INTERNAL_SERVER_ERROR, an answer that isn't the service's own, or no
   * connection. For a mutation, whether anything ran isn't known.
   */
  | { readonly is: 'unknown' };

/** The service has not acted on it. */
export interface NotSent {
  readonly is: 'not-sent';
  readonly because: NotSentReason;
}

/** A mutation's value, read by the description. */
export type Settled =
  | { readonly is: 'worked'; readonly value: JsonValue }
  /** Returned a record directly, and answered with none. */
  | { readonly is: 'not-found' }
  /** The payload's `errors` had something in it. */
  | { readonly is: 'declared-errors'; readonly value: JsonValue }
  | {
      readonly is: 'refused';
      readonly code: RefusalCode;
      readonly message: string;
    }
  | NotSent;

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
      /** Why the last try wasn't sent, null when it was. */
      readonly notSent: NotSentReason | null;
    }
  | {
      readonly is: 'settled';
      readonly outcome: Settled;
      /** An earlier try of this submission may have changed something. */
      readonly earlierMayHaveRun: boolean;
    };
