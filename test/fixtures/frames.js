// A fake requestAnimationFrame with a clock that tests advance by hand.

/**
 * @returns {{requestFrame: Function, cancelFrame: Function, step: Function, advance: Function, pending: () => number, now: () => number}}
 */
export function createFakeFrames(frameMs = 1000 / 60) {
  let nextId = 0;
  let ts = 1000;
  const pending = new Map();
  return {
    requestFrame(cb) {
      nextId += 1;
      pending.set(nextId, cb);
      return nextId;
    },
    cancelFrame(id) {
      pending.delete(id);
    },
    /** Runs one frame: every callback requested so far gets the new timestamp. */
    step(ms = frameMs) {
      ts += ms;
      const callbacks = [...pending.values()];
      pending.clear();
      for (const cb of callbacks) cb(ts);
    },
    /** Runs frames until `ms` of fake time has passed. */
    advance(ms, onFrame) {
      const n = Math.round(ms / frameMs);
      for (let i = 0; i < n; i += 1) {
        this.step();
        if (onFrame) onFrame(i);
      }
    },
    pending: () => pending.size,
    now: () => ts
  };
}
