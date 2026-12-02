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

/** Control point heights of the almond when fully open (visual steering): upper -0.70, lower 0.55. */
export const UPPER_CP_OPEN = -0.7;
export const LOWER_CP_OPEN = 0.55;
/** Control point height of both lids when closed: they meet in one slightly curved seam. */
export const SEAM_CP = 0.1;
/** How far the filled lids extend beyond the almond edge when fully open, in eye radii. */
export const LID_THICKNESS = 0.2;
/** How far the lids extend past the corners of the eye when fully open, in eye radii. */
export const LID_OVERHANG = 0.07;

// Rounds to three decimals so the path strings stay short and stable.
const n = (v) => String(Math.round(v * 1000) / 1000 + 0);

/**
 * Path data for the lids of one eye, for an openness value. Coordinates are in
 * eye radii, with the eye centered at the origin and spanning x from -1 to 1.
 * One number drives everything: 1 is fully open, 0 is closed. When closed, the
 * almond and both lids have no area and only the seam curve (the almond outline) remains.
 * @param {number} openness Lid openness, clamped to [0, 1].
 * @returns {{almond: string, lids: string, hair: string, extra: string}}
 *   `almond` is the eye opening (also the clip shape), `lids` the two filled lid
 *   bands, `hair` the etched hairlines inside the sclera, and `extra` the faint
 *   second lid line used by the "others" eye.
 */
export function lidGeometry(openness) {
  const o = Math.min(Math.max(Number.isFinite(openness) ? openness : 0, 0), 1);
  const uy = lerp(SEAM_CP, UPPER_CP_OPEN, o);
  const ly = lerp(SEAM_CP, LOWER_CP_OPEN, o);
  const t = (LID_THICKNESS * o) / 0.75;
  const ext = LID_OVERHANG * o;
  const upperEdge = `M-1 0C-0.35 ${n(uy)} 0.35 ${n(uy)} 1 0`;
  const lowerEdge = `M-1 0C-0.35 ${n(ly)} 0.35 ${n(ly)} 1 0`;
  return {
    almond: `M-1 0C-0.35 ${n(uy)} 0.35 ${n(uy)} 1 0C0.35 ${n(ly)} -0.35 ${n(ly)} -1 0Z`,
    lids:
      `${upperEdge}L${n(1 + ext)} 0C0.38 ${n(uy - t)} -0.38 ${n(uy - t)} ${n(-1 - ext)} 0Z` +
      `${lowerEdge}L${n(1 + ext)} 0C0.38 ${n(ly + t)} -0.38 ${n(ly + t)} ${n(-1 - ext)} 0Z`,
    hair:
      `M-0.86 0C-0.3 ${n(uy * 0.8)} 0.3 ${n(uy * 0.8)} 0.86 0` +
      `M-0.7 0C-0.25 ${n(uy * 0.58)} 0.25 ${n(uy * 0.58)} 0.7 0` +
      `M-0.8 0C-0.3 ${n(ly * 0.72)} 0.3 ${n(ly * 0.72)} 0.8 0`,
    extra: `M-1.02 0C-0.38 ${n(uy - 0.2 * o)} 0.38 ${n(uy - 0.2 * o)} 1.02 0`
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
