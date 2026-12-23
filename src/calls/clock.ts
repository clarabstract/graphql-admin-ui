/** The time and its timers, so a test can replace them. */
export interface Clock {
  /** Milliseconds, going on while the computer sleeps. */
  now(): number;
  /** Runs `run` once, `ms` from now. Returns what cancels it. */
  after(ms: number, run: () => void): () => void;
}

export const systemClock: Clock = {
  now: () => Date.now(),
  after(ms, run) {
    const timer = setTimeout(run, ms);
    return () => clearTimeout(timer);
  },
};
