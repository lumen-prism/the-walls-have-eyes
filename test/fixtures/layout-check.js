// Shared validity checks for layouts, used by unit and property tests.
import { footprint, EDGE_INSET } from '../../src/core/layout.js';

const TOL = 1e-6;

/**
 * Returns a list of problems in a layout result (empty when valid).
 * @param {{eyes: {cx: number, cy: number, r: number}[]}} result
 * @param {{width: number, height: number}} viewport
 * @param {{x: number, y: number, width: number, height: number} | null} reserved
 * @returns {string[]}
 */
export function layoutProblems(result, viewport, reserved) {
  const problems = [];
  const eyes = result.eyes;
  for (let i = 0; i < eyes.length; i += 1) {
    const a = eyes[i];
    const e = footprint(a.r);
    if (a.cx - e < EDGE_INSET - TOL || a.cx + e > viewport.width - EDGE_INSET + TOL || a.cy - e < EDGE_INSET - TOL || a.cy + e > viewport.height - EDGE_INSET + TOL) {
      problems.push(`eye ${i} leaves the viewport`);
    }
    if (reserved) {
      const dx = Math.max(reserved.x - a.cx, 0, a.cx - (reserved.x + reserved.width));
      const dy = Math.max(reserved.y - a.cy, 0, a.cy - (reserved.y + reserved.height));
      if (Math.hypot(dx, dy) < e - TOL) problems.push(`eye ${i} touches the reserved rectangle`);
    }
    for (let j = i + 1; j < eyes.length; j += 1) {
      const b = eyes[j];
      if (Math.hypot(a.cx - b.cx, a.cy - b.cy) < e + footprint(b.r) - TOL) problems.push(`eyes ${i} and ${j} overlap`);
    }
  }
  return problems;
}

/** A bar-shaped reserved rectangle, bottom-center, as the overlay will use. */
export function barRect(viewport, width = 560, height = 40) {
  const w = Math.min(width, viewport.width - 16);
  return { x: (viewport.width - w) / 2, y: viewport.height - 8 - height, width: w, height };
}
