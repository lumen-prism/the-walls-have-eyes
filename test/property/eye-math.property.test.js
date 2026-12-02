import { describe, it } from 'vitest';
import fc from 'fast-check';
import { pupilOffset, nextBlinkDelay, easeOutCubic } from '../../src/core/eye-math.js';

const RUNS = { numRuns: 500 };
const coord = fc.oneof(fc.double({ min: -1e6, max: 1e6, noNaN: true }), fc.double({ noNaN: true }), fc.constantFrom(0, Infinity, -Infinity));
const radius = fc.double({ min: 0.5, max: 200, noNaN: true });

describe('eye-math properties', () => {
  it('P15: the pupil offset is always inside the ellipse, for any target', () => {
    fc.assert(
      fc.property(coord, coord, coord, coord, radius, (tx, ty, cx, cy, r) => {
        const o = pupilOffset({ x: tx, y: ty }, { x: cx, y: cy }, r);
        const q = (o.x / (0.22 * r)) ** 2 + (o.y / (0.12 * r)) ** 2;
        return Number.isFinite(o.x) && Number.isFinite(o.y) && q <= 1 + 1e-9;
      }),
      RUNS
    );
  });

  it('P15: the offset points the same way as the target', () => {
    fc.assert(
      fc.property(fc.double({ min: -1e4, max: 1e4, noNaN: true }), fc.double({ min: -1e4, max: 1e4, noNaN: true }), radius, (dx, dy, r) => {
        const o = pupilOffset({ x: dx, y: dy }, { x: 0, y: 0 }, r);
        return o.x * dx >= 0 && o.y * dy >= 0;
      }),
      RUNS
    );
  });

  it('P16: nextBlinkDelay is in [3000, 9000] for any rand in [0, 1)', () => {
    fc.assert(
      fc.property(fc.double({ min: 0, max: 1, noNaN: true, maxExcluded: true }), (u) => {
        const d = nextBlinkDelay(u);
        return d >= 3000 && d <= 9000;
      }),
      RUNS
    );
  });

  it('easeOutCubic is monotone and stays in [0, 1]', () => {
    fc.assert(
      fc.property(fc.double({ min: 0, max: 1, noNaN: true }), fc.double({ min: 0, max: 1, noNaN: true }), (a, b) => {
        const [lo, hi] = a <= b ? [a, b] : [b, a];
        const e = easeOutCubic(lo);
        return easeOutCubic(lo) <= easeOutCubic(hi) && e >= 0 && e <= 1;
      }),
      RUNS
    );
  });
});
