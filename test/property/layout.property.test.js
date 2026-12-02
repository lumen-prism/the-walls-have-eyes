import { describe, it } from 'vitest';
import fc from 'fast-check';
import { radiusFor, layoutEyes, placeLabel } from '../../src/core/layout.js';
import { layoutProblems } from '../fixtures/layout-check.js';

const RUNS = { numRuns: 200 };

const counts = fc.array(fc.integer({ min: 0, max: 5000 }), { minLength: 1, maxLength: 61 });
const viewport = fc.record({ width: fc.integer({ min: 320, max: 2560 }), height: fc.integer({ min: 240, max: 1440 }) });
// A bar-like rectangle inside the viewport: wide and short, anywhere inside the free area.
const reserved = (vp) =>
  fc
    .record({
      width: fc.integer({ min: 40, max: Math.max(40, Math.min(vp.width - 16, 640)) }),
      height: fc.integer({ min: 20, max: 60 }),
      fx: fc.double({ min: 0, max: 1, noNaN: true }),
      fy: fc.double({ min: 0, max: 1, noNaN: true })
    })
    .map(({ width, height, fx, fy }) => ({
      x: 8 + fx * Math.max(0, vp.width - 16 - width),
      y: 8 + fy * Math.max(0, vp.height - 16 - height),
      width,
      height
    }));
const scenario = viewport.chain((vp) => fc.tuple(fc.constant(vp), reserved(vp), counts, fc.integer({ min: 0, max: 2 ** 31 })));

const toItems = (cs) => cs.map((count, i) => ({ id: `e${i}`, count }));

describe('layout properties', () => {
  it('P10: no two footprint circles overlap', () => {
    fc.assert(
      fc.property(scenario, ([vp, bar, cs, seed]) => {
        const problems = layoutProblems(layoutEyes(toItems(cs), vp, bar, seed), vp, bar);
        return !problems.some((p) => p.includes('overlap'));
      }),
      RUNS
    );
  });

  it('P11: every footprint circle is inside the viewport and outside the reserved rectangle', () => {
    fc.assert(
      fc.property(scenario, ([vp, bar, cs, seed]) => {
        const problems = layoutProblems(layoutEyes(toItems(cs), vp, bar, seed), vp, bar);
        return !problems.some((p) => p.includes('leaves') || p.includes('reserved'));
      }),
      RUNS
    );
  });

  it('P11: all eyes are placed for bar-sized reserved rectangles', () => {
    fc.assert(
      fc.property(scenario, ([vp, bar, cs, seed]) => {
        const r = layoutEyes(toItems(cs), vp, bar, seed);
        return r.dropped === 0 && r.eyes.length === cs.length;
      }),
      RUNS
    );
  });

  it('P12: counts a <= b give radii r(a) <= r(b), and equal counts give equal radii', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 100000 }), fc.integer({ min: 0, max: 100000 }), (a, b) => {
        const [lo, hi] = a <= b ? [a, b] : [b, a];
        return radiusFor(lo) <= radiusFor(hi) && radiusFor(a) === radiusFor(a);
      }),
      { numRuns: 500 }
    );
  });

  it('P12: in a layout, larger counts never get smaller eyes, and equal counts get equal eyes', () => {
    fc.assert(
      fc.property(scenario, ([vp, bar, cs, seed]) => {
        const r = layoutEyes(toItems(cs), vp, bar, seed);
        for (let i = 0; i < cs.length; i += 1) {
          for (let j = 0; j < cs.length; j += 1) {
            if (cs[i] < cs[j] && r.eyes[i].r > r.eyes[j].r + 1e-9) return false;
            if (cs[i] === cs[j] && Math.abs(r.eyes[i].r - r.eyes[j].r) > 1e-9) return false;
          }
        }
        return true;
      }),
      { numRuns: 100 }
    );
  });

  it('P13: the same inputs and seed give identical output', () => {
    fc.assert(
      fc.property(scenario, ([vp, bar, cs, seed]) => {
        const a = layoutEyes(toItems(cs), vp, bar, seed);
        const b = layoutEyes(toItems(cs), vp, bar, seed);
        return JSON.stringify(a) === JSON.stringify(b);
      }),
      RUNS
    );
  });
});

describe('label placement properties', () => {
  const placement = viewport.chain((vp) =>
    fc.record({
      vp: fc.constant(vp),
      eye: fc.record({ cx: fc.integer({ min: 20, max: vp.width - 20 }), cy: fc.integer({ min: 20, max: vp.height - 20 }), r: fc.integer({ min: 4, max: 90 }) }),
      size: fc.record({ width: fc.integer({ min: 100, max: Math.min(320, vp.width - 16) }), height: fc.integer({ min: 60, max: vp.height - 16 }) })
    })
  );

  it('the label always stays inside the viewport, wherever the eye is', () => {
    fc.assert(
      fc.property(placement, ({ vp, eye, size }) => {
        const p = placeLabel(eye, size, vp);
        return p.x >= 8 && p.y >= 8 && p.x + size.width <= vp.width - 8 && p.y + size.height <= vp.height - 8;
      }),
      { numRuns: 500 }
    );
  });

  it('the label does not cover the eye unless it fits nowhere beside it', () => {
    fc.assert(
      fc.property(placement, ({ vp, eye, size }) => {
        const p = placeLabel(eye, size, vp);
        if (p.side === 'inside') return true;
        const e = 1.12 * eye.r + 6;
        const overlapsX = p.x < eye.cx + e && p.x + size.width > eye.cx - e;
        const overlapsY = p.y < eye.cy + e && p.y + size.height > eye.cy - e;
        return !(overlapsX && overlapsY);
      }),
      { numRuns: 500 }
    );
  });

  it('is deterministic', () => {
    fc.assert(fc.property(placement, ({ vp, eye, size }) => JSON.stringify(placeLabel(eye, size, vp)) === JSON.stringify(placeLabel(eye, size, vp))), { numRuns: 100 });
  });
});
