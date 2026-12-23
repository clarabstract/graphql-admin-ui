import type { SubmissionState } from './call-result.ts';
import type { Clock } from './clock.ts';
import type { TryResult } from './settle.ts';

/** How long a try is waited for, and how late a further one may start. */
export const TRY_LIMIT_MS = 60_000;
/** The waits before the page's own further tries. */
export const RETRY_WAITS_MS: readonly number[] = [1_000, 2_000, 4_000];

export interface SubmissionOptions {
  /** Sends one try, always the same call. A rejection counts as unknown. */
  readonly send: () => Promise<TryResult>;
  readonly idempotent: boolean;
  /** Called at once with the first state, then with each change. */
  readonly onChange: (state: SubmissionState) => void;
  /**
   * Aborted when no try may ever start again, by hand included, such as on
   * signing out. Leaving the screen is `stopTrying`.
   */
  readonly stop: AbortSignal;
  readonly clock: Clock;
}

export interface Submission {
  /**
   * Sends it again by hand. Does nothing unless the state is `unknown` with
   * `canTryAgain`.
   */
  tryAgain(): void;
  /**
   * Ends the page's own tries, as when the person leaves the screen. An
   * answer to one already sent still counts, and `tryAgain` still works.
   */
  stopTrying(): void;
}

type Refusal = Exclude<TryResult, { is: 'worked' } | { is: 'unknown' }>;

interface Try {
  /** 1 for the first of the submission, tries by hand counted along. */
  readonly attempt: number;
  /** `lost`: it will never answer, and it may have run. */
  outcome: 'unanswered' | 'lost' | Refusal;
}

/** Sends a submission and follows it until nothing more can come of it. */
export function startSubmission(options: SubmissionOptions): Submission {
  const { send, idempotent, onChange, stop, clock } = options;
  stop.throwIfAborted();

  const tries: Try[] = [];
  let state: SubmissionState;
  /** The try the screen is waiting for. An answer to any other is late. */
  let awaited: Try | null = null;
  let cancelTimer = () => {};
  /** Since it was sent, or since it was last sent again by hand. */
  let round = { startedAt: 0, retries: 0, refused: false };
  /** It worked, or the sign-in ended: nothing after that shows. */
  let over = false;

  function change(next: SubmissionState) {
    state = next;
    onChange(next);
  }

  function endTries() {
    cancelTimer();
    cancelTimer = () => {};
    awaited = null;
  }

  function beUnknown() {
    endTries();
    change({ is: 'unknown', canTryAgain: idempotent && !stop.aborted });
  }

  function startRound() {
    round = { startedAt: clock.now(), retries: 0, refused: false };
    startTry();
  }

  function startTry() {
    const current: Try = { attempt: tries.length + 1, outcome: 'unanswered' };
    tries.push(current);
    awaited = current;
    cancelTimer = clock.after(TRY_LIMIT_MS, beUnknown);
    let answer: Promise<TryResult>;
    try {
      answer = send();
    } catch {
      answer = Promise.resolve({ is: 'unknown' });
    }
    answer.then(
      (result) => answered(current, result),
      () => answered(current, { is: 'unknown' }),
    );
    change({
      is: 'sending',
      attempt: current.attempt,
      retrying: current.attempt > 1,
    });
  }

  function mayHaveRunBeside(settled: Try) {
    return tries.some((other) => other !== settled && mayHaveRun(other));
  }

  function settleWith(settled: Try, outcome: Refusal) {
    endTries();
    if (outcome.is === 'refused' && outcome.code === 'UNAUTHENTICATED') {
      over = true;
    }
    change({
      is: 'settled',
      outcome,
      earlierMayHaveRun: mayHaveRunBeside(settled),
    });
  }

  function answered(answeredTry: Try, result: TryResult) {
    if (over) return;
    if (result.is === 'worked') {
      over = true;
      endTries();
      change({
        is: 'settled',
        outcome: result,
        earlierMayHaveRun: mayHaveRunBeside(answeredTry),
      });
      return;
    }
    const inTime = answeredTry === awaited;
    answeredTry.outcome = result.is === 'unknown' ? 'lost' : result;
    if (inTime) {
      cancelTimer();
      awaited = null;
    }

    if (state.is === 'settled') {
      // A refusal shows already. What is now known of another try can only
      // take back that something may have changed.
      if (state.earlierMayHaveRun && !tries.some(mayHaveRun)) {
        change({ ...state, earlierMayHaveRun: false });
      }
      return;
    }

    if (result.is !== 'unknown') {
      round.refused = true;
      const signInEnded =
        result.is === 'refused' && result.code === 'UNAUTHENTICATED';
      if (inTime || signInEnded) {
        settleWith(answeredTry, result);
        return;
      }
    }

    if (!tries.some(({ outcome }) => outcome === 'unanswered')) {
      const refused = tries.findLast(isRefused);
      if (refused) {
        settleWith(refused, refused.outcome);
        return;
      }
    }
    if (state.is === 'unknown' || awaited) return;
    // Nothing is being waited for: the awaited try was just lost, or this is
    // a late answer during a wait, whose timer goes on.
    if (round.refused) beUnknown();
    else if (inTime) retryOrGiveUp();
  }

  function retryOrGiveUp() {
    const wait = RETRY_WAITS_MS[round.retries];
    if (
      !idempotent ||
      wait === undefined ||
      clock.now() + wait - round.startedAt > TRY_LIMIT_MS
    ) {
      beUnknown();
      return;
    }
    cancelTimer = clock.after(wait, () => {
      // Timers run late when the computer slept.
      if (clock.now() - round.startedAt > TRY_LIMIT_MS) {
        beUnknown();
        return;
      }
      round.retries += 1;
      startTry();
    });
    change({ is: 'sending', attempt: tries.length, retrying: true });
  }

  function stopTrying() {
    // A mutation that isn't sent again has no tries to end: it is still
    // being sent until its 60 seconds are over.
    if (idempotent && state.is === 'sending') beUnknown();
  }

  stop.addEventListener(
    'abort',
    () => {
      stopTrying();
      if (state.is === 'unknown' && state.canTryAgain) {
        change({ is: 'unknown', canTryAgain: false });
      }
    },
    { once: true },
  );

  startRound();

  return {
    tryAgain() {
      if (state.is === 'unknown' && state.canTryAgain) startRound();
    },
    stopTrying,
  };
}

function mayHaveRun({ outcome }: Try) {
  return outcome === 'unanswered' || outcome === 'lost';
}

function isRefused(one: Try): one is Try & { outcome: Refusal } {
  return !mayHaveRun(one);
}
