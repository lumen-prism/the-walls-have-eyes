import { describe, it } from 'vitest';
import fc from 'fast-check';
import { gazeZone, awakeCap, keepers, pryOpenness, easeOutCubicInverse, GAZE } from '../../src/core/gaze.js';
import { easeOutCubic } from '../../src/core/eye-math.js';

const RUNS = { numRuns: 500 };
const zone = fc.constantFrom('near', 'far');
const dist = fc.oneof(fc.double({ min: -1000, max: 2000, noNaN: true }), fc.constantFrom(Infinity, -Infinity, 220, 260));

describe('gaze properties', () => {
  it('P19: gazeZone is near below 220, far above 260, and keeps the previous zone in between', () => {
    fc.assert(
      fc.property(dist, zone, (d, previous) => {
        const z = gazeZone(d, previous);
        if (d < GAZE.nearPx) return z === 'near';
        if (d > GAZE.farPx) return z === 'far';
        return z === previous;
      }),
      RUNS
    );
  });

  it('P19: an eye that moves only inside the band never changes zone', () => {
    fc.assert(
      fc.property(fc.array(fc.double({ min: 220, max: 260, noNaN: true }), { maxLength: 40 }), zone, (ds, start) => ds.every((d) => gazeZone(d, start) === start)),
      RUNS
    );
  });

  it('P20: awakeCap is between 1 and n, at most 28% of n from four eyes on, and non-decreasing', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 400 }), (n) => {
        const c = awakeCap(n);
        const bounded = c >= 1 && c <= n && (n < 4 || c <= 0.28 * n + 1e-9);
        return bounded && awakeCap(n + 1) >= c;
      }),
      RUNS
    );
  });

  it('P21: pryOpenness stays in [0, 0.85], starts at 0 and ends at 0.85', () => {
    fc.assert(
      fc.property(fc.double({ noNaN: true, min: -5, max: 5 }), (p) => {
        const v = pryOpenness(p);
        return v >= 0 && v <= 0.85 && pryOpenness(0) === 0 && pryOpenness(1) === 0.85;
      }),
      RUNS
    );
  });

  it('P21: pryOpenness slips back at least twice', () => {
    fc.assert(
      fc.property(fc.integer({ min: 100, max: 2000 }), (steps) => {
        let slips = 0;
        let prev = 0;
        let falling = false;
        for (let i = 1; i <= steps; i += 1) {
          const v = pryOpenness(i / steps);
          const down = v < prev - 1e-12;
          if (down && !falling) slips += 1;
          falling = down;
          prev = v;
        }
        return slips >= 2;
      }),
      { numRuns: 200 }
    );
  });

  it('P22: keepers returns min(cap, n) distinct indices, none nearer than a dropped eye', () => {
    fc.assert(
      fc.property(fc.array(fc.double({ min: 0, max: 3000, noNaN: true }), { maxLength: 80 }), fc.integer({ min: 0, max: 100 }), (ds, cap) => {
        const kept = keepers(ds, cap);
        if (kept.length !== Math.min(cap, ds.length) || new Set(kept).size !== kept.length) return false;
        const dropped = ds.map((d, i) => [d, i]).filter(([, i]) => !kept.includes(i));
        return kept.every((k) => dropped.every(([d]) => ds[k] >= d));
      }),
      RUNS
    );
  });

  it('easeOutCubicInverse undoes easeOutCubic', () => {
    fc.assert(
      fc.property(fc.double({ min: 0, max: 1, noNaN: true }), (o) => Math.abs(easeOutCubic(easeOutCubicInverse(o)) - o) < 1e-9),
      RUNS
    );
  });
});
