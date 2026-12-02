import { describe, it, expect } from 'vitest';
import { pupilOffset, nextBlinkDelay, isDoubleBlink, easeOutCubic, easeInOutCubic, lerp, lidGeometry, driftOffset, openingTiming, blinkOpenness, nearness, flinchDepth, shudder, waveDelays, FLINCH_MS, WAVE_MAX_MS, WAVE_JITTER_MS } from '../../src/core/eye-math.js';

const origin = { x: 0, y: 0 };

describe('pupilOffset', () => {
  it('is centered when the target is at the center', () => {
    expect(pupilOffset(origin, origin, 50)).toEqual({ x: 0, y: 0 });
  });

  it('reaches the horizontal limit 0.32r far to the right', () => {
    const o = pupilOffset({ x: 10000, y: 0 }, origin, 50);
    expect(o.x).toBeCloseTo(16, 10);
    expect(o.y).toBeCloseTo(0, 10);
  });

  it('reaches the vertical limit 0.18r far below, and above', () => {
    expect(pupilOffset({ x: 0, y: 10000 }, origin, 50).y).toBeCloseTo(9, 10);
    expect(pupilOffset({ x: 0, y: -10000 }, origin, 50).y).toBeCloseTo(-9, 10);
  });

  it('moves in proportion for a near target', () => {
    // Target 75 px right of a 50 px eye: 75 / (3 * 50) = 0.5 of full travel.
    expect(pupilOffset({ x: 75, y: 0 }, origin, 50).x).toBeCloseTo(8, 10);
  });

  it('follows a diagonal target without leaving the ellipse', () => {
    const o = pupilOffset({ x: 10000, y: 10000 }, origin, 50);
    expect((o.x / 16) ** 2 + (o.y / 9) ** 2).toBeCloseTo(1, 9);
    expect(o.x).toBeGreaterThan(0);
    expect(o.y).toBeGreaterThan(0);
  });

  it('uses the eye center, not the origin', () => {
    const o = pupilOffset({ x: 300, y: 200 }, { x: 300, y: 200 }, 40);
    expect(o).toEqual({ x: 0, y: 0 });
  });

  it('returns zero for NaN targets and non-positive radii', () => {
    expect(pupilOffset({ x: NaN, y: 3 }, origin, 50)).toEqual({ x: 0, y: 0 });
    expect(pupilOffset({ x: 3, y: 3 }, origin, 0)).toEqual({ x: 0, y: 0 });
    expect(pupilOffset({ x: 3, y: 3 }, origin, -4)).toEqual({ x: 0, y: 0 });
  });

  it('handles infinite targets', () => {
    const o = pupilOffset({ x: Infinity, y: -Infinity }, origin, 50);
    expect((o.x / 16) ** 2 + (o.y / 9) ** 2).toBeLessThanOrEqual(1 + 1e-9);
    expect(o.x).toBeGreaterThan(0);
    expect(o.y).toBeLessThan(0);
  });
});

describe('nextBlinkDelay', () => {
  it('maps [0, 1) onto 3000 to 9000 ms', () => {
    expect(nextBlinkDelay(0)).toBe(3000);
    expect(nextBlinkDelay(0.5)).toBe(6000);
    expect(nextBlinkDelay(0.999999)).toBeLessThan(9000);
    expect(nextBlinkDelay(0.999999)).toBeGreaterThan(8999);
  });

  it('clamps bad input', () => {
    expect(nextBlinkDelay(-1)).toBe(3000);
    expect(nextBlinkDelay(NaN)).toBe(3000);
    expect(nextBlinkDelay(5)).toBeLessThanOrEqual(9000);
  });
});

describe('isDoubleBlink', () => {
  it('is true for about 1 in 8', () => {
    expect(isDoubleBlink(0)).toBe(true);
    expect(isDoubleBlink(0.124)).toBe(true);
    expect(isDoubleBlink(0.125)).toBe(false);
    expect(isDoubleBlink(0.9)).toBe(false);
  });
});

describe('easeOutCubic and lerp', () => {
  it('has fixed endpoints and midpoint', () => {
    expect(easeOutCubic(0)).toBe(0);
    expect(easeOutCubic(1)).toBe(1);
    expect(easeOutCubic(0.5)).toBeCloseTo(0.875, 12);
  });

  it('clamps outside [0, 1]', () => {
    expect(easeOutCubic(-3)).toBe(0);
    expect(easeOutCubic(7)).toBe(1);
  });

  it('interpolates', () => {
    expect(lerp(10, 20, 0)).toBe(10);
    expect(lerp(10, 20, 1)).toBe(20);
    expect(lerp(10, 20, 0.12)).toBeCloseTo(11.2, 12);
    expect(lerp(5, -5, 0.5)).toBe(0);
  });
});

describe('lidGeometry', () => {
  it('draws the almond of the visual steering when fully open', () => {
    expect(lidGeometry(1).almond).toBe('M-1 0C-0.35 -0.7 0.35 -0.7 1 0C0.35 0.55 -0.35 0.55 -1 0Z');
  });

  it('closes to one seam: upper and lower edges coincide', () => {
    const closed = lidGeometry(0);
    expect(closed.almond).toBe('M-1 0C-0.35 0.1 0.35 0.1 1 0C0.35 0.1 -0.35 0.1 -1 0Z');
    // The lid bands collapse onto the seam (no thickness, no overhang).
    expect(closed.lids).toContain('L1 0C0.38 0.1 -0.38 0.1 -1 0Z');
  });

  it('is halfway between seam and open at 0.5', () => {
    expect(lidGeometry(0.5).almond).toBe('M-1 0C-0.35 -0.3 0.35 -0.3 1 0C0.35 0.325 -0.35 0.325 -1 0Z');
  });

  it('puts the lid bands outside the almond by the lid thickness when open', () => {
    // Outer control height = inner control height - thickness / 0.75.
    expect(lidGeometry(1).lids).toContain('L1.07 0C0.38 -0.967 -0.38 -0.967 -1.07 0Z');
  });

  it('adds the faint second line for the others eye above the upper lid', () => {
    expect(lidGeometry(1).extra).toBe('M-1.02 0C-0.38 -0.9 0.38 -0.9 1.02 0');
  });

  it('clamps openness and treats non-numbers as closed', () => {
    expect(lidGeometry(5)).toEqual(lidGeometry(1));
    expect(lidGeometry(-1)).toEqual(lidGeometry(0));
    expect(lidGeometry(NaN)).toEqual(lidGeometry(0));
  });

  it('never prints negative zero', () => {
    expect(JSON.stringify(lidGeometry(0))).not.toContain('-0 ');
  });
});

describe('driftOffset', () => {
  it('gives fixed values for fixed inputs', () => {
    const d = driftOffset(1000, 0);
    expect(d.x).toBeCloseTo(((Math.sin(0.31) + 0.5 * Math.sin(0.71)) / 1.5) * 0.7 * 0.32, 12);
    expect(d.y).toBeCloseTo(((Math.sin(0.43) + 0.5 * Math.sin(0.89)) / 1.5) * 0.7 * 0.18, 12);
  });

  it('moves slowly: a tenth of a second changes it by a tiny amount', () => {
    const a = driftOffset(5000, 1);
    const b = driftOffset(5100, 1);
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(0.002);
  });

  it('differs between eyes with different phases', () => {
    expect(driftOffset(5000, 0)).not.toEqual(driftOffset(5000, 2));
  });
});

describe('openingTiming', () => {
  it('stays within 0 to 2.5 s of delay and 1.2 to 2.4 s of duration', () => {
    expect(openingTiming(0, 0, 0)).toEqual({ delay: 0, duration: 1200 });
    expect(openingTiming(1, 1, 1)).toEqual({ delay: 2500, duration: 2400 });
    expect(openingTiming(0.5, 0.5, 0.5)).toEqual({ delay: 1250, duration: 1800 });
  });

  it('makes the biggest eyes open later, for the same dice roll', () => {
    expect(openingTiming(1, 0.3, 0).delay).toBeGreaterThan(openingTiming(0, 0.3, 0).delay);
  });

  it('clamps bad input', () => {
    expect(openingTiming(NaN, -1, 7)).toEqual({ delay: 0, duration: 2400 });
  });
});

describe('blinkOpenness', () => {
  it('is open at the ends and shut in the middle', () => {
    expect(blinkOpenness(0)).toBe(1);
    expect(blinkOpenness(1)).toBeCloseTo(0 + 1, 10);
    expect(blinkOpenness(0.5)).toBeCloseTo(0, 12);
    expect(blinkOpenness(0.25)).toBeCloseTo(1 - Math.SQRT1_2, 12);
  });
});

describe('pupilOffset for a tilted eye', () => {
  it('turns the target back by the tilt, so the offset is in the eye\'s own axes', () => {
    // An eye tilted clockwise by 10 degrees sees a target straight to the right above its own horizontal axis.
    const o = pupilOffset({ x: 10000, y: 0 }, origin, 50, 10);
    expect(o.y).toBeLessThan(0);
    expect((o.x / 16) ** 2 + (o.y / 9) ** 2).toBeCloseTo(1, 9);
  });

  it('gives the same result as no tilt when the tilt is zero', () => {
    expect(pupilOffset({ x: 30, y: 40 }, origin, 50, 0)).toEqual(pupilOffset({ x: 30, y: 40 }, origin, 50));
  });

  it('a target along the tilted axis lies on the local x axis', () => {
    const a = (12 * Math.PI) / 180;
    const o = pupilOffset({ x: 20 * Math.cos(a), y: 20 * Math.sin(a) }, origin, 50, 12);
    expect(o.y).toBeCloseTo(0, 9);
    expect(o.x).toBeGreaterThan(0);
  });
});

describe('lidGeometry with an eye shape', () => {
  const shape = { upper: -0.8, lower: 0.5, skew: 0.1, lashes: [{ t: 0.5, length: 0.12, bend: 0.02, lean: 0 }] };

  it('uses the eye\'s own control points', () => {
    expect(lidGeometry(1, shape).almond).toBe('M-1 0C-0.25 -0.8 0.45 -0.8 1 0C0.45 0.5 -0.25 0.5 -1 0Z');
  });

  it('draws no lashes without a shape, and one lash per entry with one', () => {
    expect(lidGeometry(1).lashes).toBe('');
    expect(lidGeometry(1, shape).lashes.match(/M/g)).toHaveLength(1);
  });

  it('shortens the lashes to nothing when the eye closes', () => {
    const closed = lidGeometry(0, shape).lashes;
    const v = (closed.match(/-?\d+(\.\d+)?/g) || []).map(Number);
    // Base and tip of the lash are the same point.
    expect(v[0]).toBeCloseTo(v[4], 2);
    expect(v[1]).toBeCloseTo(v[5], 2);
  });

  it('keeps the crease above the upper lid while open', () => {
    const v = (lidGeometry(1, shape).crease.match(/-?\d+(\.\d+)?/g) || []).map(Number);
    expect(v[3]).toBeLessThan(-0.8);
  });
});

describe('easeInOutCubic', () => {
  it('is 0 at 0, 1 at 1, 0.5 in the middle and never overshoots', () => {
    expect(easeInOutCubic(0)).toBe(0);
    expect(easeInOutCubic(1)).toBe(1);
    expect(easeInOutCubic(0.5)).toBe(0.5);
    for (let t = 0; t <= 1; t += 0.01) {
      expect(easeInOutCubic(t)).toBeGreaterThanOrEqual(0);
      expect(easeInOutCubic(t)).toBeLessThanOrEqual(1);
    }
  });
});

describe('nearness', () => {
  it('is 0 at 2r or farther, 1 at r or nearer, and smooth in between', () => {
    expect(nearness(200, 50)).toBe(0);
    expect(nearness(100, 50)).toBe(0);
    expect(nearness(50, 50)).toBe(1);
    expect(nearness(0, 50)).toBe(1);
    expect(nearness(75, 50)).toBeCloseTo(0.5, 10);
    expect(nearness(60, 50)).toBeGreaterThan(nearness(90, 50));
  });

  it('is 0 for odd input', () => {
    expect(nearness(NaN, 50)).toBe(0);
    expect(nearness(10, 0)).toBe(0);
    expect(nearness(Infinity, 50)).toBe(0);
  });
});

describe('flinch and shudder', () => {
  it('squints quickly, then recovers over the rest of the 250 ms', () => {
    expect(FLINCH_MS).toBe(250);
    expect(flinchDepth(0)).toBe(0);
    expect(flinchDepth(0.3)).toBeCloseTo(1, 10);
    expect(flinchDepth(1)).toBeCloseTo(0, 10);
    expect(flinchDepth(0.15)).toBeGreaterThan(0.8);
    expect(flinchDepth(0.65)).toBeGreaterThan(0.3);
  });

  it('shudders by at most 4% of the radius and dies away', () => {
    for (let p = 0; p <= 1; p += 0.01) {
      const s = shudder(p);
      expect(Math.abs(s.x)).toBeLessThanOrEqual(0.04 + 1e-12);
      expect(Math.abs(s.y)).toBeLessThanOrEqual(0.04 + 1e-12);
    }
    expect(shudder(1)).toEqual({ x: expect.closeTo(0, 10), y: expect.closeTo(0, 10) });
    expect(shudder(0).x).toBeCloseTo(0, 10);
  });
});

describe('waveDelays', () => {
  const points = [{ cx: 100, cy: 0 }, { cx: 400, cy: 0 }, { cx: 0, cy: 0 }, { cx: 900, cy: 0 }];

  it('orders the delays by distance from the origin', () => {
    const d = waveDelays(points, { x: 0, y: 0 }, () => 0);
    expect(d[2]).toBe(0);
    expect(d[0]).toBeLessThan(d[1]);
    expect(d[1]).toBeLessThan(d[3]);
  });

  it('travels at about 0.55 px per ms in a small room', () => {
    const d = waveDelays(points, { x: 0, y: 0 }, () => 0);
    expect(d[1]).toBeCloseTo(400 / 0.55, 6);
  });

  it('never takes longer than 3.6 s plus the jitter, and keeps the order in a huge room', () => {
    const far = [{ cx: 1000, cy: 0 }, { cx: 20000, cy: 0 }, { cx: 40000, cy: 0 }];
    const d = waveDelays(far, { x: 0, y: 0 }, () => 0.999);
    expect(Math.max(...d)).toBeLessThanOrEqual(WAVE_MAX_MS + WAVE_JITTER_MS);
    expect(d[0]).toBeLessThan(d[1]);
    expect(d[1]).toBeLessThan(d[2]);
  });

  it('handles no points and a single point on the origin', () => {
    expect(waveDelays([], { x: 0, y: 0 }, () => 0)).toEqual([]);
    expect(waveDelays([{ cx: 5, cy: 5 }], { x: 5, y: 5 }, () => 0)).toEqual([0]);
  });
});
