export interface Clock {
  now(): number;
  /** Returns a cancel function. */
  after(ms: number, fn: () => void): () => void;
}

export const realClock: Clock = {
  now: () => Date.now(),
  after(ms, fn) {
    const t = setTimeout(fn, ms);
    return () => clearTimeout(t);
  },
};

/** Real time that tests can fast-forward. main.ts refuses to use it in production. */
export class SkippableClock implements Clock {
  private skew = 0;
  private timers = new Set<{ at: number; fn: () => void; handle: ReturnType<typeof setTimeout> }>();
  now = () => Date.now() + this.skew;
  after(ms: number, fn: () => void) {
    const timer = { at: this.now() + ms, fn, handle: setTimeout(() => this.fire(timer), ms) };
    this.timers.add(timer);
    return () => {
      clearTimeout(timer.handle);
      this.timers.delete(timer);
    };
  }
  advance(ms: number) {
    const end = this.now() + ms;
    for (;;) {
      const next = [...this.timers].filter((t) => t.at <= end).sort((a, b) => a.at - b.at)[0];
      if (!next) break;
      this.skew += Math.max(0, next.at - this.now());
      this.fire(next);
    }
    this.skew += Math.max(0, end - this.now());
    for (const t of this.timers) {
      clearTimeout(t.handle);
      t.handle = setTimeout(() => this.fire(t), Math.max(0, t.at - this.now()));
    }
  }
  private fire(timer: { fn: () => void; handle: ReturnType<typeof setTimeout> } & { at: number }) {
    clearTimeout(timer.handle);
    if (this.timers.delete(timer)) timer.fn();
  }
}
