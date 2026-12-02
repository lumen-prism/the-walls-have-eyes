import { describe, it, expect } from 'vitest';
import { eyeTraits, almondPoint, TILT_MAX_DEG, SHAPE_VARIATION, FOLLOW_MIN, FOLLOW_MAX } from '../../src/core/traits.js';

const nums = (d) => (d.match(/-?\d+(\.\d+)?/g) || []).map(Number);

describe('eyeTraits', () => {
  it('gives the same traits for the same tracker, every time', () => {
    expect(eyeTraits('doubleclick.net')).toEqual(eyeTraits('doubleclick.net'));
  });

  it('gives different eyes to different trackers', () => {
    const ids = Array.from({ length: 60 }, (_, i) => `tracker-${i}.example`);
    const traits = ids.map(eyeTraits);
    expect(new Set(traits.map((t) => t.tilt)).size).toBe(60);
    expect(new Set(traits.map((t) => t.upper)).size).toBe(60);
    expect(new Set(traits.map((t) => t.veins)).size).toBe(60);
    expect(new Set(traits.map((t) => t.fibres.dark)).size).toBe(60);
  });

  it('keeps the tilt within -12 to 12 degrees, and uses most of that range over many eyes', () => {
    const tilts = Array.from({ length: 500 }, (_, i) => eyeTraits(`site-${i}.test`).tilt);
    expect(Math.max(...tilts)).toBeLessThanOrEqual(TILT_MAX_DEG);
    expect(Math.min(...tilts)).toBeGreaterThanOrEqual(-TILT_MAX_DEG);
    expect(Math.max(...tilts)).toBeGreaterThan(10);
    expect(Math.min(...tilts)).toBeLessThan(-10);
  });

  it('varies the almond by at most 15% around the steering shape', () => {
    for (let i = 0; i < 300; i += 1) {
      const t = eyeTraits(`s${i}`);
      expect(t.upper).toBeLessThanOrEqual(-0.7 * (1 - SHAPE_VARIATION) + 1e-12);
      expect(t.upper).toBeGreaterThanOrEqual(-0.7 * (1 + SHAPE_VARIATION) - 1e-12);
      expect(t.lower).toBeGreaterThanOrEqual(0.55 * (1 - SHAPE_VARIATION) - 1e-12);
      expect(t.lower).toBeLessThanOrEqual(0.55 * (1 + SHAPE_VARIATION) + 1e-12);
      expect(Math.abs(t.skew)).toBeLessThanOrEqual(0.12);
    }
  });

  it('gives each eye its own follow speed between 0.06 and 0.14', () => {
    for (let i = 0; i < 300; i += 1) {
      const t = eyeTraits(`s${i}`);
      expect(t.followLerp).toBeGreaterThanOrEqual(FOLLOW_MIN);
      expect(t.followLerp).toBeLessThanOrEqual(FOLLOW_MAX);
    }
  });

  it('keeps iris fibres between the pupil and the limbal ring', () => {
    const { fibres } = eyeTraits('x.test');
    for (const d of [fibres.dark, fibres.light]) {
      const v = nums(d);
      expect(v.length).toBeGreaterThan(40);
      for (let i = 0; i < v.length; i += 2) {
        const r = Math.hypot(v[i], v[i + 1]);
        expect(r).toBeGreaterThan(0.12);
        expect(r).toBeLessThanOrEqual(0.4);
      }
    }
  });

  it('draws veins near the corners and inside the eye, and lashes along the upper lid', () => {
    const t = eyeTraits('x.test');
    const v = nums(t.veins);
    for (let i = 0; i < v.length; i += 2) {
      expect(Math.abs(v[i])).toBeGreaterThan(0.25);
      expect(Math.abs(v[i])).toBeLessThanOrEqual(1);
    }
    expect(t.lashes.length).toBeGreaterThanOrEqual(6);
    expect(t.lashes.length).toBeLessThanOrEqual(9);
    for (const lash of t.lashes) {
      expect(lash.t).toBeGreaterThan(0.1);
      expect(lash.t).toBeLessThan(0.9);
    }
  });

  it('does not throw on odd ids', () => {
    for (const id of ['', 'others', '<img onerror=x>', '日本語.jp', 'a'.repeat(5000)]) {
      expect(() => eyeTraits(id)).not.toThrow();
    }
  });
});

describe('almondPoint', () => {
  it('starts at the left corner, ends at the right corner and peaks in the middle', () => {
    expect(almondPoint(0, -0.7, 0).x).toBe(-1);
    expect(almondPoint(0, -0.7, 0).y).toBeCloseTo(0, 12);
    expect(almondPoint(1, -0.7, 0).x).toBe(1);
    expect(almondPoint(1, -0.7, 0).y).toBeCloseTo(0, 12);
    expect(almondPoint(0.5, -0.7, 0).y).toBeCloseTo(-0.525, 10);
  });

  it('has a derivative that matches a finite difference', () => {
    const h = 1e-6;
    for (const t of [0.2, 0.5, 0.8]) {
      const a = almondPoint(t - h, -0.6, 0.1);
      const b = almondPoint(t + h, -0.6, 0.1);
      const p = almondPoint(t, -0.6, 0.1);
      expect(p.dx).toBeCloseTo((b.x - a.x) / (2 * h), 4);
      expect(p.dy).toBeCloseTo((b.y - a.y) / (2 * h), 4);
    }
  });
});
