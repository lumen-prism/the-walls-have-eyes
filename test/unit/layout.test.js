import { describe, it, expect } from 'vitest';
import { radiusFor, layoutEyes, footprint, placeLabel, RMIN, RMAX, NCAP } from '../../src/core/layout.js';
import { layoutProblems, barRect } from '../fixtures/layout-check.js';

const items = (counts) => counts.map((count, i) => ({ id: `e${i}`, count }));

describe('radiusFor', () => {
  it('is RMIN at 0 and RMAX at NCAP', () => {
    expect(radiusFor(0)).toBe(RMIN);
    expect(radiusFor(NCAP)).toBeCloseTo(RMAX, 10);
  });

  it('matches the formula at 1', () => {
    expect(radiusFor(1)).toBeCloseTo(18 + (72 * Math.log(2)) / Math.log(301), 10);
  });

  it('is constant above NCAP', () => {
    expect(radiusFor(10000)).toBe(radiusFor(NCAP));
  });

  it('is strictly increasing from 0 to 300', () => {
    for (let n = 1; n <= NCAP; n += 1) expect(radiusFor(n)).toBeGreaterThan(radiusFor(n - 1));
  });

  it('treats negative and non-finite counts as 0', () => {
    expect(radiusFor(-5)).toBe(RMIN);
    expect(radiusFor(NaN)).toBe(RMIN);
  });

  it('footprint adds the hover widening and a gap', () => {
    expect(footprint(50)).toBeCloseTo(62, 10);
  });
});

describe('layoutEyes', () => {
  const vp = { width: 1440, height: 900 };

  it('returns an empty layout for no items', () => {
    expect(layoutEyes([], vp, barRect(vp), 1)).toEqual({ eyes: [], scale: 1, dropped: 0 });
  });

  it('places one eye validly, with its true radius, near an edge', () => {
    const bar = barRect(vp);
    const r = layoutEyes(items([40]), vp, bar, 7);
    expect(layoutProblems(r, vp, bar)).toEqual([]);
    expect(r.scale).toBe(1);
    expect(r.eyes[0].r).toBeCloseTo(radiusFor(40), 10);
    const edge = Math.min(r.eyes[0].cx, r.eyes[0].cy, vp.width - r.eyes[0].cx, vp.height - r.eyes[0].cy);
    expect(edge).toBeLessThan(200);
  });

  it('places 10 eyes validly and keeps the center calm', () => {
    const bar = barRect(vp);
    const r = layoutEyes(items([300, 120, 80, 50, 30, 20, 10, 5, 2, 1]), vp, bar, 3);
    expect(layoutProblems(r, vp, bar)).toEqual([]);
    expect(r.eyes).toHaveLength(10);
    const center = { x: vp.width / 2, y: vp.height / 2 };
    for (const e of r.eyes) expect(Math.hypot(e.cx - center.x, e.cy - center.y) - footprint(e.r)).toBeGreaterThan(0);
  });

  it('keeps input order and ids, and the same count of eyes as items', () => {
    const bar = barRect(vp);
    const input = items([1, 200, 5, 90]);
    const r = layoutEyes(input, vp, bar, 11);
    expect(r.eyes.map((e) => e.id)).toEqual(['e0', 'e1', 'e2', 'e3']);
    expect(r.dropped).toBe(0);
  });

  it('keeps larger counts at larger or equal radii (order preserved)', () => {
    const bar = barRect(vp);
    const r = layoutEyes(items(Array.from({ length: 40 }, (_, i) => 300 - i * 7)), vp, bar, 5);
    for (let i = 1; i < r.eyes.length; i += 1) expect(r.eyes[i].r).toBeLessThanOrEqual(r.eyes[i - 1].r);
  });

  // This pins the feasibility claim in design 3.2: the shrink loop always ends with every
  // eye placed, even at the smallest supported viewport.
  describe.each([[60], [61]])('%i eyes at 320 x 240 with a reserved bar', (n) => {
    const small = { width: 320, height: 240 };
    const bar = barRect(small, 320, 44);
    for (const [name, counts] of [
      ['equal counts', Array(n).fill(1)],
      ['spread counts', Array.from({ length: n }, (_, i) => Math.round(300 / (1 + i)))],
      ['all at the cap', Array(n).fill(300)]
    ]) {
      it(`places every eye validly (${name})`, () => {
        const r = layoutEyes(items(counts), small, bar, 99);
        expect(r.dropped).toBe(0);
        expect(r.eyes).toHaveLength(n);
        expect(layoutProblems(r, small, bar)).toEqual([]);
        expect(r.scale).toBeLessThan(1);
        expect(Math.min(...r.eyes.map((e) => e.r))).toBeGreaterThan(1);
      });
    }
  });

  it('gives a valid new layout after a resize, and a different size changes the result', () => {
    const input = items([100, 60, 30, 30, 10, 5, 5, 1]);
    const a = { width: 1440, height: 900 };
    const b = { width: 600, height: 500 };
    const ra = layoutEyes(input, a, barRect(a), 1);
    const rb = layoutEyes(input, b, barRect(b), 1);
    expect(layoutProblems(ra, a, barRect(a))).toEqual([]);
    expect(layoutProblems(rb, b, barRect(b))).toEqual([]);
    expect(rb).not.toEqual(ra);
    expect(layoutEyes(input, b, barRect(b), 1)).toEqual(rb);
  });

  it('works without a reserved rectangle', () => {
    const r = layoutEyes(items([10, 20]), vp, null, 2);
    expect(layoutProblems(r, vp, null)).toEqual([]);
  });

  it('gives different arrangements for different seeds', () => {
    const input = items([100, 60, 30]);
    expect(layoutEyes(input, vp, barRect(vp), 1)).not.toEqual(layoutEyes(input, vp, barRect(vp), 2));
  });

  it('drops eyes instead of overlapping when the free area is absurdly small', () => {
    const tiny = { width: 40, height: 40 };
    const r = layoutEyes(items(Array(30).fill(10)), tiny, null, 1);
    expect(r.dropped).toBeGreaterThan(0);
    expect(r.eyes.length + r.dropped).toBe(30);
    expect(layoutProblems(r, tiny, null)).toEqual([]);
  });
});

describe('placeLabel', () => {
  const vp = { width: 1440, height: 900 };
  const size = { width: 320, height: 260 };

  it('puts the card to the right of the eye when there is room, centered vertically', () => {
    const p = placeLabel({ cx: 400, cy: 450, r: 40 }, size, vp);
    expect(p.side).toBe('right');
    expect(p.x).toBeCloseTo(400 + footprint(40) + 10, 10);
    expect(p.y).toBeCloseTo(450 - 130, 10);
  });

  it('moves to the left of an eye near the right edge', () => {
    const p = placeLabel({ cx: 1400, cy: 450, r: 40 }, size, vp);
    expect(p.side).toBe('left');
    expect(p.x + size.width).toBeLessThanOrEqual(1400 - footprint(40));
  });

  it('keeps the card inside at all four corners', () => {
    for (const [cx, cy] of [[30, 30], [1410, 30], [30, 870], [1410, 870]]) {
      const p = placeLabel({ cx, cy, r: 20 }, size, vp);
      expect(p.x).toBeGreaterThanOrEqual(8);
      expect(p.y).toBeGreaterThanOrEqual(8);
      expect(p.x + size.width).toBeLessThanOrEqual(1440 - 8);
      expect(p.y + size.height).toBeLessThanOrEqual(900 - 8);
    }
  });

  it('goes below or above in a narrow viewport where neither side fits', () => {
    const narrow = { width: 360, height: 700 };
    const top = placeLabel({ cx: 180, cy: 60, r: 20 }, size, narrow);
    expect(top.side).toBe('below');
    expect(top.y).toBeGreaterThan(60);
    const bottom = placeLabel({ cx: 180, cy: 640, r: 20 }, size, narrow);
    expect(bottom.side).toBe('above');
    expect(bottom.y + size.height).toBeLessThan(640);
    for (const p of [top, bottom]) {
      expect(p.x).toBeGreaterThanOrEqual(8);
      expect(p.x + size.width).toBeLessThanOrEqual(352);
    }
  });

  it('pins a card taller than the viewport to the top margin', () => {
    const p = placeLabel({ cx: 100, cy: 100, r: 20 }, { width: 300, height: 2000 }, { width: 800, height: 600 });
    expect(p.y).toBe(8);
  });
});
