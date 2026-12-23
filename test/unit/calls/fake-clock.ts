import type { Clock } from '../../../src/calls/clock.ts';

/** Lets everything already resolved run its course. */
export const settled = () => new Promise<void>((go) => setImmediate(go));

export class FakeClock implements Clock {
  #now = 1_000_000;
  #timers = new Set<{ at: number; run: () => void }>();

  now = () => this.#now;

  after = (ms: number, run: () => void) => {
    const timer = { at: this.#now + ms, run };
    this.#timers.add(timer);
    return () => void this.#timers.delete(timer);
  };

  get pending() {
    return this.#timers.size;
  }

  async pass(ms: number) {
    const until = this.#now + ms;
    await settled();
    for (;;) {
      const due = [...this.#timers]
        .filter(({ at }) => at <= until)
        .sort((a, b) => a.at - b.at)[0];
      if (!due) break;
      this.#timers.delete(due);
      this.#now = Math.max(this.#now, due.at);
      due.run();
      await settled();
    }
    this.#now = until;
  }

  /** The computer sleeps: time goes on, and timers run only on waking. */
  async sleep(ms: number) {
    this.#now += ms;
    await this.pass(0);
  }
}
