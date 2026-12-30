import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { SubmissionState } from '../../../src/calls/call-result.ts';
import type { NotSentReason } from '../../../src/calls/sending-with-sign-in.ts';
import type { TryResult } from '../../../src/calls/settle.ts';
import { startSubmission } from '../../../src/calls/submission.ts';
import { FakeClock, settled } from './fake-clock.ts';

const worked = { is: 'worked', value: { ok: true } } as const;
const lost = { is: 'unknown' } as const;
const notFound = { is: 'not-found' } as const;
const declared = { is: 'declared-errors', value: { errors: [1] } } as const;
const refused = (code: 'BAD_USER_INPUT' | 'FORBIDDEN') =>
  ({ is: 'refused', code, message: code }) as const;
const forbidden = refused('FORBIDDEN');
const badInput = refused('BAD_USER_INPUT');
const notSent = { is: 'not-sent', because: 'not-renewed' } as const;

function start(idempotent = true) {
  const clock = new FakeClock();
  const begun = clock.now();
  const stop = new AbortController();
  const states: SubmissionState[] = [];
  const sentAt: number[] = [];
  const asks: (() => boolean)[] = [];
  const pending: PromiseWithResolvers<TryResult>[] = [];
  const submission = startSubmission({
    send: (maySend) => {
      asks.push(maySend);
      sentAt.push(clock.now() - begun);
      const answer = Promise.withResolvers<TryResult>();
      pending.push(answer);
      return answer.promise;
    },
    idempotent,
    onChange: (state) => states.push(state),
    stop: stop.signal,
    clock,
  });
  return {
    clock,
    stop,
    states,
    sentAt,
    /** Whether the nth try, from 1, may be sent now. */
    maySend: (attempt: number) => asks[attempt - 1]!(),
    submission,
    /** The nth try, from 1, is answered. */
    async answer(attempt: number, result: TryResult) {
      pending[attempt - 1]!.resolve(result);
      await settled();
    },
    async breakOff(attempt: number) {
      pending[attempt - 1]!.reject(new Error('gone'));
      await settled();
    },
    get now() {
      return states.at(-1)!;
    },
  };
}

const sending = (attempt: number, retrying = attempt > 1) =>
  ({ is: 'sending', attempt, retrying }) as const;
const unknown = (canTryAgain = true, because: NotSentReason | null = null) =>
  ({ is: 'unknown', canTryAgain, notSent: because }) as const;
const ended = (
  outcome: Exclude<TryResult, { is: 'unknown' }>,
  earlierMayHaveRun = false,
) => ({ is: 'settled', outcome, earlierMayHaveRun }) as const;

/** Two tries, neither answered: the first timed out, the second by hand. */
async function twoUnanswered() {
  const s = start();
  await s.clock.pass(60_000);
  s.submission.tryAgain();
  assert.deepEqual(s.now, sending(2));
  return s;
}

describe('one try', () => {
  for (const outcome of [worked, notFound, declared, forbidden, badInput, notSent]) {
    for (const idempotent of [true, false]) {
      it(`${outcome.is} ends it (idempotent: ${idempotent})`, async () => {
        const s = start(idempotent);
        assert.deepEqual(s.states, [sending(1)]);
        await s.answer(1, outcome);
        assert.deepEqual(s.states, [sending(1), ended(outcome)]);
        await s.clock.pass(300_000);
        assert.deepEqual(s.sentAt, [0]);
        assert.equal(s.states.length, 2);
        assert.equal(s.clock.pending, 0);
      });
    }
  }

  it('is unknown after 60 seconds, not before', async () => {
    const s = start();
    await s.clock.pass(59_999);
    assert.deepEqual(s.now, sending(1));
    await s.clock.pass(1);
    assert.deepEqual(s.now, unknown());
  });

  it('is not followed by another when it timed out', async () => {
    const s = start();
    await s.clock.pass(600_000);
    assert.deepEqual(s.sentAt, [0]);
  });

  for (const outcome of [worked, notFound, declared, forbidden, notSent]) {
    it(`a late ${outcome.is} shows as if it had come in time`, async () => {
      const s = start();
      await s.clock.pass(90_000);
      await s.answer(1, outcome);
      assert.deepEqual(s.now, ended(outcome));
    });
  }

  it('a connection that breaks after the 60 seconds changes nothing', async () => {
    const s = start();
    await s.clock.pass(70_000);
    await s.breakOff(1);
    assert.deepEqual(s.states, [sending(1), unknown()]);
    await s.clock.pass(100_000);
    assert.deepEqual(s.sentAt, [0]);
  });
});

describe('a mutation not declared idempotent', () => {
  it('is sent once when its outcome is unknown, also by hand', async () => {
    const s = start(false);
    await s.answer(1, lost);
    assert.deepEqual(s.now, unknown(false));
    s.submission.tryAgain();
    await s.clock.pass(600_000);
    assert.deepEqual(s.sentAt, [0]);
  });

  it('is sent once when it times out, and its late answer counts', async () => {
    const s = start(false);
    await s.clock.pass(60_000);
    assert.deepEqual(s.now, unknown(false));
    s.submission.tryAgain();
    await s.answer(1, worked);
    assert.deepEqual(s.now, ended(worked));
    assert.deepEqual(s.sentAt, [0]);
  });

  it('is still being sent when the person leaves the screen', async () => {
    const s = start(false);
    s.submission.stopTrying();
    assert.deepEqual(s.now, sending(1));
    await s.clock.pass(60_000);
    assert.deepEqual(s.now, unknown(false));
  });
});

describe("the page's own tries", () => {
  it('come after 1, 2 and 4 seconds, three at most', async () => {
    const s = start();
    await s.answer(1, lost);
    assert.deepEqual(s.now, sending(1, true));
    await s.clock.pass(999);
    assert.deepEqual(s.sentAt, [0]);
    await s.clock.pass(1);
    assert.deepEqual(s.now, sending(2));
    await s.breakOff(2);
    await s.clock.pass(2_000);
    await s.answer(3, lost);
    await s.clock.pass(4_000);
    assert.deepEqual(s.sentAt, [0, 1_000, 3_000, 7_000]);
    assert.deepEqual(s.now, sending(4));
    await s.answer(4, lost);
    assert.deepEqual(s.now, unknown());
    await s.clock.pass(600_000);
    assert.equal(s.sentAt.length, 4);
  });

  it('start at 60 seconds after the first, and no later', async () => {
    const at = start();
    await at.clock.pass(59_000);
    await at.answer(1, lost);
    await at.clock.pass(1_000);
    assert.deepEqual(at.sentAt, [0, 60_000]);

    const past = start();
    await past.clock.pass(59_001);
    await past.answer(1, lost);
    assert.deepEqual(past.now, unknown());
    await past.clock.pass(10_000);
    assert.deepEqual(past.sentAt, [0]);
  });

  it('do not start when the computer slept through the 60 seconds', async () => {
    const s = start();
    await s.answer(1, lost);
    await s.clock.sleep(3_600_000);
    assert.deepEqual(s.sentAt, [0]);
    assert.deepEqual(s.now, unknown());
  });

  it('end when one of them times out', async () => {
    const s = start();
    await s.answer(1, lost);
    await s.clock.pass(1_000);
    await s.clock.pass(60_000);
    assert.deepEqual(s.now, unknown());
    await s.answer(2, lost);
    await s.clock.pass(60_000);
    assert.deepEqual(s.sentAt, [0, 1_000]);
    assert.deepEqual(s.now, unknown());
  });

  for (const outcome of [notFound, declared, forbidden, badInput]) {
    it(`end with ${outcome.is}, and the first may have run`, async () => {
      const s = start();
      await s.answer(1, lost);
      await s.clock.pass(1_000);
      await s.answer(2, outcome);
      assert.deepEqual(s.now, ended(outcome, true));
      await s.clock.pass(600_000);
      assert.equal(s.sentAt.length, 2);
    });
  }

  it('end with one that worked', async () => {
    const s = start();
    await s.answer(1, lost);
    await s.clock.pass(1_000);
    await s.answer(2, worked);
    assert.equal(s.now.is === 'settled' && s.now.outcome.is, 'worked');
    await s.clock.pass(600_000);
    assert.equal(s.sentAt.length, 2);
  });
});

describe('stopping', () => {
  for (const how of ['stopTrying', 'stop'] as const) {
    const end = (s: ReturnType<typeof start>) =>
      how === 'stop' ? s.stop.abort() : s.submission.stopTrying();
    const after = unknown(how === 'stopTrying');

    it(`${how} during a wait: no try starts, and it is unknown`, async () => {
      const s = start();
      await s.answer(1, lost);
      await s.clock.pass(500);
      end(s);
      assert.deepEqual(s.now, after);
      await s.clock.pass(600_000);
      assert.deepEqual(s.sentAt, [0]);
      assert.equal(s.clock.pending, 0);
    });

    it(`${how} while a try is out: unknown, and its answer counts`, async () => {
      const s = start();
      end(s);
      assert.deepEqual(s.now, after);
      await s.answer(1, forbidden);
      assert.deepEqual(s.now, ended(forbidden));
    });

    it(`${how} while a try is out that is then lost: no other`, async () => {
      const s = start();
      end(s);
      await s.answer(1, lost);
      await s.clock.pass(600_000);
      assert.deepEqual(s.sentAt, [0]);
      assert.deepEqual(s.now, after);
    });

    it(`${how} after it is settled changes nothing`, async () => {
      const s = start();
      await s.answer(1, worked);
      end(s);
      assert.equal(s.states.length, 2);
    });
  }

  it('leaves trying again by hand after stopTrying', async () => {
    const s = start();
    await s.answer(1, lost);
    s.submission.stopTrying();
    s.submission.tryAgain();
    assert.deepEqual(s.now, sending(2));
    await s.answer(2, worked);
    assert.equal(s.now.is, 'settled');
  });

  it('lets nothing start after stop, also when it was unknown', async () => {
    const s = start();
    await s.clock.pass(60_000);
    s.stop.abort();
    assert.deepEqual(s.now, unknown(false));
    s.submission.tryAgain();
    assert.deepEqual(s.sentAt, [0]);
  });

  it('sends nothing when it was stopped before', () => {
    let sent = 0;
    assert.throws(() =>
      startSubmission({
        send: async () => (sent++, worked),
        idempotent: true,
        onChange: () => {},
        stop: AbortSignal.abort(),
        clock: new FakeClock(),
      }),
    );
    assert.equal(sent, 0);
  });
});

describe('trying again by hand', () => {
  it('starts the tries and the 60 seconds over', async () => {
    const s = start();
    await s.clock.pass(60_000);
    s.submission.tryAgain();
    s.submission.tryAgain();
    assert.deepEqual(s.sentAt, [0, 60_000]);
    for (const [attempt, wait] of [[2, 1_000], [3, 2_000], [4, 4_000]] as const) {
      await s.answer(attempt, lost);
      await s.clock.pass(wait);
    }
    assert.deepEqual(s.sentAt, [0, 60_000, 61_000, 63_000, 67_000]);
    await s.answer(5, lost);
    assert.deepEqual(s.now, unknown());
  });

  it('does nothing while it is being sent or once it is settled', async () => {
    const s = start();
    s.submission.tryAgain();
    await s.answer(1, forbidden);
    s.submission.tryAgain();
    assert.deepEqual(s.sentAt, [0]);
  });
});

describe('late answers beside another try', () => {
  it('worked by the first wins while the second is out', async () => {
    const s = await twoUnanswered();
    await s.answer(1, worked);
    assert.equal(s.now.is === 'settled' && s.now.outcome.is, 'worked');
    const count = s.states.length;
    await s.answer(2, forbidden);
    await s.clock.pass(600_000);
    assert.equal(s.states.length, count);
    assert.equal(s.sentAt.length, 2);
  });

  it('a refusal of the first waits for the second, which worked', async () => {
    const s = await twoUnanswered();
    await s.answer(1, declared);
    assert.deepEqual(s.now, sending(2));
    await s.answer(2, worked);
    assert.deepEqual(s.now, ended(worked));
  });

  it('a refusal of the first shows once the second is lost', async () => {
    const s = await twoUnanswered();
    await s.answer(1, declared);
    await s.answer(2, lost);
    assert.deepEqual(s.now, ended(declared, true));
    await s.clock.pass(600_000);
    assert.equal(s.sentAt.length, 2);
  });

  it('a refusal of the first waits past the 60 seconds of the second', async () => {
    const s = await twoUnanswered();
    await s.answer(1, declared);
    await s.clock.pass(60_000);
    assert.deepEqual(s.now, unknown());
    await s.breakOff(2);
    assert.deepEqual(s.now, ended(declared, true));
  });

  it('both refused: neither ran, and the later one shows', async () => {
    const s = await twoUnanswered();
    await s.answer(1, declared);
    await s.answer(2, forbidden);
    assert.deepEqual(s.now, ended(forbidden));
  });

  it('a refusal in time shows at once, though the first may have run', async () => {
    const s = await twoUnanswered();
    await s.answer(2, forbidden);
    assert.deepEqual(s.now, ended(forbidden, true));
  });

  it('after which the first that worked still wins', async () => {
    const s = await twoUnanswered();
    await s.answer(2, forbidden);
    await s.answer(1, worked);
    assert.deepEqual(s.now, ended(worked));
  });

  it('after which the first that is refused says nothing ran', async () => {
    const s = await twoUnanswered();
    await s.answer(2, forbidden);
    await s.answer(1, declared);
    assert.deepEqual(s.now, ended(forbidden, false));
  });

  it('after which the first that is lost changes nothing', async () => {
    const s = await twoUnanswered();
    await s.answer(2, forbidden);
    const count = s.states.length;
    await s.answer(1, lost);
    assert.equal(s.states.length, count);
  });

  it('two late refusals, in either order, show the later try', async () => {
    for (const order of [[1, 2], [2, 1]] as const) {
      const s = await twoUnanswered();
      await s.clock.pass(60_000);
      await s.answer(order[0], order[0] === 1 ? declared : forbidden);
      assert.deepEqual(s.now, unknown());
      await s.answer(order[1], order[1] === 1 ? declared : forbidden);
      assert.deepEqual(s.now, ended(forbidden));
    }
  });

  it('a late refusal of the second waits for the first', async () => {
    const s = await twoUnanswered();
    await s.clock.pass(60_000);
    await s.answer(2, forbidden);
    assert.deepEqual(s.now, unknown());
    await s.answer(1, worked);
    assert.deepEqual(s.now, ended(worked));
  });

  it('worked during a wait ends the tries', async () => {
    const s = await twoUnanswered();
    await s.answer(2, lost);
    assert.deepEqual(s.now, sending(2, true));
    await s.answer(1, worked);
    await s.clock.pass(600_000);
    assert.deepEqual(s.now, ended(worked, true));
    assert.equal(s.sentAt.length, 2);
  });

  it('a refusal during a wait shows and ends the tries', async () => {
    const s = await twoUnanswered();
    await s.answer(2, lost);
    await s.answer(1, forbidden);
    assert.deepEqual(s.now, ended(forbidden, true));
    await s.clock.pass(600_000);
    assert.equal(s.sentAt.length, 2);
  });

  it('lost during a wait leaves the tries going', async () => {
    const s = await twoUnanswered();
    await s.answer(2, lost);
    await s.answer(1, lost);
    await s.clock.pass(1_000);
    assert.deepEqual(s.now, sending(3));
  });

  it('a refusal ends the tries though a third may still answer', async () => {
    const s = await twoUnanswered();
    await s.clock.pass(60_000);
    s.submission.tryAgain();
    await s.answer(3, lost);
    await s.answer(1, forbidden);
    assert.deepEqual(s.now, unknown());
    await s.clock.pass(600_000);
    assert.equal(s.sentAt.length, 3);
    await s.answer(2, lost);
    assert.deepEqual(s.now, ended(forbidden, true));
  });

  it('a refusal from before trying again does not stop the new tries', async () => {
    const s = await twoUnanswered();
    await s.clock.pass(60_000);
    await s.answer(1, forbidden);
    s.submission.tryAgain();
    await s.answer(3, lost);
    await s.clock.pass(1_000);
    assert.deepEqual(s.now, sending(4));
  });
});

describe('a try that was not sent', () => {
  it('ends the tries when an earlier one may have run', async () => {
    const s = start();
    await s.answer(1, lost);
    await s.clock.pass(1_000);
    await s.answer(2, notSent);
    assert.deepEqual(s.now, unknown(true, 'not-renewed'));
    await s.clock.pass(600_000);
    assert.equal(s.sentAt.length, 2);
    s.submission.tryAgain();
    assert.deepEqual(s.now, sending(3));
  });

  it('counts for nothing once an earlier one turns out refused', async () => {
    const s = await twoUnanswered();
    await s.answer(2, notSent);
    assert.deepEqual(s.now, unknown(true, 'not-renewed'));
    await s.answer(1, forbidden);
    assert.deepEqual(s.now, ended(forbidden));
  });

  it('for the end of the sign-in leaves nothing to try again', async () => {
    const s = await twoUnanswered();
    s.stop.abort();
    await s.answer(2, { is: 'not-sent', because: 'ended' });
    assert.deepEqual(s.now, unknown(false, 'ended'));
    await s.answer(1, worked);
    assert.deepEqual(s.now, ended(worked));
  });
});

describe('whether a try may still be sent', () => {
  it('ends with leaving the screen, and is asked for each try', async () => {
    for (const idempotent of [true, false]) {
      const s = start(idempotent);
      assert.equal(s.maySend(1), true);
      s.submission.stopTrying();
      assert.equal(s.maySend(1), false);
    }
    const s = start();
    s.submission.stopTrying();
    s.submission.tryAgain();
    assert.deepEqual([s.maySend(1), s.maySend(2)], [false, true]);
  });

  it('ends with its 60 seconds and with the sign-in', async () => {
    const late = start();
    await late.clock.pass(60_000);
    assert.equal(late.maySend(1), false);
    const stopped = start(false);
    stopped.stop.abort();
    assert.equal(stopped.maySend(1), false);
  });
});
