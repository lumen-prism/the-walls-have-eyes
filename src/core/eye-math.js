// Small numeric helpers for eye motion. Pure: randomness and time come from the caller.

/** Furthest the pupil may travel, as fractions of the eye radius (visual steering). */
export const PUPIL_MAX_X = 0.22;
export const PUPIL_MAX_Y = 0.12;
/** Pointer distance, in eye radii, at which the pupil reaches full travel. */
export const PUPIL_REACH = 4;
export const BLINK_MIN_MS = 3000;
export const BLINK_MAX_MS = 9000;

/**
 * Where the pupil sits, relative to the eye center, when looking at a target.
 * The offset grows with the target's distance and is clamped to the ellipse
 * `(x / 0.22r)^2 + (y / 0.12r)^2 <= 1`, so a pupil never leaves its eye.
 * @param {{x: number, y: number}} target Point to look at.
 * @param {{x: number, y: number}} center Center of the eye.
 * @param {number} r Eye radius.
 * @returns {{x: number, y: number}} Offset from the center, in the same units as `r`.
 */
export function pupilOffset(target, center, r) {
  if (!(r > 0)) return { x: 0, y: 0 };
  let tx = (target.x - center.x) / (PUPIL_REACH * r);
  let ty = (target.y - center.y) / (PUPIL_REACH * r);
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
