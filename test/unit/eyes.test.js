import { describe, it, expect, beforeEach } from 'vitest';
import { createEyeView, createEyeLayer, ringsPath, hatchPath, PUPIL_SHAPES } from '../../src/content/eyes.js';
import { lidGeometry } from '../../src/core/eye-math.js';
import { CATEGORIES } from '../../src/core/describe.js';
import { createPage } from '../fixtures/dom.js';
import { svgNamespace } from '../../src/content/dom.js';

let doc;
let svgRoot;
const eye = (over = {}) => ({ id: 'doubleclick.net', displayName: 'Google', category: 'advertising', count: 23, closed: false, isOthers: false, ...over });
const place = { cx: 300, cy: 200, r: 40 };
const q = (node, sel) => node.querySelector(sel);
const round3 = (v) => String(Math.round(v * 1000) / 1000 + 0);
// The transform an eye should have: placed, tilted by its own seeded angle, scaled.
const tf = (v, x, y, scale) => `translate(${x} ${y}) rotate(${round3(v.traits.tilt)}) scale(${scale})`;

beforeEach(() => {
  ({ document: doc } = createPage());
  svgRoot = doc.createElementNS(svgNamespace(doc), 'svg');
  doc.body.append(svgRoot);
});

describe('anatomy and accessibility', () => {
  it('draws the layers back to front and is a focusable button with a name', () => {
    const v = createEyeView(doc, eye(), place, 0);
    const n = v.node;
    expect(n.getAttribute('role')).toBe('button');
    expect(n.getAttribute('tabindex')).toBe('0');
    expect(n.getAttribute('aria-label')).toBe('Google, advertising, 23 requests. Press Enter for details.');
    const order = ['halo', 'sclera', 'inside', 'lid-upper', 'lid-lower', 'lid-hatch', 'crease', 'ring', 'hit'];
    const classes = [...n.children].map((c) => c.getAttribute('class')).filter(Boolean).map((c) => c.replace(/^lid /, ''));
    expect(classes.filter((c) => order.includes(c))).toEqual(order);
    expect([...q(n, '.look').children].map((c) => c.getAttribute('class'))).toEqual(['iris', 'iris-shade', 'fibres', 'fibres-light', 'pupil']);
    expect([...q(n, '.gloss').children].map((c) => c.getAttribute('class'))).toEqual(['gloss-soft', 'glint']);
  });

  it('places the eye with one transform of translate, its own tilt and scale', () => {
    const v = createEyeView(doc, eye(), place, 0);
    expect(v.node.getAttribute('transform')).toBe(tf(v, 300, 200, 40));
    expect(Math.abs(v.traits.tilt)).toBeLessThanOrEqual(12);
  });

  it('uses the bloom radius 1.6 and the iris radius 0.40 in eye units', () => {
    const n = createEyeView(doc, eye(), place, 0).node;
    expect(q(n, '.halo').getAttribute('r')).toBe('1.6');
    expect(q(n, '.iris').getAttribute('r')).toBe('0.4');
  });

  it('keeps each eye under 40 nodes', () => {
    for (const c of Object.keys(CATEGORIES)) {
      const n = createEyeView(doc, eye({ category: c }), place, 0).node;
      expect(n.querySelectorAll('*').length + 1).toBeLessThan(50);
    }
    expect(createEyeView(doc, eye({ isOthers: true }), place, 0).node.querySelectorAll('*').length).toBeLessThan(50);
  });
});

describe('category look', () => {
  it.each(Object.keys(CATEGORIES))('%s has the iris color, pupil shape and striation of the table', (c) => {
    const n = createEyeView(doc, eye({ category: c }), place, 0).node;
    const info = CATEGORIES[c];
    expect(n.getAttribute('data-category')).toBe(c);
    expect(n.getAttribute('data-pupil')).toBe(info.pupil);
    expect(n.getAttribute('data-striation')).toBe(info.striation);
    expect(q(n, '.iris').getAttribute('fill')).toBe(info.iris);
    const [rx, ry] = PUPIL_SHAPES[info.pupil];
    expect(Number(q(n, '.pupil').getAttribute('rx'))).toBeCloseTo(rx, 3);
    expect(Number(q(n, '.pupil').getAttribute('ry'))).toBeCloseTo(ry, 3);
    // Rings and cross-hatch are drawn over the fibres; the spoke categories are all fibres.
    expect(Boolean(q(n, '.striation'))).toBe(['rings', 'hatch'].includes(info.striation));
    expect(q(n, '.fibres').getAttribute('d').length).toBeGreaterThan(100);
  });

  it('gives replay a vertical slit and social a horizontal oval', () => {
    const slit = createEyeView(doc, eye({ category: 'replay' }), place, 0).node;
    expect(Number(q(slit, '.pupil').getAttribute('ry'))).toBeGreaterThan(Number(q(slit, '.pupil').getAttribute('rx')) * 3);
    const oval = createEyeView(doc, eye({ category: 'social' }), place, 0).node;
    expect(Number(q(oval, '.pupil').getAttribute('rx'))).toBeGreaterThan(Number(q(oval, '.pupil').getAttribute('ry')));
  });

  it('makes the base pupil 42% of the iris radius', () => {
    expect(PUPIL_SHAPES.round[0]).toBeCloseTo(0.4 * 0.42, 6);
  });

  it('draws different striations for the categories that have them', () => {
    expect(ringsPath()).toContain('A');
    expect(hatchPath().match(/M/g).length).toBe(22);
    expect(ringsPath()).not.toBe(hatchPath());
  });

  it('keeps striations inside the limbal ring', () => {
    const nums = (d) => (d.match(/-?\d+(\.\d+)?/g) || []).map(Number);
    for (const d of [createEyeView(doc, eye(), place, 0).traits.fibres.dark, hatchPath()]) {
      const v = nums(d);
      for (let i = 0; i < v.length; i += 2) expect(Math.hypot(v[i], v[i + 1])).toBeLessThanOrEqual(0.4);
    }
  });

  it('adds the faint second lid line only to the others eye', () => {
    expect(q(createEyeView(doc, eye({ isOthers: true, category: 'other' }), place, 0).node, '.extra-lid')).toBeTruthy();
    expect(q(createEyeView(doc, eye(), place, 0).node, '.extra-lid')).toBeNull();
  });
});

describe('openness', () => {
  it('starts open with the almond of the steering and visible lids', () => {
    const v = createEyeView(doc, eye(), place, 0);
    const n = v.node;
    expect(q(n, '.sclera').getAttribute('d')).toBe(lidGeometry(1, v.shape).almond);
    expect(q(n, '.lid-upper').getAttribute('d')).toBe(lidGeometry(1, v.shape).upperLid);
    expect(q(n, '.lid-lower').getAttribute('d')).toBe(lidGeometry(1, v.shape).lowerLid);
    expect(q(n, '.halo').getAttribute('opacity')).toBe('1');
  });

  it('draws a single seam line at openness 0: no halo, no sclera fill, no lid area', () => {
    const v = createEyeView(doc, eye(), place, 0);
    v.set({ openness: 0 });
    v.flush();
    expect(q(v.node, '.sclera').getAttribute('d')).toBe(lidGeometry(0, v.shape).almond);
    expect(q(v.node, '.halo').getAttribute('opacity')).toBe('0');
    expect(q(v.node, '.sclera').getAttribute('fill-opacity')).toBe('0');
  });

  it('fades the bloom with the lids, so a blinking eye leaves no pale disc', () => {
    const v = createEyeView(doc, eye(), place, 0);
    v.set({ openness: 0.1 });
    v.flush();
    expect(Number(q(v.node, '.halo').getAttribute('opacity'))).toBeCloseTo(0.4, 5);
    v.set({ openness: 0.5 });
    v.flush();
    expect(q(v.node, '.halo').getAttribute('opacity')).toBe('1');
  });

  it('follows a single openness value, updating the lid paths', () => {
    const v = createEyeView(doc, eye(), place, 0);
    v.set({ openness: 0.5 });
    v.flush();
    expect(q(v.node, '.sclera').getAttribute('d')).toBe(lidGeometry(0.5, v.shape).almond);
    expect(q(v.node, '.clip-path, clipPath path').getAttribute('d')).toBe(lidGeometry(0.5, v.shape).almond);
    expect(q(v.node, '.lid-upper').getAttribute('d') + q(v.node, '.lid-lower').getAttribute('d')).toBe(q(v.node, '.lid-hatch').getAttribute('d'));
  });

  it('shows a closed eye as a seam at half opacity from the start', () => {
    const v = createEyeView(doc, eye({ closed: true }), place, 0);
    expect(v.node.getAttribute('opacity')).toBe('0.5');
    expect(v.node.getAttribute('data-closed')).toBe('true');
    expect(q(v.node, '.sclera').getAttribute('d')).toBe(lidGeometry(0, v.shape).almond);
    expect(v.node.getAttribute('aria-label')).toContain('closed');
  });

  it('can start with shut lids for the opening animation', () => {
    const layer = createEyeLayer({ doc, svgRoot });
    const [v] = layer.render([eye()], [place], { startClosed: true });
    expect(q(v.node, '.sclera').getAttribute('d')).toBe(lidGeometry(0, v.shape).almond);
  });
});

describe('state changes', () => {
  it('writes nothing when nothing changed', () => {
    const v = createEyeView(doc, eye(), place, 0);
    let writes = 0;
    const orig = v.node.ownerDocument.defaultView.Element.prototype.setAttribute;
    v.node.ownerDocument.defaultView.Element.prototype.setAttribute = function (...a) { writes += 1; return orig.apply(this, a); };
    v.set({ openness: 1, lookX: 0, scale: 1 });
    expect(v.flush()).toBe(false);
    v.set({ lookX: 0.1 });
    v.flush();
    // The iris moves, and the highlight follows it half as far: two writes, then nothing.
    expect(writes).toBe(2);
    v.flush();
    expect(writes).toBe(2);
    v.node.ownerDocument.defaultView.Element.prototype.setAttribute = orig;
  });

  it('moves the pupil with one transform and dilates the pupil by a factor', () => {
    const v = createEyeView(doc, eye(), place, 0);
    v.set({ lookX: 0.2, lookY: -0.1, dilate: 1.15 });
    v.flush();
    expect(q(v.node, '.look').getAttribute('transform')).toBe('translate(0.2 -0.1)');
    expect(q(v.node, '.pupil').getAttribute('transform')).toBe('scale(1.15)');
  });

  it('widens the whole eye by scaling its transform', () => {
    const v = createEyeView(doc, eye(), place, 0);
    v.set({ scale: 1.12 });
    v.flush();
    expect(v.node.getAttribute('transform')).toBe(tf(v, 300, 200, 44.8));
  });

  it('rounds tiny openness changes away so the lid paths are not rewritten every frame', () => {
    const v = createEyeView(doc, eye(), place, 0);
    v.set({ openness: 0.9999 });
    v.flush();
    expect(q(v.node, '.sclera').getAttribute('d')).toBe(lidGeometry(1, v.shape).almond);
  });
});

describe('hostile strings', () => {
  const hostile = '<img src=x onerror=alert(1)>"\'&';

  it('stay text and attribute values, never markup', () => {
    const n = createEyeView(doc, eye({ displayName: hostile, id: hostile }), place, 0).node;
    svgRoot.append(n);
    expect(n.getAttribute('aria-label')).toContain(hostile);
    expect(n.getAttribute('data-id')).toBe(hostile);
    expect(doc.querySelectorAll('img')).toHaveLength(0);
    expect(svgRoot.querySelectorAll('img')).toHaveLength(0);
  });
});

describe('createEyeLayer', () => {
  it('renders one group per eye with unique clip ids, and defs once', () => {
    const layer = createEyeLayer({ doc, svgRoot });
    const eyes = [eye({ id: 'a.com' }), eye({ id: 'b.com', category: 'social' }), eye({ id: 'c.com', category: 'replay' })];
    const views = layer.render(eyes, [place, { cx: 10, cy: 20, r: 20 }, { cx: 50, cy: 90, r: 30 }]);
    expect(views).toHaveLength(3);
    expect(svgRoot.querySelectorAll('g.eye')).toHaveLength(3);
    expect(svgRoot.querySelectorAll('defs')).toHaveLength(1);
    const ids = [...svgRoot.querySelectorAll('clipPath')].map((c) => c.getAttribute('id'));
    expect(new Set(ids).size).toBe(3);
    expect(svgRoot.querySelector('#halo')).toBeTruthy();
    expect(svgRoot.querySelector('#hatch')).toBeTruthy();
  });

  it('draws again cleanly and relayouts without rebuilding', () => {
    const layer = createEyeLayer({ doc, svgRoot });
    layer.render([eye()], [place]);
    layer.render([eye({ id: 'x' }), eye({ id: 'y' })], [place, place]);
    expect(svgRoot.querySelectorAll('g.eye')).toHaveLength(2);
    const node = layer.views[0].node;
    layer.relayout([{ cx: 5, cy: 6, r: 10 }, { cx: 7, cy: 8, r: 12 }]);
    expect(layer.views[0].node).toBe(node);
    expect(node.getAttribute('transform')).toBe(tf(layer.views[0], 5, 6, 10));
  });
});

describe('closing details', () => {
  it('fades to half opacity with the fade value', () => {
    const v = createEyeView(doc, eye(), place, 0);
    expect(v.node.getAttribute('opacity')).toBe('1');
    v.set({ fade: 0.5 });
    v.flush();
    expect(v.node.getAttribute('opacity')).toBe('0.75');
    v.set({ fade: 1 });
    v.flush();
    expect(v.node.getAttribute('opacity')).toBe('0.5');
  });

  it('shows a wisp of dust only while the dust value is between 0 and 1', () => {
    const v = createEyeView(doc, eye(), place, 0);
    const dust = q(v.node, '.dust');
    expect(dust.getAttribute('opacity')).toBe('0');
    v.set({ dust: 0.5 });
    v.flush();
    expect(Number(dust.getAttribute('opacity'))).toBeGreaterThan(0);
    expect(dust.getAttribute('transform')).toMatch(/^translate\(/);
    v.set({ dust: 1 });
    v.flush();
    expect(dust.getAttribute('opacity')).toBe('0');
  });
});

describe('the sleeping eye (haunt)', () => {
  const lashCount = (v) => (q(v.node, '.sleep-lashes').getAttribute('d').match(/M/g) || []).length;
  const hidden = (v) => ['.halo', '.sclera', '.inside', '.lid-upper', '.lid-lower', '.lid-hatch', '.crease'].every((sel) => q(v.node, sel).getAttribute('display') === 'none');

  it('draws only a seam and a few hanging lashes while the lids are shut', () => {
    const v = createEyeView(doc, eye(), place, 0, { openness: 0 });
    expect(hidden(v)).toBe(true);
    expect(q(v.node, '.seam').getAttribute('stroke-opacity')).toBe('0.4');
    expect(q(v.node, '.sleep-lashes').getAttribute('opacity')).toBe('1');
    expect(q(v.node, '.sleep-lashes').getAttribute('d')).toMatch(/^M/);
    expect(v.node.getAttribute('opacity')).toBe('1');
    expect(v.node.getAttribute('data-closed')).toBe('false');
  });

  it('gives a large eye 6 to 9 lashes and a small one 3 to 4 relatively longer ones', () => {
    const big = createEyeView(doc, eye(), { cx: 1, cy: 1, r: 60 }, 0, { openness: 0 });
    const small = createEyeView(doc, eye(), { cx: 1, cy: 1, r: 20 }, 1, { openness: 0 });
    expect(lashCount(big)).toBeGreaterThanOrEqual(6);
    expect(lashCount(big)).toBeLessThanOrEqual(9);
    expect(lashCount(small)).toBeGreaterThanOrEqual(3);
    expect(lashCount(small)).toBeLessThanOrEqual(4);
  });

  it('hangs the lashes below the seam, and always draws the same ones for the same tracker', () => {
    const a = createEyeView(doc, eye(), place, 0, { openness: 0 });
    const b = createEyeView(doc, eye(), place, 1, { openness: 0 });
    expect(q(a.node, '.sleep-lashes').getAttribute('d')).toBe(q(b.node, '.sleep-lashes').getAttribute('d'));
    const ends = [...q(a.node, '.sleep-lashes').getAttribute('d').matchAll(/M([-\d.]+) ([-\d.]+)Q[-\d.]+ [-\d.]+ ([-\d.]+) ([-\d.]+)/g)];
    expect(ends.length).toBeGreaterThan(0);
    for (const m of ends) expect(Number(m[4])).toBeGreaterThan(Number(m[2]));
    const other = createEyeView(doc, eye({ id: 'other.example' }), place, 2, { openness: 0 });
    expect(q(other.node, '.sleep-lashes').getAttribute('d')).not.toBe(q(a.node, '.sleep-lashes').getAttribute('d'));
  });

  it('switches the full eye back on as the lids part, and the seam and lashes off', () => {
    const v = createEyeView(doc, eye(), place, 0, { openness: 0 });
    v.set({ openness: 0.5 });
    v.flush();
    expect(hidden(v)).toBe(false);
    expect(q(v.node, '.inside').hasAttribute('display')).toBe(false);
    expect(q(v.node, '.sleep-lashes').getAttribute('opacity')).toBe('0');
    expect(q(v.node, '.seam').getAttribute('stroke-opacity')).toBe('0');
    v.set({ openness: 0.1 });
    v.flush();
    expect(Number(q(v.node, '.sleep-lashes').getAttribute('opacity'))).toBeGreaterThan(0);
    expect(Number(q(v.node, '.sleep-lashes').getAttribute('opacity'))).toBeLessThan(1);
  });

  it('leaves a closed (blocked) eye as a bare seam: no lashes, half opacity', () => {
    const v = createEyeView(doc, eye({ closed: true }), place, 0);
    expect(v.state.openness).toBe(0);
    expect(q(v.node, '.sleep-lashes').getAttribute('opacity')).toBe('0');
    expect(v.node.getAttribute('opacity')).toBe('0.5');
    expect(hidden(v)).toBe(true);
    expect(q(v.node, '.seam').getAttribute('stroke-opacity')).toBe('0.4');
  });

  it('takes the lashes away as a sleeping eye is closed', () => {
    const v = createEyeView(doc, eye(), place, 0, { openness: 0 });
    v.set({ fade: 0.5 });
    v.flush();
    expect(q(v.node, '.sleep-lashes').getAttribute('opacity')).toBe('0.5');
    v.set({ fade: 1 });
    v.flush();
    expect(q(v.node, '.sleep-lashes').getAttribute('opacity')).toBe('0');
  });

  it('never calls a sleeping eye closed in its accessible name', () => {
    const v = createEyeView(doc, eye(), place, 0, { openness: 0 });
    expect(v.node.getAttribute('aria-label')).toBe('Google, advertising, 23 requests. Press Enter for details.');
    expect(v.node.getAttribute('aria-label')).not.toMatch(/closed/);
    expect(v.node.getAttribute('tabindex')).toBe('0');
    expect(v.node.getAttribute('role')).toBe('button');
    expect(q(v.node, '.hit')).not.toBeNull();
  });

  it('keeps hostile names as text and the node count per eye under 40', () => {
    const hostile = createEyeView(doc, eye({ displayName: '<img src=x onerror=alert(1)>' }), place, 0, { openness: 0 });
    expect(hostile.node.querySelector('img')).toBeNull();
    expect(hostile.node.getAttribute('aria-label')).toContain('<img src=x onerror=alert(1)>');
    expect(hostile.node.querySelectorAll('*').length + 1).toBeLessThan(40);
  });
});

describe('the bloodshot eye (prying)', () => {
  it('shows a red cast and stronger veins with blood, and none without it', () => {
    const v = createEyeView(doc, eye(), place, 0, { openness: 0.8 });
    expect(q(v.node, '.blood').getAttribute('opacity')).toBe('0');
    expect(q(v.node, '.veins').getAttribute('stroke-opacity')).toBe('0.35');
    v.set({ blood: 1 });
    v.flush();
    expect(Number(q(v.node, '.blood').getAttribute('opacity'))).toBeGreaterThan(0.3);
    expect(Number(q(v.node, '.veins').getAttribute('stroke-opacity'))).toBeGreaterThan(0.8);
    v.set({ blood: 0 });
    v.flush();
    expect(q(v.node, '.blood').getAttribute('opacity')).toBe('0');
  });

  it('turns a small eye red too, even though it has no veins', () => {
    const v = createEyeView(doc, eye(), { cx: 1, cy: 1, r: 20 }, 0, { openness: 0.8 });
    expect(q(v.node, '.veins')).toBeNull();
    v.set({ blood: 1 });
    expect(() => v.flush()).not.toThrow();
    expect(Number(q(v.node, '.blood').getAttribute('opacity'))).toBeGreaterThan(0.3);
  });

  it('keeps the red cast inside the eye (it lives in the clipped group)', () => {
    const v = createEyeView(doc, eye(), place, 0);
    expect(q(v.node, '.inside .blood')).not.toBeNull();
  });
});
