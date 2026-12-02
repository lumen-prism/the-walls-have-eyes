// SVG eyes. Each eye is drawn once in a local coordinate system where the eye is 2 units wide
// and centered at the origin; a single transform places and scales it. Animation changes only
// that transform, a few opacity values and the lid paths (see the motion rules).

import { svg } from './dom.js';
import { categoryInfo, eyeAriaLabel } from '../core/describe.js';
import { lidGeometry } from '../core/eye-math.js';

const IRIS_R = 0.4;
const PUPIL_R = IRIS_R * 0.42;
const COLORS = { void: '#07060a', bone: '#d9d2c3', sclera: '#e8e2d4', pupil: '#050406' };

const f = (v) => String(Math.round(v * 1000) / 1000 + 0);

/** Radial spokes between the pupil and the limbal ring. */
export function spokesPath(count) {
  let d = '';
  for (let i = 0; i < count; i += 1) {
    const a = (i / count) * Math.PI * 2;
    d += `M${f(Math.cos(a) * 0.19)} ${f(Math.sin(a) * 0.19)}L${f(Math.cos(a) * 0.38)} ${f(Math.sin(a) * 0.38)}`;
  }
  return d;
}

/** Concentric rings inside the iris. */
export function ringsPath() {
  return [0.23, 0.29, 0.35].map((r) => `M${r} 0A${r} ${r} 0 1 0 ${-r} 0A${r} ${r} 0 1 0 ${r} 0`).join('');
}

/** A fine cross-hatch: chords of the iris at +45 and -45 degrees. */
export function hatchPath() {
  const R = 0.38;
  let d = '';
  for (const angle of [Math.PI / 4, -Math.PI / 4]) {
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    for (let k = -5; k <= 5; k += 1) {
      const off = k * 0.065;
      const half = Math.sqrt(Math.max(0, R * R - off * off));
      const cx = -dy * off;
      const cy = dx * off;
      d += `M${f(cx - dx * half)} ${f(cy - dy * half)}L${f(cx + dx * half)} ${f(cy + dy * half)}`;
    }
  }
  return d;
}

const STRIATION = {
  spokes: () => spokesPath(16),
  'spokes-sparse': () => spokesPath(8),
  rings: ringsPath,
  hatch: hatchPath,
  none: () => ''
};

/** Pupil size by shape, as [rx, ry] in eye radii (base size is 42% of the iris radius). */
export const PUPIL_SHAPES = {
  round: [PUPIL_R, PUPIL_R],
  slit: [PUPIL_R * 0.32, PUPIL_R * 1.8],
  oval: [PUPIL_R * 1.5, PUPIL_R * 0.85],
  small: [PUPIL_R * 0.65, PUPIL_R * 0.65]
};

/**
 * The shared definitions: the halo gradient and the lid hatching.
 * @param {Document} doc
 * @returns {SVGDefsElement}
 */
export function buildDefs(doc) {
  const defs = svg(doc, 'defs');
  const halo = svg(doc, 'radialGradient', { id: 'halo' });
  halo.append(
    svg(doc, 'stop', { offset: '0.45', 'stop-color': COLORS.void, 'stop-opacity': '0.6' }),
    svg(doc, 'stop', { offset: '1', 'stop-color': COLORS.void, 'stop-opacity': '0' })
  );
  const hatch = svg(doc, 'pattern', { id: 'hatch', width: '0.05', height: '0.05', patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(40)' });
  hatch.append(svg(doc, 'path', { d: 'M0 0V0.05', stroke: COLORS.bone, 'stroke-opacity': '0.5', 'stroke-width': '0.008' }));
  defs.append(halo, hatch);
  return defs;
}

/**
 * Builds one eye.
 *
 * The view keeps its last applied values and writes an attribute only when its value
 * changed, so a still eye costs nothing per frame.
 * @param {Document} doc
 * @param {object} eye A scene eye (id, displayName, category, count, closed, isOthers).
 * @param {{cx: number, cy: number, r: number}} placement Center and radius in viewport pixels.
 * @param {number} index Position in the scene, used to make element ids unique.
 * @param {{openness?: number}} [options] Starting lid openness. Defaults to open, or closed for a closed eye.
 * @returns {{node: SVGGElement, eye: object, state: object, set: Function, flush: Function, place: Function}}
 */
export function createEyeView(doc, eye, placement, index, options = {}) {
  const cat = categoryInfo(eye.category);
  const clipId = `clip-${index}`;

  const root = svg(doc, 'g', {
    class: 'eye',
    role: 'button',
    tabindex: '0',
    'aria-label': eyeAriaLabel(eye),
    'data-id': eye.id,
    'data-category': eye.category,
    'data-pupil': cat.pupil,
    'data-striation': cat.striation,
    'data-closed': eye.closed ? 'true' : 'false'
  });

  const halo = svg(doc, 'circle', { class: 'halo', r: '1.25', fill: 'url(#halo)' });
  const sclera = svg(doc, 'path', {
    class: 'sclera',
    fill: COLORS.sclera,
    'fill-opacity': '0.85',
    stroke: COLORS.bone,
    'stroke-opacity': '0.5',
    'stroke-width': '0.8',
    'vector-effect': 'non-scaling-stroke',
    'stroke-linejoin': 'round'
  });
  const clip = svg(doc, 'clipPath', { id: clipId });
  const clipShape = svg(doc, 'path');
  clip.append(clipShape);

  const inside = svg(doc, 'g', { class: 'inside', 'clip-path': `url(#${clipId})` });
  const hair = svg(doc, 'path', { class: 'hair', fill: 'none', stroke: COLORS.bone, 'stroke-opacity': '0.25', 'stroke-width': '0.5', 'vector-effect': 'non-scaling-stroke' });
  const look = svg(doc, 'g', { class: 'look' });
  const iris = svg(doc, 'circle', { class: 'iris', r: String(IRIS_R), fill: cat.iris, stroke: COLORS.void, 'stroke-opacity': '0.55', 'stroke-width': '0.04' });
  look.append(iris);
  const striationD = STRIATION[cat.striation] ? STRIATION[cat.striation]() : '';
  if (striationD) {
    look.append(svg(doc, 'path', { class: 'striation', d: striationD, fill: 'none', stroke: COLORS.void, 'stroke-opacity': '0.3', 'stroke-width': '0.5', 'vector-effect': 'non-scaling-stroke' }));
  }
  const [rx, ry] = PUPIL_SHAPES[cat.pupil] || PUPIL_SHAPES.round;
  const pupil = svg(doc, 'ellipse', { class: 'pupil', rx: f(rx), ry: f(ry), fill: COLORS.pupil });
  const glint = svg(doc, 'circle', { class: 'glint', cx: f(-PUPIL_R * 0.4), cy: f(-PUPIL_R * 0.45), r: '0.032', fill: COLORS.bone, 'fill-opacity': '0.7' });
  look.append(pupil, glint);
  inside.append(hair, look);

  const lids = svg(doc, 'path', { class: 'lids', fill: COLORS.void, 'fill-opacity': '0.92' });
  const lidHatch = svg(doc, 'path', { class: 'lid-hatch', fill: 'url(#hatch)' });
  // A faint wisp that drifts off the seam when the eye closes. Hidden until `dust` is set to 0..1.
  const dust = svg(doc, 'path', { class: 'dust', d: 'M-0.12 0C-0.02 -0.14 0.1 -0.1 0.18 -0.26', fill: 'none', stroke: COLORS.bone, 'stroke-width': '0.6', 'stroke-linecap': 'round', 'vector-effect': 'non-scaling-stroke', opacity: '0' });
  const ring = svg(doc, 'ellipse', { class: 'ring', rx: '1.14', ry: '0.78', fill: 'none', stroke: COLORS.bone, 'stroke-width': '2', 'vector-effect': 'non-scaling-stroke' });
  const hit = svg(doc, 'circle', { class: 'hit', r: '1.1', fill: 'transparent' });

  root.append(halo, sclera, clip, inside, lids, lidHatch);
  let extra = null;
  if (eye.isOthers) {
    extra = svg(doc, 'path', { class: 'extra-lid', fill: 'none', stroke: COLORS.bone, 'stroke-opacity': '0.25', 'stroke-width': '0.5', 'vector-effect': 'non-scaling-stroke' });
    root.append(extra);
  }
  root.append(dust, ring, hit);

  const view = {
    node: root,
    eye,
    // Current values. `set` changes them; `flush` writes what changed.
    state: { cx: placement.cx, cy: placement.cy, r: placement.r, scale: 1, openness: 0, lookX: 0, lookY: 0, dilate: 1, fade: eye.closed ? 1 : 0, dust: -1 },
    applied: {},
    dirty: true,

    /**
     * Changes some state values. Nothing is drawn until `flush`.
     * @param {Partial<{scale: number, openness: number, lookX: number, lookY: number, dilate: number, fade: number, dust: number}>} patch
     * @returns {boolean} Whether anything changed.
     */
    set(patch) {
      let changed = false;
      for (const key of Object.keys(patch)) {
        if (this.state[key] !== patch[key]) {
          this.state[key] = patch[key];
          changed = true;
        }
      }
      if (changed) this.dirty = true;
      return changed;
    },

    /**
     * Moves the eye (after a resize).
     * @param {{cx: number, cy: number, r: number}} p
     */
    place(p) {
      this.set({ cx: p.cx, cy: p.cy, r: p.r });
    },

    /** Writes the changed values to the DOM. */
    flush() {
      if (!this.dirty) return false;
      this.dirty = false;
      const s = this.state;
      const a = this.applied;
      const write = (key, value, apply) => {
        if (a[key] !== value) {
          a[key] = value;
          apply(value);
        }
      };
      write('transform', `translate(${f(s.cx)} ${f(s.cy)}) scale(${f(s.r * s.scale)})`, (v) => root.setAttribute('transform', v));
      write('openness', Math.round(s.openness * 500) / 500, (o) => {
        const g = lidGeometry(o);
        sclera.setAttribute('d', g.almond);
        clipShape.setAttribute('d', g.almond);
        hair.setAttribute('d', g.hair);
        lids.setAttribute('d', g.lids);
        lidHatch.setAttribute('d', g.lids);
        if (extra) extra.setAttribute('d', g.extra);
        const visible = o > 0.001;
        halo.setAttribute('opacity', visible ? '1' : '0');
        sclera.setAttribute('fill-opacity', visible ? '0.85' : '0');
      });
      write('look', `translate(${f(s.lookX)} ${f(s.lookY)})`, (v) => look.setAttribute('transform', v));
      write('dilate', f(s.dilate), (k) => pupil.setAttribute('transform', `scale(${k})`));
      // A closed eye settles to a seam at 50% opacity.
      write('fade', f(1 - 0.5 * s.fade), (v) => root.setAttribute('opacity', v));
      write('dust', f(s.dust), (p) => {
        if (p < 0 || p >= 1) {
          dust.setAttribute('opacity', '0');
        } else {
          dust.setAttribute('opacity', f(0.45 * (1 - p)));
          dust.setAttribute('transform', `translate(${f(0.25 * p)} ${f(-0.55 * p)})`);
        }
      });
      return true;
    }
  };
  view.set({ openness: options.openness !== undefined ? options.openness : eye.closed ? 0 : 1 });
  view.flush();
  return view;
}

/**
 * Creates the eye layer inside an <svg> element.
 * @param {object} options
 * @param {Document} options.doc
 * @param {SVGSVGElement} options.svgRoot The svg element that holds the eyes.
 * @returns {{views: object[], render: Function, relayout: Function, clear: Function}}
 */
export function createEyeLayer({ doc, svgRoot }) {
  const defs = buildDefs(doc);
  const group = svg(doc, 'g', { class: 'eye-group' });
  svgRoot.append(defs, group);
  const layer = {
    views: [],

    /**
     * Draws a scene.
     * @param {object[]} eyes Scene eyes, in the same order as `placements`.
     * @param {{cx: number, cy: number, r: number}[]} placements Layout result.
     * @param {{startClosed?: boolean}} [options] With startClosed, open eyes begin with shut lids (for the opening animation).
     * @returns {object[]} The eye views.
     */
    render(eyes, placements, options) {
      layer.clear();
      layer.views = eyes.map((eye, i) => createEyeView(doc, eye, placements[i], i, options && options.startClosed && !eye.closed ? { openness: 0 } : {}));
      for (const v of layer.views) group.append(v.node);
      return layer.views;
    },

    /**
     * Moves existing eyes to new placements.
     * @param {{cx: number, cy: number, r: number}[]} placements
     */
    relayout(placements) {
      layer.views.forEach((v, i) => {
        if (placements[i]) {
          v.place(placements[i]);
          v.flush();
        }
      });
    },

    clear() {
      group.replaceChildren();
      layer.views = [];
    }
  };
  return layer;
}
