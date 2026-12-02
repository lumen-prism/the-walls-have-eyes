// Small numeric helpers for eye motion. Pure: randomness and time come from the caller.

import { almondPoint } from './traits.js';

/** Furthest the iris and pupil may travel, as fractions of the eye radius (visual steering). */
export const PUPIL_MAX_X = 0.32;
export const PUPIL_MAX_Y = 0.18;
/** Pointer distance, in eye radii, at which the pupil reaches full travel. */
export const PUPIL_REACH = 3;
export const BLINK_MIN_MS = 3000;
export const BLINK_MAX_MS = 9000;

/**
 * Where the iris and pupil sit, relative to the eye center, when looking at a target.
 * The offset grows with the target's distance and is clamped to the ellipse
 * `(x / 0.32r)^2 + (y / 0.18r)^2 <= 1`, so a pupil never leaves its eye. The ellipse
 * belongs to the eye, so for a tilted eye the result is in the eye's own (rotated) axes.
 * @param {{x: number, y: number}} target Point to look at, in the same space as `center`.
 * @param {{x: number, y: number}} center Center of the eye.
 * @param {number} r Eye radius.
 * @param {number} [tiltDeg] The eye's rotation in degrees. The target direction is turned back by this much.
 * @returns {{x: number, y: number}} Offset from the center in the eye's own axes, in the same units as `r`.
 */
export function pupilOffset(target, center, r, tiltDeg = 0) {
  if (!(r > 0)) return { x: 0, y: 0 };
  let dx = target.x - center.x;
  let dy = target.y - center.y;
  if (tiltDeg && Number.isFinite(dx) && Number.isFinite(dy)) {
    const a = (-tiltDeg * Math.PI) / 180;
    const c = Math.cos(a);
    const sn = Math.sin(a);
    [dx, dy] = [dx * c - dy * sn, dx * sn + dy * c];
  }
  let tx = dx / (PUPIL_REACH * r);
  let ty = dy / (PUPIL_REACH * r);
  if (!Number.isFinite(tx) || !Number.isFinite(ty)) {
    if (Number.isNaN(tx) || Number.isNaN(ty)) return { x: 0, y: 0 };
    // An infinite distance means "as far as possible in that direction".
    tx = Number.isFinite(tx) ? tx : Math.sign(tx) * 1e300;
    ty = Number.isFinite(ty) ? ty : Math.sign(ty) * 1e300;
  }
  // Scale by the larger component first so squaring cannot overflow.
  const m = Math.max(Math.abs(tx), Math.abs(ty));
  if (m > 1) {
    tx /= m;
    ty /= m;
  }
  const mag = Math.hypot(tx, ty);
  if (mag > 1) {
    tx /= mag;
    ty /= mag;
  }
  return { x: tx * PUPIL_MAX_X * r, y: ty * PUPIL_MAX_Y * r };
}

/**
 * Milliseconds until an eye's next blink.
 * @param {number} rand A number in [0, 1) from a seeded generator.
 * @returns {number} A delay from 3000 up to, but not including, 9000 ms.
 */
export function nextBlinkDelay(rand) {
  const u = Math.min(Math.max(Number.isFinite(rand) ? rand : 0, 0), 1 - Number.EPSILON);
  return BLINK_MIN_MS + u * (BLINK_MAX_MS - BLINK_MIN_MS);
}

/**
 * Tells whether a blink is the occasional slow double blink (about 1 in 8).
 * @param {number} rand A number in [0, 1) from a seeded generator.
 * @returns {boolean}
 */
export function isDoubleBlink(rand) {
  return rand < 1 / 8;
}

/**
 * Ease-out cubic: fast start, gentle stop. No overshoot.
 * @param {number} t Progress, clamped to [0, 1].
 * @returns {number} Eased progress in [0, 1].
 */
export function easeOutCubic(t) {
  const u = 1 - Math.min(Math.max(t, 0), 1);
  return 1 - u * u * u;
}

/**
 * Linear interpolation.
 * @param {number} a Start value.
 * @param {number} b End value.
 * @param {number} t Amount, 0 gives `a` and 1 gives `b`.
 * @returns {number}
 */
export function lerp(a, b, t) {
  return a + (b - a) * t;
}

/** Control point heights of the almond when fully open (visual steering): upper -0.70, lower 0.55. */
export const UPPER_CP_OPEN = -0.7;
export const LOWER_CP_OPEN = 0.55;
/** Control point height of both lids when closed: they meet in one slightly curved seam. */
export const SEAM_CP = 0.1;
/** How far the soft lid rims extend beyond the almond edge when fully open, in eye radii. */
export const LID_THICKNESS = 0.2;
/** How far the lids extend past the corners of the eye when fully open, in eye radii. */
export const LID_OVERHANG = 0.07;

/** The default almond, used when an eye has no shape of its own. */
export const DEFAULT_SHAPE = Object.freeze({ upper: UPPER_CP_OPEN, lower: LOWER_CP_OPEN, skew: 0, lashes: Object.freeze([]) });

// Rounds to three decimals so the path strings stay short and stable.
const n = (v) => String(Math.round(v * 1000) / 1000 + 0);

/**
 * Path data for the lids of one eye, for an openness value. Coordinates are in
 * eye radii, with the eye centered at the origin and spanning x from -1 to 1.
 * One number drives everything: 1 is fully open, 0 is closed. When closed, the
 * almond and both lids have no area and only the seam curve (the almond outline) remains.
 * @param {number} openness Lid openness, clamped to [0, 1].
 * @param {{upper: number, lower: number, skew: number, lashes: object[]}} [shape] The eye's own almond
 *   (see `eyeTraits`). Defaults to the steering shape without lashes.
 * @returns {{almond: string, upperLid: string, lowerLid: string, lids: string, hair: string, extra: string, crease: string, lashes: string}}
 *   `almond` is the eye opening (also the clip shape), `upperLid` and `lowerLid` the soft rims,
 *   `lids` both rims in one path, `hair` the etched hairlines inside the sclera, `extra` the faint
 *   second lid line used by the "others" eye, `crease` the line above the upper lid and `lashes`
 *   the fine lashes (empty without `shape.lashes`).
 */
export function lidGeometry(openness, shape = DEFAULT_SHAPE) {
  const o = Math.min(Math.max(Number.isFinite(openness) ? openness : 0, 0), 1);
  const sk = shape.skew || 0;
  const uy = lerp(SEAM_CP, shape.upper, o);
  const ly = lerp(SEAM_CP, shape.lower, o);
  const t = (LID_THICKNESS * o) / 0.75;
  const ext = LID_OVERHANG * o;
  const x1 = n(-0.35 + sk);
  const x2 = n(0.35 + sk);
  const o1 = n(-0.38 + sk);
  const o2 = n(0.38 + sk);
  const upperEdge = `M-1 0C${x1} ${n(uy)} ${x2} ${n(uy)} 1 0`;
  const lowerEdge = `M-1 0C${x1} ${n(ly)} ${x2} ${n(ly)} 1 0`;
  const upperLid = `${upperEdge}L${n(1 + ext)} 0C${o2} ${n(uy - t)} ${o1} ${n(uy - t)} ${n(-1 - ext)} 0Z`;
  const lowerLid = `${lowerEdge}L${n(1 + ext)} 0C${o2} ${n(ly + t)} ${o1} ${n(ly + t)} ${n(-1 - ext)} 0Z`;
  const cy = uy - t * 1.9;
  let lashes = '';
  for (const lash of shape.lashes || []) {
    const p = almondPoint(lash.t, uy, sk);
    const len = Math.hypot(p.dx, p.dy) || 1;
    // Outward normal of the upper edge, pointing up.
    let nx = p.dy / len;
    let ny = -p.dx / len;
    if (ny > 0) {
      nx = -nx;
      ny = -ny;
    }
    const L = lash.length * o;
    const ex = p.x + nx * L + lash.lean * L + lash.bend * o;
    const ey = p.y + ny * L;
    lashes += `M${n(p.x)} ${n(p.y)}Q${n(p.x + nx * L * 0.5 + lash.bend * o)} ${n(p.y + ny * L * 0.55)} ${n(ex)} ${n(ey)}`;
  }
  return {
    almond: `M-1 0C${x1} ${n(uy)} ${x2} ${n(uy)} 1 0C${x2} ${n(ly)} ${x1} ${n(ly)} -1 0Z`,
    upperLid,
    lowerLid,
    lids: upperLid + lowerLid,
    hair:
      `M-0.86 0C-0.3 ${n(uy * 0.8)} 0.3 ${n(uy * 0.8)} 0.86 0` +
      `M-0.7 0C-0.25 ${n(uy * 0.58)} 0.25 ${n(uy * 0.58)} 0.7 0` +
      `M-0.8 0C-0.3 ${n(ly * 0.72)} 0.3 ${n(ly * 0.72)} 0.8 0`,
    extra: `M-1.02 0C-0.38 ${n(uy - 0.2 * o)} 0.38 ${n(uy - 0.2 * o)} 1.02 0`,
    crease: `M-0.9 0C${n(-0.3 + sk)} ${n(cy)} ${n(0.3 + sk)} ${n(cy)} 0.9 0`,
    lashes
  };
}

/** Share of the pupil's travel ellipse that the idle drift uses, so it stays well inside the eye. */
const DRIFT_SPAN = 0.7;

/**
 * Where the pupil rests while the cursor is still: a slow, smooth wander made of a few
 * sine waves. It always lies inside the travel ellipse.
 * @param {number} tMs Time in milliseconds.
 * @param {number} phase A per-eye offset, so eyes do not wander together.
 * @returns {{x: number, y: number}} Offset in eye radii (multiply by r for pixels).
 */
export function driftOffset(tMs, phase) {
  const x = (Math.sin(tMs * 0.00031 + phase) + 0.5 * Math.sin(tMs * 0.00071 + 2.3 * phase)) / 1.5;
  const y = (Math.sin(tMs * 0.00043 + 1.7 * phase) + 0.5 * Math.sin(tMs * 0.00089 + phase)) / 1.5;
  return { x: x * DRIFT_SPAN * PUPIL_MAX_X, y: y * DRIFT_SPAN * PUPIL_MAX_Y };
}

/**
 * When and how fast an eye opens. The start delay is random up to 2.5 s but leans
 * on size, so the biggest eyes tend to open last and the crowd builds. The lid
 * parts over 1.2 to 2.4 s.
 * @param {number} sizeRank 0 for the smallest eye, 1 for the biggest.
 * @param {number} randDelay A number in [0, 1) from a seeded generator.
 * @param {number} randDuration A number in [0, 1) from a seeded generator.
 * @returns {{delay: number, duration: number}} Milliseconds.
 */
export function openingTiming(sizeRank, randDelay, randDuration) {
  const clamp01 = (v) => Math.min(Math.max(Number.isFinite(v) ? v : 0, 0), 1);
  return {
    delay: 2500 * clamp01(0.6 * clamp01(sizeRank) + 0.4 * clamp01(randDelay)),
    duration: 1200 + 1200 * clamp01(randDuration)
  };
}

/**
 * Lid openness during one blink.
 * @param {number} progress Blink progress from 0 to 1.
 * @returns {number} 1 at the start and end, 0 at the middle, when the eye is shut.
 */
export function blinkOpenness(progress) {
  const p = Math.min(Math.max(progress, 0), 1);
  return 1 - Math.sin(Math.PI * p);
}

/**
 * Ease-in-out cubic: a slow start, a quick middle, a gentle stop. No overshoot.
 * @param {number} t Progress, clamped to [0, 1].
 * @returns {number} Eased progress in [0, 1].
 */
export function easeInOutCubic(t) {
  const p = Math.min(Math.max(t, 0), 1);
  return p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2;
}

/** Distance, in eye radii, at which a cursor starts to affect an eye, and where the effect is complete. */
export const NEAR_OUTER = 2;
export const NEAR_INNER = 1;

/**
 * How close the cursor is to an eye, as a smooth value: 0 at `2r` or farther, 1 at `r` or nearer.
 * Drives the constricting pupil and the slight widening.
 * @param {number} distance Distance from the eye center to the cursor, in pixels.
 * @param {number} r Eye radius in pixels.
 * @returns {number} A number in [0, 1].
 */
export function nearness(distance, r) {
  if (!(r > 0) || !Number.isFinite(distance)) return 0;
  const t = Math.min(Math.max((NEAR_OUTER - distance / r) / (NEAR_OUTER - NEAR_INNER), 0), 1);
  return t * t * (3 - 2 * t);
}

/** Length of the flinch when an eye is poked, in milliseconds. */
export const FLINCH_MS = 250;
/** Deepest squint of a flinch: the openness falls to this value. */
export const FLINCH_OPENNESS = 0.3;
/** Largest shudder, as a fraction of the eye radius. */
export const SHUDDER_MAX = 0.04;

/**
 * Squint depth during a flinch: a fast rise in the first 30%, then a gentle recovery.
 * @param {number} progress Flinch progress, 0 to 1.
 * @returns {number} 0 when relaxed, 1 at the deepest squint.
 */
export function flinchDepth(progress) {
  const p = Math.min(Math.max(Number.isFinite(progress) ? progress : 0, 0), 1);
  return p < 0.3 ? easeOutCubic(p / 0.3) : 1 - easeInOutCubic((p - 0.3) / 0.7);
}

/**
 * A tiny shudder that dies away, for a poke or for the last moment of closing.
 * @param {number} progress Progress from 0 to 1.
 * @returns {{x: number, y: number}} Offset in eye radii, at most 0.04 in each axis.
 */
export function shudder(progress) {
  const p = Math.min(Math.max(Number.isFinite(progress) ? progress : 0, 0), 1);
  const fade = 1 - p;
  return { x: SHUDDER_MAX * Math.sin(p * Math.PI * 7) * fade, y: SHUDDER_MAX * 0.6 * Math.sin(p * Math.PI * 9 + 1) * fade };
}

/** Speed of the close-all wave in pixels per millisecond, and its longest duration. */
export const WAVE_SPEED = 0.55;
export const WAVE_MAX_MS = 3600;
export const WAVE_JITTER_MS = 60;

/**
 * Delays for the close-all wave: each eye shuts after a delay that grows with its distance from the origin
 * (the counter bar), so the wave ripples across the room. The wave takes at most 3.6 s plus a little jitter;
 * when the room is wide, the speed rises so the order stays and the time stays capped.
 * @param {{cx: number, cy: number}[]} points Eye centers.
 * @param {{x: number, y: number}} origin Where the wave starts.
 * @param {() => number} rand A [0, 1) generator for the jitter of up to 60 ms.
 * @returns {number[]} One delay in milliseconds per point, in the same order.
 */
export function waveDelays(points, origin, rand) {
  const dist = points.map((p) => Math.hypot(p.cx - origin.x, p.cy - origin.y));
  const far = dist.reduce((m, d) => Math.max(m, d), 0);
  const perPx = far > 0 ? Math.min(1 / WAVE_SPEED, WAVE_MAX_MS / far) : 0;
  return dist.map((d) => d * perPx + rand() * WAVE_JITTER_MS);
}
