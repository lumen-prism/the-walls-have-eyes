import { describe, it, expect } from 'vitest';
import {
  GAZE, gazeZone, awakeCap, keepers, easeOutCubicInverse, attentionSpan, restSpan, drowseMs,
  stillnessWake, settleDelay, pryOpenness
} from '../../src/core/gaze.js';
import { easeOutCubic } from '../../src/core/eye-math.js';

describe('gazeZone', () => {
  it('is near below 220 px and far above 260 px', () => {
    expect(gazeZone(0)).toBe('near');
    expect(gazeZone(219.9, 'far')).toBe('near');
    expect(gazeZone(260.1, 'near')).toBe('far');
    expect(gazeZone(5000, 'near')).toBe('far');
    expect(gazeZone(Infinity, 'near')).toBe('far');
  });

  it('keeps the previous zone between 220 and 260 px, so the edge does not flicker', () => {
    expect(gazeZone(240, 'near')).toBe('near');
    expect(gazeZone(240, 'far')).toBe('far');
    expect(gazeZone(220, 'near')).toBe('near');
    expect(gazeZone(260, 'far')).toBe('far');
  });

  it('treats a negative distance (cursor on the eye) as near, and NaN as no change', () => {
    expect(gazeZone(-30, 'far')).toBe('near');
    expect(gazeZone(NaN, 'near')).toBe('near');
    expect(gazeZone(NaN, 'far')).toBe('far');
  });
});

describe('awakeCap', () => {
  it('is 28% of the eyes and at least one', () => {
    expect(awakeCap(0)).toBe(0);
    expect(awakeCap(1)).toBe(1);
    expect(awakeCap(3)).toBe(1);
    expect(awakeCap(12)).toBe(3);
    expect(awakeCap(37)).toBe(10);
    expect(awakeCap(61)).toBe(17);
  });

  it('survives nonsense', () => {
    expect(awakeCap(NaN)).toBe(0);
    expect(awakeCap(-4)).toBe(0);
    expect(awakeCap(7.9)).toBe(1);
  });
});

describe('keepers', () => {
  it('keeps the eyes farthest from the cursor', () => {
    expect(keepers([10, 500, 30, 400, 20], 2)).toEqual([1, 3]);
  });

  it('breaks ties by index and handles caps larger than the list', () => {
    expect(keepers([5, 5, 5], 2)).toEqual([0, 1]);
    expect(keepers([1, 2], 9)).toEqual([1, 0]);
    expect(keepers([1, 2], 0)).toEqual([]);
    expect(keepers([], 3)).toEqual([]);
  });

  it('ranks a NaN distance last', () => {
    expect(keepers([NaN, 3, 1], 1)).toEqual([1]);
  });
});

describe('easeOutCubicInverse', () => {
  it('undoes easeOutCubic', () => {
    for (const o of [0, 0.1, 0.5, 0.85, 1]) expect(easeOutCubic(easeOutCubicInverse(o))).toBeCloseTo(o, 9);
  });

  it('clamps', () => {
    expect(easeOutCubicInverse(-1)).toBe(0);
    expect(easeOutCubicInverse(7)).toBe(1);
    expect(easeOutCubicInverse(NaN)).toBe(0);
  });
});

describe('seeded timings', () => {
  it('stay inside the steering ranges', () => {
    expect(attentionSpan(0)).toBe(6000);
    expect(attentionSpan(0.999)).toBeLessThan(14000);
    expect(restSpan(0)).toBe(4000);
    expect(restSpan(1)).toBe(10000);
    expect(drowseMs(0)).toBe(700);
    expect(drowseMs(1)).toBe(1200);
    expect(settleDelay(1)).toBe(2500);
    expect(stillnessWake(0, 0)).toEqual({ delay: 0, duration: 500 });
    expect(stillnessWake(1, 1)).toEqual({ delay: 300, duration: 800 });
  });

  it('puts the density cap, radii and times where the steering says', () => {
    expect(GAZE.nearPx).toBe(220);
    expect(GAZE.farPx).toBe(260);
    expect(GAZE.capShare).toBe(0.28);
    expect(GAZE.stillMs).toBe(2000);
    expect(GAZE.pryMs).toBe(700);
  });
});

describe('pryOpenness', () => {
  it('starts shut, ends at 0.85 and never goes above it', () => {
    expect(pryOpenness(0)).toBe(0);
    expect(pryOpenness(1)).toBe(0.85);
    expect(pryOpenness(5)).toBe(0.85);
    expect(pryOpenness(-1)).toBe(0);
    expect(pryOpenness(NaN)).toBe(0);
    for (let i = 0; i <= 100; i += 1) expect(pryOpenness(i / 100)).toBeLessThanOrEqual(0.85);
  });

  it('lurches and slips back twice on the way (reluctant, twitchy)', () => {
    let slips = 0;
    let prev = 0;
    let falling = false;
    for (let i = 1; i <= 700; i += 1) {
      const v = pryOpenness(i / 700);
      if (v < prev - 1e-9 && !falling) slips += 1;
      falling = v < prev - 1e-9;
      prev = v;
    }
    expect(slips).toBe(2);
  });
});
