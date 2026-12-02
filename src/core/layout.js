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
  return hyp(dx, dy);
}

/** Half-axes of the calm middle, as fractions of the viewport (an ellipse of 40% by 36%). */
export const CALM_RX = 0.2;
export const CALM_RY = 0.18;

const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);

// Math.hypot is several times slower than this in V8 and the layout calls it in its hot loops.
const hyp = (x, y) => Math.sqrt(x * x + y * y);

/**
 * Where the groups of eyes gather: along the edges (more often near corners), in the gutters
 * beside the page's main content when there is room, never in the calm middle or on the bar.
 * Each anchor has a weight (how many eyes it attracts) and a spread (how loose its group is).
 * @returns {{x: number, y: number, weight: number, sigma: number}[]}
 */
function clusterAnchors(count, viewport, reserved, content, rand) {
  const { width: w, height: h } = viewport;
  const cx = w / 2;
  const cy = h / 2;
  const anchors = [];
  const minGap = 0.16 * Math.min(w, h);
  const calm = (x, y) => ((x - cx) / (CALM_RX * w)) ** 2 + ((y - cy) / (CALM_RY * h)) ** 2 < 1.2;
  // Gutters: the free strips beside the content column. Only when the column leaves room on a side.
  const gutters = [];
  if (content && content.width > 0.2 * w && content.height > 0.2 * h) {
    if (content.x > 120) gutters.push({ x: content.x / 2, side: 'left' });
    if (w - (content.x + content.width) > 120) gutters.push({ x: (w + content.x + content.width) / 2, side: 'right' });
  }
  for (let k = 0; k < count; k += 1) {
    let best = null;
    for (let attempt = 0; attempt < 24; attempt += 1) {
      let x;
      let y;
      if (gutters.length > 0 && rand() < 0.35) {
        const g = gutters[Math.floor(rand() * gutters.length)];
        x = g.x + (rand() - 0.5) * 60;
        y = 0.1 * h + rand() * 0.8 * h;
      } else {
        const side = rand();
        // Positions along an edge lean toward the corners.
        const along = (span) => (rand() < 0.4 ? (rand() < 0.5 ? 0.05 + 0.1 * rand() : 0.95 - 0.1 * rand()) : rand()) * span;
        const depth = (span) => (0.04 + 0.2 * rand() ** 1.6) * span;
        if (side < 0.3) { x = along(w); y = depth(h); }
        else if (side < 0.55) { x = along(w); y = h - depth(h); }
        else if (side < 0.78) { x = depth(w); y = along(h); }
        else { x = w - depth(w); y = along(h); }
      }
      x = clamp(x, EDGE_INSET, w - EDGE_INSET);
      y = clamp(y, EDGE_INSET, h - EDGE_INSET);
      if (calm(x, y)) continue;
      if (reserved && rectDistance(x, y, reserved) < 30) continue;
      const near = anchors.reduce((m, a) => Math.min(m, hyp(a.x - x, a.y - y)), Infinity);
      if (!best || near > best.near) best = { x, y, near };
      if (near >= minGap) break;
    }
    if (!best) best = { x: EDGE_INSET + rand() * (w - 2 * EDGE_INSET), y: EDGE_INSET, near: 0 };
    anchors.push({ x: best.x, y: best.y, weight: 0.15 + 2.5 * rand() ** 2, sigma: 35 + 80 * rand() });
  }
  return anchors;
}

/**
 * A few quiet patches between the groups, so the groups read as groups: spots far from every
 * anchor, outside the calm middle.
 */
function quietPatches(count, anchors, viewport, rand) {
  const { width: w, height: h } = viewport;
  const radius = 0.16 * Math.min(w, h);
  const patches = [];
  const calm = (x, y) => ((x - w / 2) / (CALM_RX * w)) ** 2 + ((y - h / 2) / (CALM_RY * h)) ** 2 < 1;
  for (let k = 0; k < count; k += 1) {
    let best = null;
    for (let attempt = 0; attempt < 16; attempt += 1) {
      const x = EDGE_INSET + rand() * (w - 2 * EDGE_INSET);
      const y = EDGE_INSET + rand() * (h - 2 * EDGE_INSET);
      if (calm(x, y)) continue;
      const far = Math.min(
        ...anchors.map((a) => hyp(a.x - x, a.y - y)),
        ...patches.map((p) => 1.5 * hyp(p.x - x, p.y - y))
      );
      if (!best || far > best.far) best = { x, y, far };
    }
    if (best) patches.push({ x: best.x, y: best.y, radius });
  }
  return patches;
}

// Normal sample from two uniform ones (Box-Muller), so groups have a dense core and loose edges.
function gaussian(rand) {
  const u = Math.max(rand(), 1e-9);
  const v = rand();
  const m = Math.sqrt(-2 * Math.log(u));
  return [m * Math.cos(2 * Math.PI * v), m * Math.sin(2 * Math.PI * v)];
}

/**
 * Tries to place every item at one scale.
 * @returns {Map<number, {cx: number, cy: number}> | null} Centers by item index, or null if one item did not fit.
 */
function tryPlace(order, radii, box, viewport, reserved, content, rand) {
  const placed = [];
  const centers = new Map();
  const mx = viewport.width / 2;
  const my = viewport.height / 2;
  const anchors = clusterAnchors(clamp(Math.round(order.length / 10), 3, 8), viewport, reserved, content, rand);
  // Only with enough eyes to make groups worth separating.
  const patches = order.length >= 14 ? quietPatches(clamp(Math.round(order.length / 12), 1, 5), anchors, viewport, rand) : [];
  const totalWeight = anchors.reduce((sum, a) => sum + a.weight, 0);
  const pickAnchor = () => {
    let t = rand() * totalWeight;
    for (const a of anchors) {
      t -= a.weight;
      if (t <= 0) return a;
    }
    return anchors[anchors.length - 1];
  };

  const clearanceOf = (cx, cy, e) => {
    // Hot loop (the coarse grid scan calls it thousands of times): squared distances reject an
    // overlap without a square root, and Math.sqrt is much cheaper than Math.hypot.
    let clear = Infinity;
    for (let i = 0; i < placed.length; i += 1) {
      const p = placed[i];
      const dx = cx - p.cx;
      const dy = cy - p.cy;
      const reach = e + p.e;
      const sum = dx * dx + dy * dy;
      const limit = reach - EPS;
      if (limit > 0 && sum < limit * limit) return -Infinity;
      const gap = Math.sqrt(sum) - reach;
      if (gap < clear) clear = gap;
    }
    return clear;
  };

  const valid = (cx, cy, e) => {
    if (reserved && rectDistance(cx, cy, reserved) < e + EPS) return -Infinity;
    return clearanceOf(cx, cy, e);
  };

  // Higher is better: near the group's anchor, snug against a neighbour, out of the calm middle.
  const score = (cx, cy, clear, anchor) => {
    const toAnchor = hyp(cx - anchor.x, cy - anchor.y) / anchor.sigma;
    const snug = Number.isFinite(clear) ? 1 - Math.min(clear, 60) / 60 : 0;
    const q = ((cx - mx) / (CALM_RX * viewport.width)) ** 2 + ((cy - my) / (CALM_RY * viewport.height)) ** 2;
    const calmPenalty = q < 1 ? 4 * (1 - Math.sqrt(q)) + 1 : 0;
    let quiet = 0;
    for (const p of patches) {
      const d = hyp(cx - p.x, cy - p.y);
      if (d < p.radius) quiet += 2.5 * (1 - d / p.radius);
    }
    return -toAnchor + 0.6 * snug - calmPenalty - quiet;
  };

  for (const index of order) {
    const e = footprint(radii[index]);
    const minX = box.left + e;
    const maxX = box.right - e;
    const minY = box.top + e;
    const maxY = box.bottom - e;
    if (minX > maxX || minY > maxY) return null;
    // A few loners drift away from every group.
    const loner = rand() < 0.1;
    let anchor = pickAnchor();
    if (loner) {
      // A loner sits on its own, somewhere outside the calm middle.
      for (let tries = 0; tries < 12; tries += 1) {
        const x = minX + rand() * (maxX - minX);
        const y = minY + rand() * (maxY - minY);
        const q = ((x - mx) / (CALM_RX * viewport.width)) ** 2 + ((y - my) / (CALM_RY * viewport.height)) ** 2;
        anchor = { x, y, sigma: 70 };
        if (q >= 1) break;
      }
    }

    let best = null;
    let bestScore = -Infinity;
    for (let k = 0; k < CANDIDATES; k += 1) {
      const [gx, gy] = gaussian(rand);
      // Bigger eyes need a looser group around them, so the spread grows with the footprint.
      const cx = clamp(anchor.x + gx * (anchor.sigma + e), minX, maxX);
      const cy = clamp(anchor.y + gy * (anchor.sigma + e), minY, maxY);
      const clear = valid(cx, cy, e);
      if (clear === -Infinity) continue;
      const sc = score(cx, cy, clear, anchor);
      if (sc > bestScore) {
        bestScore = sc;
        best = { cx, cy };
      }
    }

    if (!best) {
      // The group is full around this anchor: look over the whole box, still preferring the anchor.
      for (let k = 0; k < CANDIDATES; k += 1) {
        const cx = minX + rand() * (maxX - minX);
        const cy = minY + rand() * (maxY - minY);
        const clear = valid(cx, cy, e);
        if (clear === -Infinity) continue;
        const sc = score(cx, cy, clear, anchor);
        if (sc > bestScore) {
          bestScore = sc;
          best = { cx, cy };
        }
      }
    }

    if (!best) {
      // Sampling found nothing: scan a coarse grid so a free spot is never missed by luck.
      const step = Math.max(2, e / 2);
      for (let cy = minY; cy <= maxY + EPS; cy += step) {
        for (let cx = minX; cx <= maxX + EPS; cx += step) {
          const clear = valid(cx, cy, e);
          if (clear === -Infinity) continue;
          const sc = score(cx, cy, clear, anchor);
          if (sc > bestScore) {
            bestScore = sc;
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
 * viewport (inset by 8 px) and none touches the reserved rectangle. Eyes gather in
 * seeded groups along the edges, in the corners and beside the page content, with uneven
 * spacing and a few loners; the middle of the viewport stays calm. Larger eyes
 * are placed first, so they sit at the heart of a group. When the eyes do not fit, one global
 * scale shrinks them all together, so their order by size is preserved.
 * @param {{id: string, count: number}[]} items Eyes to place.
 * @param {{width: number, height: number}} viewport Viewport size in pixels.
 * @param {{x: number, y: number, width: number, height: number} | null} reserved Rectangle to keep clear (the counter bar).
 * @param {number} seed Seed for the placement choices.
 * @param {{content?: {x: number, y: number, width: number, height: number} | null}} [options] `content` is the page's
 *   main content rectangle in viewport pixels (optional). Some groups gather in the free strips beside it.
 * @returns {{eyes: {id: string, cx: number, cy: number, r: number}[], scale: number, dropped: number}}
 *   Eyes in input order. `dropped` counts items that could not be placed even at the
 *   smallest scale (only possible in an absurdly small free area); it is 0 otherwise.
 */
export function layoutEyes(items, viewport, reserved, seed, options = {}) {
  const content = options && options.content ? options.content : null;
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
    const centers = tryPlace(order, radii, box, viewport, reserved, content, mulberry32(seed));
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
    const centers = tryPlace([...kept, index], radii, box, viewport, reserved, content, mulberry32(seed));
    if (centers) kept.push(index);
  }
  const centers = kept.length ? tryPlace(kept, radii, box, viewport, reserved, content, rand) : new Map();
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
