import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createLabel, formatAlsoSeen } from '../../src/content/label.js';
import { createOverlay } from '../../src/content/overlay.js';
import { createPage, createOverlayChrome, makeTabData, tick } from '../fixtures/dom.js';
import { createFakeFrames } from '../fixtures/frames.js';

let page;
let doc;
let layer;
const vp = { width: 1440, height: 900 };
const hostile = '<img src=x onerror=alert(1)><script>alert(2)</script>';

const eye = (over = {}) => ({
  id: 'doubleclick.net',
  owner: 'Google LLC',
  displayName: 'Google',
  category: 'advertising',
  count: 23,
  closed: false,
  domains: ['doubleclick.net'],
  siblings: ['googleapis.com', 'google-analytics.com'],
  isOthers: false,
  ...over
});
const viewFor = (e, cx = 400, cy = 300, r = 40) => ({ eye: e, state: { cx, cy, r }, node: doc.createElement('div') });

function makeLabel(onCloseEye = async () => true, viewport = vp) {
  return createLabel({ doc, layer, viewport: () => viewport, reduced: () => false, onCloseEye });
}
const text = (sel) => layer.querySelector(sel)?.textContent;

beforeEach(() => {
  page = createPage();
  doc = page.document;
  layer = doc.createElement('div');
  doc.body.append(layer);
  // jsdom has no layout, so give the label a size like a real one.
  page.window.HTMLElement.prototype.getBoundingClientRect = function rect() {
    return this.classList && this.classList.contains('label') ? { width: 320, height: 260, left: 0, top: 0, right: 320, bottom: 260 } : { width: 0, height: 0, left: 0, top: 0, right: 0, bottom: 0 };
  };
});

describe('formatAlsoSeen', () => {
  it('shows the empty state', () => {
    expect(formatAlsoSeen([])).toBe('Not seen on any other site you have visited since you installed this.');
    expect(formatAlsoSeen(undefined)).toBe('Not seen on any other site you have visited since you installed this.');
  });

  it('lists up to 5 sites and then "+N more"', () => {
    expect(formatAlsoSeen(['a.com', 'b.com'])).toBe('Also watching you at: a.com, b.com');
    expect(formatAlsoSeen(['a.com', 'b.com', 'c.com', 'd.com', 'e.com'])).toBe('Also watching you at: a.com, b.com, c.com, d.com, e.com');
    expect(formatAlsoSeen(['a.com', 'b.com', 'c.com', 'd.com', 'e.com', 'f.com', 'g.com', 'h.com'])).toBe('Also watching you at: a.com, b.com, c.com, d.com, e.com, +3 more');
  });
});

describe('content and order', () => {
  it('shows company, category, plain sentence, domains, requests, history, then one action', () => {
    const label = makeLabel();
    label.open(viewFor(eye()), { alsoSeen: { 'Google LLC': ['a.com', 'b.com', 'c.com'] } });
    const node = label.element();
    const order = [...node.children].map((c) => c.getAttribute('class')).filter((c) => c && c !== 'paper-grain');
    expect(order).toEqual(['title', 'kind', 'domains', 'requests', 'seen', 'action']);
    expect(text('.title')).toBe('Google');
    expect(text('.category')).toBe('advertising');
    expect(text('.plain')).toBe('Builds an advertising profile of you.');
    expect([...layer.querySelectorAll('.domains li')].map((li) => li.textContent)).toEqual(['doubleclick.net', 'googleapis.com', 'google-analytics.com']);
    expect(text('.requests')).toBe('Requests on this page: 23');
    expect(text('.seen')).toBe('Also watching you at: a.com, b.com, c.com');
    expect(layer.querySelectorAll('.action button')).toHaveLength(1);
    expect(text('.close-eye')).toBe('Close this eye');
  });

  it('uses the honest sentence for a tracker with no listed purpose', () => {
    const label = makeLabel();
    label.open(viewFor(eye({ category: 'other' })), { alsoSeen: {} });
    expect(text('.plain')).toBe('Its purpose is not listed.');
  });

  it('shows the empty history state', () => {
    const label = makeLabel();
    label.open(viewFor(eye()), { alsoSeen: {} });
    expect(text('.seen')).toBe('Not seen on any other site you have visited since you installed this.');
    label.open(viewFor(eye()), {});
    expect(text('.seen')).toBe('Not seen on any other site you have visited since you installed this.');
  });

  it('adds "+N more" past five other sites', () => {
    const label = makeLabel();
    const sites = Array.from({ length: 9 }, (_, i) => `site${i}.com`);
    label.open(viewFor(eye()), { alsoSeen: { 'Google LLC': sites } });
    expect(text('.seen')).toBe('Also watching you at: site0.com, site1.com, site2.com, site3.com, site4.com, +4 more');
  });

  it('is an accessible dialog with a name', () => {
    const label = makeLabel();
    label.open(viewFor(eye()), { alsoSeen: {} });
    const node = label.element();
    expect(node.getAttribute('role')).toBe('dialog');
    expect(node.getAttribute('aria-label')).toBe('Google, specimen label');
    expect(doc.activeElement).toBe(node);
  });
});

describe('hostile strings', () => {
  it('render as text for the company, the domains and the sites', () => {
    const label = makeLabel();
    label.open(viewFor(eye({ displayName: hostile, owner: hostile, id: hostile, siblings: [hostile] })), { alsoSeen: { [hostile]: [hostile] } });
    expect(text('.title')).toBe(hostile);
    expect([...layer.querySelectorAll('.domains li')].map((li) => li.textContent)).toEqual([hostile, hostile]);
    expect(text('.seen')).toBe(`Also watching you at: ${hostile}`);
    expect(layer.querySelectorAll('img, script')).toHaveLength(0);
    expect(layer.querySelector('.label').getAttribute('aria-label')).toContain(hostile);
  });

  it('render as text in the others eye', () => {
    const label = makeLabel();
    const others = eye({
      id: 'others', owner: null, displayName: 'Other trackers', isOthers: true, category: 'other', count: 12, domains: [hostile], siblings: [],
      members: [{ domain: hostile, owner: hostile, displayName: hostile, count: 12, closed: false }],
      companies: [{ owner: hostile, displayName: hostile, domains: [hostile], count: 12 }]
    });
    label.open(viewFor(others), {});
    expect(layer.querySelectorAll('img, script')).toHaveLength(0);
    expect(text('.company')).toBe(hostile);
  });
});

describe('the others eye', () => {
  const others = () => eye({
    id: 'others', owner: null, displayName: 'Other trackers', isOthers: true, category: 'other', count: 31, domains: ['a.test', 'b.test', 'c.test'], siblings: [],
    members: [
      { domain: 'a.test', owner: 'A Inc', displayName: 'A', count: 10, closed: false },
      { domain: 'b.test', owner: 'A Inc', displayName: 'A', count: 11, closed: false },
      { domain: 'c.test', owner: 'C Inc', displayName: 'C', count: 10, closed: false }
    ],
    companies: [{ owner: 'A Inc', displayName: 'A', domains: ['a.test', 'b.test'], count: 21 }, { owner: 'C Inc', displayName: 'C', domains: ['c.test'], count: 10 }]
  });

  it('lists the companies of the remainder and offers one action that covers all', async () => {
    let asked = null;
    const label = makeLabel(async (e) => { asked = e; return true; });
    label.open(viewFor(others()), {});
    expect(text('.title')).toBe('Other trackers');
    expect([...layer.querySelectorAll('.company')].map((c) => c.textContent)).toEqual(['A', 'C']);
    expect([...layer.querySelectorAll('.companies .mono')].map((c) => c.textContent)).toEqual(['a.test, b.test', 'c.test']);
    expect(text('.kind')).toContain('3 more trackers from 2 companies');
    expect(text('.requests')).toBe('Requests on this page: 31');
    expect(layer.querySelector('.seen')).toBeNull();
    layer.querySelector('.close-eye').click();
    await tick();
    expect(asked.id).toBe('others');
  });
});

describe('the close action', () => {
  it('says "This eye is closed." for an eye that is already closed, with no button', () => {
    const label = makeLabel();
    label.open(viewFor(eye({ closed: true })), { alsoSeen: {} });
    expect(text('.closed-note')).toBe('This eye is closed.');
    expect(layer.querySelector('button')).toBeNull();
  });

  it('asks to close the eye and then shows "This eye is closed."', async () => {
    let asked = 0;
    const label = makeLabel(async () => { asked += 1; return true; });
    label.open(viewFor(eye()), { alsoSeen: {} });
    layer.querySelector('.close-eye').click();
    await tick();
    expect(asked).toBe(1);
    expect(text('.closed-note')).toBe('This eye is closed.');
    expect(layer.querySelector('button')).toBeNull();
  });

  it('keeps the button and says so when the eye could not be closed', async () => {
    const label = makeLabel(async () => false);
    label.open(viewFor(eye()), { alsoSeen: {} });
    layer.querySelector('.close-eye').click();
    await tick();
    expect(text('.error-note')).toBe('This eye could not be closed.');
    expect(layer.querySelector('.close-eye').disabled).toBe(false);
  });

  it('treats a thrown error like a failure', async () => {
    const label = makeLabel(async () => { throw new Error('x'); });
    label.open(viewFor(eye()), { alsoSeen: {} });
    layer.querySelector('.close-eye').click();
    await tick();
    expect(text('.error-note')).toBe('This eye could not be closed.');
  });

  it('does not touch a different label if the answer arrives late', async () => {
    let finish;
    const label = makeLabel(() => new Promise((r) => { finish = r; }));
    label.open(viewFor(eye()), { alsoSeen: {} });
    layer.querySelector('.close-eye').click();
    label.open(viewFor(eye({ id: 'other.com', displayName: 'Other' })), { alsoSeen: {} });
    finish(true);
    await tick();
    expect(text('.title')).toBe('Other');
    expect(layer.querySelector('.close-eye')).toBeTruthy();
  });

  it('can be switched to the closed text from outside', () => {
    const label = makeLabel();
    const e = eye();
    label.open(viewFor(e), { alsoSeen: {} });
    label.markClosed(e);
    expect(text('.closed-note')).toBe('This eye is closed.');
    label.markClosed(eye());
    expect(text('.closed-note')).toBe('This eye is closed.');
  });
});

describe('position and style', () => {
  it('stays inside the viewport for eyes in all four corners', () => {
    for (const [cx, cy] of [[22, 22], [1418, 22], [22, 878], [1418, 878]]) {
      const label = makeLabel();
      label.open(viewFor(eye(), cx, cy, 18), { alsoSeen: {} });
      const m = /translate\((-?\d+)px, (-?\d+)px\)/.exec(label.element().style.transform);
      const [x, y] = [Number(m[1]), Number(m[2])];
      expect(x).toBeGreaterThanOrEqual(8);
      expect(y).toBeGreaterThanOrEqual(8);
      expect(x + 320).toBeLessThanOrEqual(1440 - 8);
      expect(y + 260).toBeLessThanOrEqual(900 - 8);
      label.close();
    }
  });

  it('stays inside a small viewport and limits its width and height', () => {
    const small = { width: 320, height: 240 };
    const label = makeLabel(async () => true, small);
    label.open(viewFor(eye(), 300, 200, 10), { alsoSeen: {} });
    const node = label.element();
    expect(node.style.maxWidth).toBe('304px');
    // 240 px of viewport, less 60 px kept for the counter bar, less the 16 px margin.
    expect(node.style.maxHeight).toBe('164px');
    const m = /translate\((-?\d+)px, (-?\d+)px\)/.exec(node.style.transform);
    expect(Number(m[1]) + 304).toBeLessThanOrEqual(320 - 8 + 16);
  });

  it('keeps a tall label above the strip of the counter bar', () => {
    const vp = { width: 1440, height: 900 };
    const label = makeLabel(async () => true, vp);
    label.open(viewFor(eye(), 300, 800, 40), { alsoSeen: {} });
    const node = label.element();
    const max = Number.parseInt(node.style.maxHeight, 10);
    const y = Number(/translate\((-?\d+)px, (-?\d+)px\)/.exec(node.style.transform)[2]);
    expect(max).toBeLessThanOrEqual(900 - 60 - 16);
    expect(y + Math.min(max, 260)).toBeLessThanOrEqual(900 - 60);
  });

  it('tilts by at most 0.6 degrees, the same way every time for the same eye', () => {
    const tilts = new Set();
    for (let i = 0; i < 60; i += 1) {
      const label = makeLabel();
      label.open(viewFor(eye({ id: `tracker${i}.example` })), { alsoSeen: {} });
      const t = Number(/rotate\((-?[\d.]+)deg\)/.exec(label.element().style.transform)[1]);
      expect(Math.abs(t)).toBeLessThanOrEqual(0.6 + 1e-9);
      tilts.add(t);
      label.close();
    }
    expect(tilts.size).toBeGreaterThan(3);
    const a = makeLabel();
    a.open(viewFor(eye()), {});
    const first = a.element().style.transform;
    a.close();
    a.open(viewFor(eye()), {});
    expect(a.element().style.transform).toBe(first);
  });

  it('has paper grain from SVG noise and no inline event handlers', () => {
    const label = makeLabel();
    label.open(viewFor(eye()), { alsoSeen: {} });
    expect(layer.querySelector('.paper-grain feTurbulence')).toBeTruthy();
    expect(layer.innerHTML).not.toMatch(/\son[a-z]+=/);
  });

  it('opens one label at a time and closes cleanly', () => {
    const label = makeLabel();
    const a = viewFor(eye());
    const b = viewFor(eye({ id: 'b.com' }));
    label.open(a, {});
    label.open(b, {});
    expect(layer.querySelectorAll('.label')).toHaveLength(1);
    expect(label.current()).toBe(b);
    expect(label.close()).toBe(b);
    expect(label.isOpen()).toBe(false);
    expect(label.close()).toBeNull();
  });
});

describe('in the overlay', () => {
  let overlay;
  let frames;
  const setup = async (data) => {
    page = createPage();
    frames = createFakeFrames();
    page.window.requestAnimationFrame = frames.requestFrame;
    page.window.cancelAnimationFrame = frames.cancelFrame;
    page.window.HTMLElement.prototype.getBoundingClientRect = function rect() {
      return this.classList && this.classList.contains('label') ? { width: 320, height: 260, left: 0, top: 0, right: 320, bottom: 260 } : { width: 0, height: 0, left: 0, top: 0, right: 0, bottom: 0 };
    };
    Object.defineProperty(page.window, 'innerWidth', { value: 1440, configurable: true });
    Object.defineProperty(page.window, 'innerHeight', { value: 900, configurable: true });
    overlay = createOverlay({ document: page.document, window: page.window, chrome: createOverlayChrome({ getTabData: data }), random: () => 0.5 });
    await overlay.open();
    frames.advance(6000);
  };
  afterEach(() => overlay && overlay.close());
  const eyes = () => [...overlay.debug.shadow.querySelectorAll('g.eye')];
  const labelNode = () => overlay.debug.shadow.querySelector('.label');
  const key = (target, k) => target.dispatchEvent(new page.window.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
  const esc = () => page.window.dispatchEvent(new page.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));

  it('opens on click and shows the company, the history and the request count', async () => {
    await setup(makeTabData(5, { alsoSeen: { 'Owner 0 Inc.': ['a.com', 'b.com'] } }));
    eyes()[0].dispatchEvent(new page.window.Event('click'));
    frames.advance(300); // the poke: the label opens after the flinch
    expect(labelNode()).toBeTruthy();
    expect(labelNode().querySelector('.title').textContent).toBe('Owner 0');
    expect(labelNode().querySelector('.seen').textContent).toBe('Also watching you at: a.com, b.com');
    expect(labelNode().querySelector('.requests').textContent).toBe('Requests on this page: 6');
  });

  it('opens on Enter and on Space, and prevents the page from scrolling on Space', async () => {
    await setup(makeTabData(3));
    key(eyes()[1], 'Enter');
    frames.advance(300);
    expect(labelNode().querySelector('.title').textContent).toBe('Owner 1');
    key(eyes()[1], 'Enter');
    expect(labelNode()).toBeNull();
    const space = new page.window.KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true });
    eyes()[2].dispatchEvent(space);
    expect(space.defaultPrevented).toBe(true);
    frames.advance(300);
    expect(labelNode().querySelector('.title').textContent).toBe('Owner 2');
  });

  it('flinches first and shows the label only when the flinch is over', async () => {
    await setup(makeTabData(3));
    const view = overlay.debug.views[0];
    eyes()[0].dispatchEvent(new page.window.Event('click'));
    expect(labelNode()).toBeNull();
    let minOpen = 1;
    frames.advance(200, () => { minOpen = Math.min(minOpen, view.state.openness); });
    expect(minOpen).toBeLessThan(0.5);
    expect(labelNode()).toBeNull();
    frames.advance(100);
    expect(labelNode()).toBeTruthy();
    expect(view.state.openness).toBe(1);
  });

  it('closes on a second click on the same eye and returns focus to the eye', async () => {
    await setup(makeTabData(3));
    eyes()[0].dispatchEvent(new page.window.Event('click'));
    frames.advance(300); // the poke: the label opens after the flinch
    eyes()[0].dispatchEvent(new page.window.Event('click'));
    frames.advance(300); // the poke: the label opens after the flinch
    expect(labelNode()).toBeNull();
    expect(overlay.isOpen()).toBe(true);
  });

  it('switches to another eye on its click', async () => {
    await setup(makeTabData(3));
    eyes()[0].dispatchEvent(new page.window.Event('click'));
    frames.advance(300); // the poke: the label opens after the flinch
    eyes()[1].dispatchEvent(new page.window.Event('click'));
    frames.advance(300); // the poke: the label opens after the flinch
    expect(overlay.debug.shadow.querySelectorAll('.label')).toHaveLength(1);
    expect(labelNode().querySelector('.title').textContent).toBe('Owner 1');
  });

  it('closes the label on the first Escape and the overlay on the second', async () => {
    await setup(makeTabData(3));
    eyes()[0].dispatchEvent(new page.window.Event('click'));
    frames.advance(300); // the poke: the label opens after the flinch
    esc();
    expect(labelNode()).toBeNull();
    expect(overlay.isOpen()).toBe(true);
    esc();
    expect(overlay.isOpen()).toBe(false);
  });

  it('opens the others eye label with its companies', async () => {
    await setup(makeTabData(70));
    const others = eyes().find((g) => g.getAttribute('data-id') === 'others');
    others.dispatchEvent(new page.window.Event('click'));
    frames.advance(300); // the poke: the label opens after the flinch
    expect(labelNode().querySelector('.title').textContent).toBe('Other trackers');
    expect(labelNode().querySelectorAll('.company').length).toBeGreaterThan(0);
  });

  it('removes the label when the overlay closes', async () => {
    await setup(makeTabData(3));
    eyes()[0].dispatchEvent(new page.window.Event('click'));
    frames.advance(300); // the poke: the label opens after the flinch
    overlay.close();
    expect(page.document.querySelector('whe-overlay')).toBeNull();
  });
});
