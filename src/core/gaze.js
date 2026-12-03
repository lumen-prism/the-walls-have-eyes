// The gaze policy: when an eye may wake, when it must snap shut, how many may watch at once,
// and how a sleeping eye is pried open. Pure: distances, time and random numbers come from the caller.
// The numbers are the ones in `.kiro/steering/design.md` ("Haunting").

/** Every tunable of the haunt behaviour in one place. Distances in px, times in ms. */
export const GAZE = Object.freeze({
  /** An eye whose edge is nearer than this to the cursor snaps shut. */
  nearPx: 220,
  /** An eye whose edge is farther than this from the cursor may wake. */
  farPx: 260,
  /** Share of the eyes that may be awake at once outside stillness. */
  capShare: 0.28,
  /** Time an eye takes to snap shut. */
  snapMs: 140,
  /** No cursor movement for this long wakes every eye. */
  stillMs: 2000,
  /** Largest seeded delay before an eye joins the stillness wake. */
  stillJitterMs: 300,
  stillOpenMinMs: 500,
  stillOpenMaxMs: 800,
  attentionMinMs: 6000,
  attentionMaxMs: 14000,
  restMinMs: 4000,
  restMaxMs: 10000,
  drowseMinMs: 700,
  drowseMaxMs: 1200,
  /** Eyes beyond the density cap fall asleep within this long after the cursor moves again. */
  settleMaxMs: 2500,
  /** Length of the prying of a sleeping eye. */
  pryMs: 700,
  /** Openness of a pried (held) eye. */
  pryOpen: 0.85,
  /** Openness a keyboard-focused sleeping eye is parted to. */
  focusOpen: 0.6,
  /** Openness of every eye under reduced motion. */
  reducedOpen: 0.5,
  /** Lid progress above which an eye counts as watching (it may blink). */
  watchingW: 0.95,
  /** Blood fades in over this long, and out over the longer one. */
  bloodInMs: 300,
  bloodOutMs: 900
});

const clamp01 = (v) => Math.min(Math.max(Number.isFinite(v) ? v : 0, 0), 1);
const between = (min, max, u) => min + (max - min) * clamp01(u);

/**
 * Whether an eye is too near the cursor to keep its eyes open, with hysteresis: below 220 px the
 * answer is `near`, above 260 px it is `far`, and in between the previous answer stands, so an eye on
 * the edge does not flicker.
 * @param {number} edgeDistance Distance from the cursor to the eye's edge in px (infinite when the cursor is unknown).
 * @param {'near'|'far'} [previous] The zone the eye was in.
 * @returns {'near'|'far'}
 */
export function gazeZone(edgeDistance, previous = 'far') {
  if (Number.isNaN(edgeDistance)) return previous;
  if (edgeDistance < GAZE.nearPx) return 'near';
  if (edgeDistance > GAZE.farPx) return 'far';
  return previous === 'near' ? 'near' : 'far';
}

/**
 * How many eyes may be awake at once outside stillness: 28%, and at least one.
 * @param {number} count Number of eyes that can wake.
 * @returns {number} An integer from 0 to `count`.
 */
export function awakeCap(count) {
  const n = Math.max(0, Math.floor(Number.isFinite(count) ? count : 0));
  if (n === 0) return 0;
  return Math.min(n, Math.max(1, Math.floor(n * GAZE.capShare)));
}

/**
 * Which awake eyes keep watching when the room leaves stillness: the `cap` farthest from the cursor.
 * @param {number[]} distances Distance from the cursor to each awake eye.
 * @param {number} cap How many may stay.
 * @returns {number[]} Indices into `distances`, farthest first. Ties go to the lower index.
 */
export function keepers(distances, cap) {
  const k = Math.max(0, Math.floor(Number.isFinite(cap) ? cap : 0));
  return distances
    .map((d, i) => [Number.isNaN(d) ? -Infinity : d, i])
    .sort((a, b) => b[0] - a[0] || a[1] - b[1])
    .slice(0, k)
    .map((e) => e[1]);
}

/**
 * Inverse of `easeOutCubic`: the lid progress that gives a wanted openness.
 * @param {number} openness Wanted openness, clamped to [0, 1].
 * @returns {number} Progress in [0, 1].
 */
export function easeOutCubicInverse(openness) {
  return 1 - Math.cbrt(1 - clamp01(openness));
}

/**
 * How long an awake eye keeps watching before it drifts back to sleep.
 * @param {number} u A number in [0, 1) from a seeded generator.
 * @returns {number} 6000 to 14000 ms.
 */
export const attentionSpan = (u) => between(GAZE.attentionMinMs, GAZE.attentionMaxMs, u);

/**
 * How long a tired eye rests before it may wake again.
 * @param {number} u A number in [0, 1) from a seeded generator.
 * @returns {number} 4000 to 10000 ms.
 */
export const restSpan = (u) => between(GAZE.restMinMs, GAZE.restMaxMs, u);

/**
 * How long a drowsy eye takes to close slowly.
 * @param {number} u A number in [0, 1) from a seeded generator.
 * @returns {number} 700 to 1200 ms.
 */
export const drowseMs = (u) => between(GAZE.drowseMinMs, GAZE.drowseMaxMs, u);

/**
 * Timing of one eye in the stillness wake: it opens together with the others, only a beat apart.
 * @param {number} uDelay A number in [0, 1) from a seeded generator.
 * @param {number} uDuration A number in [0, 1) from a seeded generator.
 * @returns {{delay: number, duration: number}} Delay 0 to 300 ms, lid time 500 to 800 ms.
 */
export function stillnessWake(uDelay, uDuration) {
  return { delay: between(0, GAZE.stillJitterMs, uDelay), duration: between(GAZE.stillOpenMinMs, GAZE.stillOpenMaxMs, uDuration) };
}

/**
 * When an eye beyond the density cap falls asleep after the cursor moves again.
 * @param {number} u A number in [0, 1) from a seeded generator.
 * @returns {number} Delay in ms, 0 to 2500.
 */
export const settleDelay = (u) => between(0, GAZE.settleMaxMs, u);

// Lid openness while a sleeping eye is pried open: it lurches, slips back, lurches again.
const PRY_KEYS = [
  [0, 0], [0.16, 0.38], [0.28, 0.18], [0.5, 0.62], [0.63, 0.4], [0.86, GAZE.pryOpen], [1, GAZE.pryOpen]
];

/**
 * Lid openness while a sleeping eye is pried open. It rises in three tugs and slips back twice in between,
 * never goes above 0.85, and ends at 0.85.
 * @param {number} progress 0 to 1 over the 700 ms of the prying.
 * @returns {number} Openness in [0, 0.85].
 */
export function pryOpenness(progress) {
  const p = clamp01(progress);
  for (let i = 1; i < PRY_KEYS.length; i += 1) {
    const [t1, v1] = PRY_KEYS[i];
    if (p <= t1) {
      const [t0, v0] = PRY_KEYS[i - 1];
      const u = t1 === t0 ? 1 : (p - t0) / (t1 - t0);
      const e = u * u * (3 - 2 * u);
      return v0 + (v1 - v0) * e;
    }
  }
  return GAZE.pryOpen;
}
