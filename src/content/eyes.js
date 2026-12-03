// SVG eyes. Each eye is drawn once in a local coordinate system where the eye is 2 units wide
// and centered at the origin; a single transform places, tilts and scales it. Animation changes only
// that transform, a few opacity values and the lid paths (see the motion rules).
//
// Every eye is an individual: tilt, almond shape, veins, iris fibres and lashes come from the
// tracker id (core/traits.js), so the same site always draws the same eyes.

import { svg } from './dom.js';
import { categoryInfo, eyeAriaLabel } from '../core/describe.js';
import { lidGeometry, DEFAULT_SHAPE, SEAM_CP } from '../core/eye-math.js';
import { eyeTraits, DETAIL_MIN_R, almondPoint } from '../core/traits.js';

const IRIS_R = 0.4;
const PUPIL_R = IRIS_R * 0.42;
const COLORS = { void: '#07060a', bone: '#d9d2c3', warm: '#f0e4c6', pupil: '#050406', vein: '#9b3a30' };

const f = (v) => String(Math.round(v * 1000) / 1000 + 0);

/** Openness below which a sleeping eye still shows its lash line, and above which only the open eye is drawn. */
const SLEEP_FADE_O = 0.2;
/** The red cast of a bloodshot eye, at full blood. */
const BLOOD_CAST = 0.5;

/**
 * The lashes of a sleeping eye: a few short strokes hanging from the seam, as path data in eye radii.
 * Small eyes get fewer and relatively longer ones, so they stay visible. The same tracker id always gives the same lashes.
 * @param {object[]} lashes The eye's lash set from `eyeTraits` (6 to 9 lashes).
 * @param {number} skew The eye's sideways shift of the almond peak.
 * @param {boolean} detail Whether the eye is large (r >= 34 px).
 * @returns {string} Path data.
 */
export function sleepLashPath(lashes, skew, detail) {
  const picked = detail ? lashes : lashes.filter((_, i) => i % 2 === 0).slice(0, 4);
  const boost = detail ? 1.1 : 1.7;
  let d = '';
  for (const lash of picked) {
    const p = almondPoint(lash.t, SEAM_CP, skew);
    const len = Math.hypot(p.dx, p.dy) || 1;
    // Outward normal of the seam, pointing down: sleeping lashes hang.
    let nx = -p.dy / len;
    let ny = p.dx / len;
    if (ny < 0) {
      nx = -nx;
      ny = -ny;
    }
    const L = lash.length * boost;
    const ex = p.x + nx * L + lash.lean * L * 0.6 + lash.bend;
    const ey = p.y + ny * L;
    d += `M${f(p.x)} ${f(p.y)}Q${f(p.x + nx * L * 0.5 + lash.bend)} ${f(p.y + ny * L * 0.6)} ${f(ex)} ${f(ey)}`;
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

// The category striation drawn over the fibres, and how strong the fibres themselves are.
const STRIATION = {
  spokes: { path: () => '', dark: 0.55, light: 0.3 },
  'spokes-sparse': { path: () => '', dark: 0.45, light: 0.1 },
  rings: { path: ringsPath, dark: 0.16, light: 0.16 },
  hatch: { path: hatchPath, dark: 0.14, light: 0.14 },
  none: { path: () => '', dark: 0.14, light: 0.2 }
};

/** Pupil size by shape, as [rx, ry] in eye radii (base size is 42% of the iris radius). */
export const PUPIL_SHAPES = {
  round: [PUPIL_R, PUPIL_R],
  slit: [PUPIL_R * 0.32, PUPIL_R * 1.8],
  oval: [PUPIL_R * 1.5, PUPIL_R * 0.85],
  small: [PUPIL_R * 0.65, PUPIL_R * 0.65]
};

function stops(doc, gradient, list) {
  for (const [offset, color, opacity] of list) {
    gradient.append(svg(doc, 'stop', { offset: String(offset), 'stop-color': color, 'stop-opacity': String(opacity) }));
  }
  return gradient;
}

/**
 * The shared definitions: bloom, sclera and iris shading, soft lids and the lid hatching.
 * Gradients only, no blur filters, so a still eye costs nothing per frame.
 * @param {Document} doc
 * @returns {SVGDefsElement}
 */
export function buildDefs(doc) {
  const defs = svg(doc, 'defs');
  // A faint warm light in the middle, falling into a void shadow at the rim.
  const bloom = stops(doc, svg(doc, 'radialGradient', { id: 'halo' }), [
    [0, COLORS.warm, 0.14], [0.3, COLORS.warm, 0.07], [0.62, COLORS.void, 0.14], [1, COLORS.void, 0]
  ]);
  // Warm ivory in the middle, falling into shadow at the corners (userSpaceOnUse: the eye's own units).
  const sclera = stops(doc, svg(doc, 'radialGradient', { id: 'sclera-fill', gradientUnits: 'userSpaceOnUse', cx: '0', cy: '0', r: '1.05' }), [
    [0, '#f4eddb', 1], [0.45, '#e8dfc7', 1], [0.78, '#b9ab90', 1], [1, '#4d423f', 1]
  ]);
  // A lighter iris near the pupil, a darker rim: shading over the flat category color.
  const iris = stops(doc, svg(doc, 'radialGradient', { id: 'iris-shade' }), [
    [0.3, '#ffffff', 0.3], [0.62, '#000000', 0], [0.9, COLORS.void, 0.5], [1, COLORS.void, 0.85]
  ]);
  // Soft lid rims: darkest at the lash line, fading outward.
  const upper = stops(doc, svg(doc, 'linearGradient', { id: 'lid-upper', x1: '0', y1: '1', x2: '0', y2: '0' }), [
    [0, COLORS.void, 0.95], [0.35, COLORS.void, 0.85], [0.7, COLORS.void, 0.35], [1, COLORS.void, 0]
  ]);
  const lower = stops(doc, svg(doc, 'linearGradient', { id: 'lid-lower', x1: '0', y1: '0', x2: '0', y2: '1' }), [
    [0, COLORS.void, 0.95], [0.4, COLORS.void, 0.7], [1, COLORS.void, 0]
  ]);
  // A bloodshot eye: no red in the middle, a creeping red cast toward the corners.
  const blood = stops(doc, svg(doc, 'radialGradient', { id: 'blood', gradientUnits: 'userSpaceOnUse', cx: '0', cy: '0', r: '1.05' }), [
    [0.3, COLORS.vein, 0], [0.7, COLORS.vein, 0.55], [1, COLORS.vein, 0.9]
  ]);
  const gloss = stops(doc, svg(doc, 'radialGradient', { id: 'gloss' }), [[0, COLORS.bone, 0.55], [1, COLORS.bone, 0]]);
  const hatch = svg(doc, 'pattern', { id: 'hatch', width: '0.05', height: '0.05', patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(40)' });
  hatch.append(svg(doc, 'path', { d: 'M0 0V0.05', stroke: COLORS.bone, 'stroke-opacity': '0.5', 'stroke-width': '0.008' }));
  defs.append(bloom, sclera, iris, upper, lower, blood, gloss, hatch);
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
 * @returns {{node: SVGGElement, eye: object, traits: object, shape: object, state: object, set: Function, flush: Function, place: Function}}
 */
export function createEyeView(doc, eye, placement, index, options = {}) {
  const cat = categoryInfo(eye.category);
  const traits = eyeTraits(eye.id);
  const detail = placement.r >= DETAIL_MIN_R;
  const shape = { upper: traits.upper, lower: traits.lower, skew: traits.skew, lashes: detail ? traits.lashes : DEFAULT_SHAPE.lashes };
  const clipId = `clip-${index}`;
  const striation = STRIATION[cat.striation] || STRIATION.none;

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

  const halo = svg(doc, 'circle', { class: 'halo', r: '1.6', fill: 'url(#halo)' });
  // No outline: only a hairline, so the eye is lit from within and not stamped on the page.
  const sclera = svg(doc, 'path', {
    class: 'sclera',
    fill: 'url(#sclera-fill)',
    'fill-opacity': '0.9',
    stroke: COLORS.bone,
    'stroke-opacity': '0.3',
    'stroke-width': '0.5',
    'vector-effect': 'non-scaling-stroke',
    'stroke-linejoin': 'round'
  });
  const clip = svg(doc, 'clipPath', { id: clipId });
  const clipShape = svg(doc, 'path');
  clip.append(clipShape);

  const inside = svg(doc, 'g', { class: 'inside', 'clip-path': `url(#${clipId})` });
  const hair = svg(doc, 'path', { class: 'hair', fill: 'none', stroke: COLORS.bone, 'stroke-opacity': '0.25', 'stroke-width': '0.5', 'vector-effect': 'non-scaling-stroke' });
  inside.append(hair);
  let veins = null;
  if (detail) {
    veins = svg(doc, 'path', { class: 'veins', d: traits.veins, fill: 'none', stroke: COLORS.vein, 'stroke-opacity': '0.35', 'stroke-width': '0.4', 'stroke-linecap': 'round', 'vector-effect': 'non-scaling-stroke' });
    inside.append(veins);
  }
  // Hidden until the eye is pried open: the red cast of a bloodshot eye.
  const blood = svg(doc, 'rect', { class: 'blood', x: '-1.2', y: '-1', width: '2.4', height: '2', fill: 'url(#blood)', opacity: '0' });
  inside.append(blood);
  // The soft shadow the lids cast on the sclera: the clipped inner half of a wide stroke on the opening.
  const rim = svg(doc, 'path', { class: 'rim', fill: 'none', stroke: COLORS.void, 'stroke-opacity': '0.4', 'stroke-width': '0.2' });

  const look = svg(doc, 'g', { class: 'look' });
  const iris = svg(doc, 'circle', { class: 'iris', r: String(IRIS_R), fill: cat.iris });
  const shade = svg(doc, 'circle', { class: 'iris-shade', r: String(IRIS_R), fill: 'url(#iris-shade)', stroke: COLORS.void, 'stroke-opacity': '0.6', 'stroke-width': '0.05' });
  look.append(
    iris,
    shade,
    svg(doc, 'path', { class: 'fibres', d: traits.fibres.dark, fill: 'none', stroke: COLORS.void, 'stroke-opacity': String(striation.dark), 'stroke-width': '0.5', 'vector-effect': 'non-scaling-stroke' }),
    svg(doc, 'path', { class: 'fibres-light', d: traits.fibres.light, fill: 'none', stroke: COLORS.warm, 'stroke-opacity': String(striation.light), 'stroke-width': '0.5', 'vector-effect': 'non-scaling-stroke' })
  );
  const striationD = striation.path();
  if (striationD) {
    look.append(svg(doc, 'path', { class: 'striation', d: striationD, fill: 'none', stroke: COLORS.void, 'stroke-opacity': '0.3', 'stroke-width': '0.5', 'vector-effect': 'non-scaling-stroke' }));
  }
  const [rx, ry] = PUPIL_SHAPES[cat.pupil] || PUPIL_SHAPES.round;
  const pupil = svg(doc, 'ellipse', { class: 'pupil', rx: f(rx), ry: f(ry), fill: COLORS.pupil });
  look.append(pupil);
  // The wet highlight is the light source: it follows the iris only about half as far.
  const gloss = svg(doc, 'g', { class: 'gloss' });
  gloss.append(
    svg(doc, 'ellipse', { class: 'gloss-soft', cx: '-0.1', cy: '-0.13', rx: '0.1', ry: '0.055', transform: 'rotate(-28 -0.1 -0.13)', fill: 'url(#gloss)' }),
    svg(doc, 'circle', { class: 'glint', cx: f(-PUPIL_R * 0.4), cy: f(-PUPIL_R * 0.55), r: '0.03', fill: COLORS.bone, 'fill-opacity': '0.8' })
  );
  inside.append(rim, look, gloss);

  const upperLid = svg(doc, 'path', { class: 'lid lid-upper', fill: 'url(#lid-upper)' });
  const lowerLid = svg(doc, 'path', { class: 'lid lid-lower', fill: 'url(#lid-lower)' });
  const lidHatch = svg(doc, 'path', { class: 'lid-hatch', fill: 'url(#hatch)', opacity: '0.4' });
  const crease = svg(doc, 'path', { class: 'crease', fill: 'none', stroke: COLORS.bone, 'stroke-opacity': '0.14', 'stroke-width': '0.5', 'vector-effect': 'non-scaling-stroke' });
  // A faint wisp that drifts off the seam when the eye closes. Hidden until `dust` is set to 0..1.
  const dust = svg(doc, 'path', { class: 'dust', d: 'M-0.12 0C-0.02 -0.14 0.1 -0.1 0.18 -0.26', fill: 'none', stroke: COLORS.bone, 'stroke-width': '0.6', 'stroke-linecap': 'round', 'vector-effect': 'non-scaling-stroke', opacity: '0' });
  // The sleeping eye: a thin curved seam with a few lashes hanging from it. Nothing else is drawn while the lids are shut.
  const sk = shape.skew || 0;
  const seam = svg(doc, 'path', { class: 'seam', d: `M-1 0C${f(-0.35 + sk)} ${SEAM_CP} ${f(0.35 + sk)} ${SEAM_CP} 1 0`, fill: 'none', stroke: COLORS.bone, 'stroke-opacity': '0.4', 'stroke-width': '0.9', 'stroke-linecap': 'round', 'vector-effect': 'non-scaling-stroke' });
  const sleepLashes = svg(doc, 'path', { class: 'sleep-lashes', d: sleepLashPath(traits.lashes, sk, detail), fill: 'none', stroke: COLORS.bone, 'stroke-opacity': '0.45', 'stroke-width': '0.6', 'stroke-linecap': 'round', 'vector-effect': 'non-scaling-stroke' });
  const ring = svg(doc, 'ellipse', { class: 'ring', rx: '1.14', ry: '0.78', fill: 'none', stroke: COLORS.bone, 'stroke-width': '2', 'vector-effect': 'non-scaling-stroke' });
  const hit = svg(doc, 'circle', { class: 'hit', r: '1.1', fill: 'transparent' });

  root.append(halo, sclera, clip, inside, upperLid, lowerLid, lidHatch, crease);
  let lashes = null;
  if (detail) {
    lashes = svg(doc, 'path', { class: 'lashes', fill: 'none', stroke: COLORS.bone, 'stroke-opacity': '0.4', 'stroke-width': '0.6', 'stroke-linecap': 'round', 'vector-effect': 'non-scaling-stroke' });
    root.append(lashes);
  }
  let extra = null;
  if (eye.isOthers) {
    extra = svg(doc, 'path', { class: 'extra-lid', fill: 'none', stroke: COLORS.bone, 'stroke-opacity': '0.25', 'stroke-width': '0.5', 'vector-effect': 'non-scaling-stroke' });
    root.append(extra);
  }
  root.append(seam, sleepLashes, dust, ring, hit);

  // The layers that are not drawn while the lids are shut.
  const shutLayers = [halo, sclera, inside, upperLid, lowerLid, lidHatch, crease];
  if (lashes) shutLayers.push(lashes);
  if (extra) shutLayers.push(extra);
  const setDisplay = (node, value) => {
    if (value === null) node.removeAttribute('display');
    else node.setAttribute('display', value);
  };

  const view = {
    node: root,
    eye,
    traits,
    shape,
    // Current values. `set` changes them; `flush` writes what changed.
    state: { cx: placement.cx, cy: placement.cy, r: placement.r, scale: 1, openness: 0, lookX: 0, lookY: 0, dilate: 1, shx: 0, shy: 0, fade: eye.closed ? 1 : 0, dust: -1, blood: 0 },
    applied: {},
    dirty: true,

    /**
     * Changes some state values. Nothing is drawn until `flush`.
     * @param {Partial<{scale: number, openness: number, lookX: number, lookY: number, dilate: number, shx: number, shy: number, fade: number, dust: number, blood: number}>} patch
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

    /** Updates `data-closed` and the accessible name after the eye was closed in this session. */
    syncClosed() {
      root.setAttribute('data-closed', eye.closed ? 'true' : 'false');
      root.setAttribute('aria-label', eyeAriaLabel(eye));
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
      const x = s.cx + s.shx * s.r;
      const y = s.cy + s.shy * s.r;
      write('transform', `translate(${f(x)} ${f(y)}) rotate(${f(traits.tilt)}) scale(${f(s.r * s.scale)})`, (v) => root.setAttribute('transform', v));
      write('openness', Math.round(s.openness * 500) / 500, (o) => {
        const g = lidGeometry(o, shape);
        sclera.setAttribute('d', g.almond);
        clipShape.setAttribute('d', g.almond);
        rim.setAttribute('d', g.almond);
        hair.setAttribute('d', g.hair);
        upperLid.setAttribute('d', g.upperLid);
        lowerLid.setAttribute('d', g.lowerLid);
        lidHatch.setAttribute('d', g.lids);
        crease.setAttribute('d', g.crease);
        if (lashes) lashes.setAttribute('d', g.lashes);
        if (extra) extra.setAttribute('d', g.extra);
        const visible = o > 0.001;
        // The bloom fades with the lids, so a blinking eye leaves no pale disc behind.
        halo.setAttribute('opacity', f(Math.min(1, o * 4)));
        sclera.setAttribute('fill-opacity', visible ? '0.9' : '0');
        // A sleeping eye draws only its seam and lashes: everything else is switched off, which also makes it cheap.
        const show = visible ? null : 'none';
        for (const node of shutLayers) setDisplay(node, show);
        seam.setAttribute('stroke-opacity', f(0.4 * (1 - Math.min(1, o / SLEEP_FADE_O))));
      });
      // The lashes hang from a sleeping eye only. A closed eye (blocked) loses them as it settles.
      write('sleep', f(Math.max(0, 1 - Math.min(1, s.openness / SLEEP_FADE_O)) * (1 - s.fade)), (v) => sleepLashes.setAttribute('opacity', v));
      write('blood', f(s.blood), (b) => {
        blood.setAttribute('opacity', f(BLOOD_CAST * b));
        if (veins) veins.setAttribute('stroke-opacity', f(0.35 + 0.5 * b));
      });
      write('look', `translate(${f(s.lookX)} ${f(s.lookY)})`, (v) => look.setAttribute('transform', v));
      write('gloss', `translate(${f(s.lookX * 0.5)} ${f(s.lookY * 0.5)})`, (v) => gloss.setAttribute('transform', v));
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
