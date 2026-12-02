// Eye sizes and placement. Pure and seeded: the same inputs always give the same layout.

import { mulberry32 } from './prng.js';

export const RMIN = 18;
export const RMAX = 90;
export const NCAP = 300;
/** Distance kept between the viewport edge and any eye footprint. */
export const EDGE_INSET = 8;
const SCALE_STEP = 0.9;
const MAX_SHRINKS = 60;
const CANDIDATES = 48;
const EPS = 1e-6;

/**
 * Eye radius for a request count: RMIN + (RMAX - RMIN) * ln(1 + n) / ln(1 + NCAP),
 * with n clamped to [0, NCAP]. Strictly increasing up to NCAP, constant above.
 * @param {number} count Requests seen for the tracker.
 * @returns {number} Radius in pixels, from 18 to 90.
 */
export function radiusFor(count) {
  const n = Math.min(Math.max(Number.isFinite(count) ? count : 0, 0), NCAP);
  return RMIN + ((RMAX - RMIN) * Math.log(1 + n)) / Math.log(1 + NCAP);
}

/**
 * Footprint radius of an eye: room for the 12% hover widening plus a 6 px gap.
 * @param {number} r The eye radius.
 * @returns {number} 1.12 * r + 6.
 */
export function footprint(r) {
  return 1.12 * r + 6;
}

function rectDistance(cx, cy, rect) {
  const dx = Math.max(rect.x - cx, 0, cx - (rect.x + rect.width));
  const dy = Math.max(rect.y - cy, 0, cy - (rect.y + rect.height));
  return Math.hypot(dx, dy);
}

/**
 * Tries to place every item at one scale.
 * @returns {Map<number, {cx: number, cy: number}> | null} Centers by item index, or null if one item did not fit.
 */
function tryPlace(order, radii, box, viewport, reserved, rand) {
  const placed = [];
  const centers = new Map();
  const mx = viewport.width / 2;
  const my = viewport.height / 2;
  const half = Math.hypot(mx, my);

  const clearanceOf = (cx, cy, e) => {
    let clear = Infinity;
    for (const p of placed) {
      const gap = Math.hypot(cx - p.cx, cy - p.cy) - (e + p.e);
      if (gap < -EPS) return -Infinity;
      if (gap < clear) clear = gap;
    }
    return clear;
  };

  const valid = (cx, cy, e) => {
    if (reserved && rectDistance(cx, cy, reserved) < e + EPS) return -Infinity;
    return clearanceOf(cx, cy, e);
  };

  // Higher is better: far from the center (edges and corners), and snug against neighbours.
  const score = (cx, cy, clear) => {
    const farFromCenter = Math.hypot(cx - mx, cy - my) / half;
    const snug = Number.isFinite(clear) ? 1 - Math.min(clear, 60) / 60 : 0;
    return farFromCenter + 0.3 * snug;
  };

  for (const index of order) {
    const e = footprint(radii[index]);
    const minX = box.left + e;
    const maxX = box.right - e;
    const minY = box.top + e;
    const maxY = box.bottom - e;
    if (minX > maxX || minY > maxY) return null;

    let best = null;
    let bestScore = -Infinity;
    for (let k = 0; k < CANDIDATES; k += 1) {
      const cx = minX + rand() * (maxX - minX);
      const cy = minY + rand() * (maxY - minY);
      const clear = valid(cx, cy, e);
      if (clear === -Infinity) continue;
      const s = score(cx, cy, clear);
      if (s > bestScore) {
        bestScore = s;
        best = { cx, cy };
      }
    }

    if (!best) {
      // Sampling found nothing: scan a coarse grid so a free spot is never missed by luck.
      const step = Math.max(2, e / 2);
      for (let cy = minY; cy <= maxY + EPS; cy += step) {
        for (let cx = minX; cx <= maxX + EPS; cx += step) {
          const clear = valid(cx, cy, e);
          if (clear === -Infinity) continue;
          const s = score(cx, cy, clear);
          if (s > bestScore) {
            bestScore = s;
            best = { cx, cy };
          }
        }
      }
    }

    if (!best) return null;
    placed.push({ cx: best.cx, cy: best.cy, e });
    centers.set(index, best);
  }
  return centers;
}

const PACKING_DENSITY = 0.72;

function initialScale(base, box, reserved) {
  let free = Math.max(0, box.right - box.left) * Math.max(0, box.bottom - box.top);
  if (reserved) {
    const w = Math.max(0, Math.min(box.right, reserved.x + reserved.width) - Math.max(box.left, reserved.x));
    const h = Math.max(0, Math.min(box.bottom, reserved.y + reserved.height) - Math.max(box.top, reserved.y));
    free -= w * h;
  }
  const want = (s) => base.reduce((sum, r) => sum + Math.PI * footprint(r * s) ** 2, 0);
  if (want(1) <= PACKING_DENSITY * free) return 1;
  let scale = 1;
  for (let i = 0; i < MAX_SHRINKS && want(scale) > PACKING_DENSITY * free; i += 1) scale *= SCALE_STEP;
  return scale;
}

/**
 * Places eyes so that no footprint circle overlaps another, all lie inside the
 * viewport (inset by 8 px) and none touches the reserved rectangle. Larger eyes
 * are placed first and prefer the edges. When the eyes do not fit, one global
 * scale shrinks them all together, so their order by size is preserved.
 * @param {{id: string, count: number}[]} items Eyes to place.
 * @param {{width: number, height: number}} viewport Viewport size in pixels.
 * @param {{x: number, y: number, width: number, height: number} | null} reserved Rectangle to keep clear (the counter bar).
 * @param {number} seed Seed for the placement choices.
 * @returns {{eyes: {id: string, cx: number, cy: number, r: number}[], scale: number, dropped: number}}
 *   Eyes in input order. `dropped` counts items that could not be placed even at the
 *   smallest scale (only possible in an absurdly small free area); it is 0 otherwise.
 */
export function layoutEyes(items, viewport, reserved, seed) {
  if (!items || items.length === 0) return { eyes: [], scale: 1, dropped: 0 };
  const box = {
    left: EDGE_INSET,
    top: EDGE_INSET,
    right: viewport.width - EDGE_INSET,
    bottom: viewport.height - EDGE_INSET
  };
  const base = items.map((it) => radiusFor(it.count));
  // Largest first, ties by input position, so the order never depends on sort stability.
  const order = items.map((_, i) => i).sort((a, b) => base[b] - base[a] || a - b);

  // Start from a scale the free area can plausibly hold, so most failed attempts are skipped.
  let scale = initialScale(base, box, reserved);
  for (let attempt = 0; attempt <= MAX_SHRINKS; attempt += 1) {
    const radii = base.map((r) => r * scale);
    const centers = tryPlace(order, radii, box, viewport, reserved, mulberry32(seed));
    if (centers) {
      const eyes = items.map((it, i) => ({ id: it.id, cx: centers.get(i).cx, cy: centers.get(i).cy, r: radii[i] }));
      return { eyes, scale, dropped: 0 };
    }
    scale *= SCALE_STEP;
  }

  // Last resort: keep the eyes that fit at the final scale, largest first.
  const radii = base.map((r) => r * scale);
  const kept = [];
  const rand = mulberry32(seed);
  for (const index of order) {
    const centers = tryPlace([...kept, index], radii, box, viewport, reserved, mulberry32(seed));
    if (centers) kept.push(index);
  }
  const centers = kept.length ? tryPlace(kept, radii, box, viewport, reserved, rand) : new Map();
  const eyes = items
    .map((it, i) => (centers.has(i) ? { id: it.id, cx: centers.get(i).cx, cy: centers.get(i).cy, r: radii[i] } : null))
    .filter(Boolean);
  return { eyes, scale, dropped: items.length - eyes.length };
}

/**
 * Places a card next to an eye so it never leaves the viewport. It tries the right of
 * the eye, then the left, then below, then above. When none of those fit without
 * leaving the screen, it is pushed back inside. A card taller than the viewport sits
 * at the top margin.
 * @param {{cx: number, cy: number, r: number}} eye Eye center and radius.
 * @param {{width: number, height: number}} size Measured size of the card.
 * @param {{width: number, height: number}} viewport Viewport size.
 * @param {{margin?: number, gap?: number}} [options] Distance to the viewport edge and to the eye.
 * @returns {{x: number, y: number, side: 'right'|'left'|'below'|'above'|'inside'}} Top-left corner of the card.
 *   `inside` is the last resort for a card that fits nowhere beside the eye: it covers the eye.
 */
export function placeLabel(eye, size, viewport, options = {}) {
  const margin = options.margin ?? EDGE_INSET;
  const gap = options.gap ?? 10;
  const e = footprint(eye.r);
  const maxX = Math.max(margin, viewport.width - margin - size.width);
  const maxY = Math.max(margin, viewport.height - margin - size.height);
  const clampX = (x) => Math.min(Math.max(x, margin), maxX);
  const clampY = (y) => Math.min(Math.max(y, margin), maxY);

  const right = eye.cx + e + gap;
  if (right + size.width <= viewport.width - margin) return { x: right, y: clampY(eye.cy - size.height / 2), side: 'right' };
  const left = eye.cx - e - gap - size.width;
  if (left >= margin) return { x: left, y: clampY(eye.cy - size.height / 2), side: 'left' };
  const below = eye.cy + e + gap;
  if (below + size.height <= viewport.height - margin) return { x: clampX(eye.cx - size.width / 2), y: below, side: 'below' };
  const above = eye.cy - e - gap - size.height;
  if (above >= margin) return { x: clampX(eye.cx - size.width / 2), y: above, side: 'above' };
  return { x: clampX(eye.cx - size.width / 2), y: clampY(eye.cy - size.height / 2), side: 'inside' };
}
