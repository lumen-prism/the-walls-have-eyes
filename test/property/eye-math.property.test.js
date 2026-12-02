import { describe, it } from 'vitest';
import fc from 'fast-check';
import { pupilOffset, nextBlinkDelay, easeOutCubic, lidGeometry, driftOffset, openingTiming, blinkOpenness } from '../../src/core/eye-math.js';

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

describe('lidGeometry properties', () => {
  const nums = (s) => (s.match(/-?\d+(\.\d+)?/g) || []).map(Number);

  it('always produces finite coordinates inside a sane box', () => {
    fc.assert(
      fc.property(fc.double({ min: -2, max: 3, noNaN: true }), (o) => {
        const g = lidGeometry(o);
        return [g.almond, g.lids, g.hair, g.extra].every((s) => nums(s).every((v) => Number.isFinite(v) && Math.abs(v) <= 1.5));
      }),
      RUNS
    );
  });

  it('the upper edge only rises and the lower edge only falls as the eye opens', () => {
    // almond = M-1 0 C -0.35 uy 0.35 uy 1 0 C 0.35 ly -0.35 ly -1 0 Z, so uy is number 3 and ly number 9.
    const heights = (o) => {
      const v = nums(lidGeometry(o).almond);
      return { uy: v[3], ly: v[9] };
    };
    fc.assert(
      fc.property(fc.double({ min: 0, max: 1, noNaN: true }), fc.double({ min: 0, max: 1, noNaN: true }), (a, b) => {
        const [lo, hi] = a <= b ? [a, b] : [b, a];
        return heights(hi).uy <= heights(lo).uy + 1e-9 && heights(hi).ly >= heights(lo).ly - 1e-9;
      }),
      RUNS
    );
  });

  it('upper and lower edges meet at the seam when closed, and are apart when open', () => {
    const v0 = nums(lidGeometry(0).almond);
    const v1 = nums(lidGeometry(1).almond);
    if (v0[3] !== v0[9]) throw new Error('closed lids do not meet');
    if (!(v1[3] < v1[9])) throw new Error('open lids are not apart');
  });
});

describe('motion helper properties', () => {
  it('the idle drift always stays inside the pupil travel ellipse', () => {
    fc.assert(
      fc.property(fc.double({ min: 0, max: 1e7, noNaN: true }), fc.double({ min: -1000, max: 1000, noNaN: true }), (t, phase) => {
        const d = driftOffset(t, phase);
        return (d.x / 0.22) ** 2 + (d.y / 0.12) ** 2 <= 1 + 1e-9;
      }),
      RUNS
    );
  });

  it('opening timing stays in range and later for bigger eyes', () => {
    const u = fc.double({ min: 0, max: 1, noNaN: true, maxExcluded: true });
    fc.assert(
      fc.property(u, u, u, u, (r1, r2, a, b) => {
        const [lo, hi] = r1 <= r2 ? [r1, r2] : [r2, r1];
        const small = openingTiming(lo, a, b);
        const big = openingTiming(hi, a, b);
        return small.delay >= 0 && big.delay <= 2500 && small.duration >= 1200 && small.duration <= 2400 && big.delay >= small.delay;
      }),
      RUNS
    );
  });

  it('blink openness stays in [0, 1]', () => {
    fc.assert(
      fc.property(fc.double({ min: -1, max: 2, noNaN: true }), (p) => {
        const o = blinkOpenness(p);
        return o >= 0 && o <= 1;
      }),
      RUNS
    );
  });
});
