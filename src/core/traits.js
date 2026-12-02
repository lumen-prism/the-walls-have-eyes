// What makes one eye different from the next. Everything here is derived from the tracker id
// through the seeded PRNG, so the same tracker always gets the same eye. Pure: no DOM, no clock.

import { mulberry32, hashString } from './prng.js';

/** Largest tilt of an eye, in degrees, either way. */
export const TILT_MAX_DEG = 12;
/** How far an eye's almond may differ from the default shape (a fraction, 0.15 is 15%). */
export const SHAPE_VARIATION = 0.15;
/** Slowest and fastest per-frame pupil follow lerp. */
export const FOLLOW_MIN = 0.06;
export const FOLLOW_MAX = 0.14;
/** Eyes with a radius at or above this (px) get veins and lashes. */
export const DETAIL_MIN_R = 34;

const IRIS_R = 0.4;

const n = (v) => String(Math.round(v * 1000) / 1000 + 0);
const spread = (rand, amount) => (rand() * 2 - 1) * amount;

/**
 * A point on a cubic curve from (-1, 0) to (1, 0) with control points (-0.35 + skew, cy) and (0.35 + skew, cy).
 * @param {number} t Position along the curve, 0 to 1.
 * @param {number} cy Height of both control points.
 * @param {number} skew Sideways shift of both control points.
 * @returns {{x: number, y: number, dx: number, dy: number}} The point and its derivative.
 */
export function almondPoint(t, cy, skew) {
  const u = 1 - t;
  const x1 = -0.35 + skew;
  const x2 = 0.35 + skew;
  const x = u * u * u * -1 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t;
  // Both control points share one height, so y = 3 u t cy and dy/dt = 3 cy (1 - 2t).
  const y = 3 * u * t * cy;
  const dx = 3 * u * u * (x1 + 1) + 6 * u * t * (x2 - x1) + 3 * t * t * (1 - x2);
  const dy = 3 * cy * (1 - 2 * t);
  return { x, y, dx, dy };
}

function lashSet(rand, skew) {
  const count = 6 + Math.floor(rand() * 4);
  const lashes = [];
  for (let i = 0; i < count; i += 1) {
    // Spread along the upper edge, away from the corners.
    const t = 0.14 + ((i + 0.5 + spread(rand, 0.3)) / count) * 0.72;
    const p = almondPoint(t, -0.7, skew);
    // `lean` tips a lash away from the middle of the eye.
    lashes.push({ t, length: 0.09 + rand() * 0.09, bend: spread(rand, 0.05), lean: p.x * 0.45 });
  }
  return lashes;
}

function veinPath(rand) {
  let d = '';
  for (const side of [-1, 1]) {
    const veins = 2 + Math.floor(rand() * 2);
    for (let i = 0; i < veins; i += 1) {
      const sx = side * (0.97 - rand() * 0.06);
      const sy = spread(rand, 0.07);
      const ex = side * (0.5 + rand() * 0.16);
      const ey = spread(rand, 0.3);
      const c1x = sx + (ex - sx) * 0.35;
      const c1y = sy + spread(rand, 0.1);
      const c2x = sx + (ex - sx) * 0.7;
      const c2y = ey + spread(rand, 0.1);
      d += `M${n(sx)} ${n(sy)}C${n(c1x)} ${n(c1y)} ${n(c2x)} ${n(c2y)} ${n(ex)} ${n(ey)}`;
      // A short branch off the middle of the vein.
      const bx = sx + (ex - sx) * 0.55;
      const by = (sy + ey) / 2 + spread(rand, 0.05);
      d += `M${n(bx)} ${n(by)}Q${n(bx + side * -0.05)} ${n(by + spread(rand, 0.12))} ${n(bx + side * -0.12)} ${n(by + spread(rand, 0.18))}`;
    }
  }
  return d;
}

function fibrePaths(rand, count) {
  let dark = '';
  let light = '';
  for (let i = 0; i < count; i += 1) {
    const a = ((i + spread(rand, 0.4)) / count) * Math.PI * 2;
    const r0 = 0.15 + rand() * 0.05;
    const r1 = IRIS_R * (0.68 + rand() * 0.28);
    const wobble = spread(rand, 0.06);
    const a1 = a + wobble;
    const seg = `M${n(Math.cos(a) * r0)} ${n(Math.sin(a) * r0)}L${n(Math.cos(a1) * r1)} ${n(Math.sin(a1) * r1)}`;
    if (i % 2 === 0) dark += seg;
    else light += seg;
  }
  return { dark, light };
}

/**
 * Everything that differs from eye to eye, from the tracker id.
 * @param {string} id Tracker id (its domain, or "others").
 * @returns {{
 *   tilt: number, upper: number, lower: number, skew: number, followLerp: number,
 *   veins: string, fibres: {dark: string, light: string}, lashes: object[]
 * }} `tilt` is in degrees within +-12. `upper` and `lower` are the open control point heights
 *   (default -0.70 and 0.55, each varied by up to 15%), `skew` shifts the peak sideways (at most 0.12).
 *   `followLerp` is the per-frame pupil lerp for this eye. `veins` and `fibres` are path data in
 *   eye radii; `lashes` are the upper-lid lashes (see `lidGeometry`).
 */
export function eyeTraits(id) {
  const rand = mulberry32(hashString(`eye:${String(id)}`));
  const tilt = spread(rand, TILT_MAX_DEG);
  const upper = -0.7 * (1 + spread(rand, SHAPE_VARIATION));
  const lower = 0.55 * (1 + spread(rand, SHAPE_VARIATION));
  const skew = spread(rand, 0.12);
  const followLerp = FOLLOW_MIN + rand() * (FOLLOW_MAX - FOLLOW_MIN);
  const veins = veinPath(rand);
  const fibres = fibrePaths(rand, 44);
  const lashes = lashSet(rand, skew);
  return { tilt, upper, lower, skew, followLerp, veins, fibres, lashes };
}
