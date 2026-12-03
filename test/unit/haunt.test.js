import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createOverlay } from '../../src/content/overlay.js';
import { createPage, createOverlayChrome, makeTabData, tick } from '../fixtures/dom.js';
import { createFakeFrames } from '../fixtures/frames.js';

let page;
let chrome;
let overlay;
let frames;

const eyes = () => [...overlay.debug.shadow.querySelectorAll('g.eye')];
const label = () => overlay.debug.shadow.querySelector('.label');
const counter = () => overlay.debug.shadow.querySelector('.counter').textContent;
const click = (node) => node.dispatchEvent(new page.window.Event('click'));
const flush = async () => { await tick(); await tick(); };
const move = (x, y) => page.window.dispatchEvent(new page.window.MouseEvent('pointermove', { clientX: x, clientY: y }));
const key = (node, k) => node.dispatchEvent(new page.window.KeyboardEvent('keydown', { key: k, bubbles: true, composed: true, cancelable: true }));
const openCount = () => overlay.debug.views.filter((v) => v.state.openness > 0.5).length;

async function setup({ n = 20, reduced = false } = {}) {
  page = createPage();
  frames = createFakeFrames();
  page.window.requestAnimationFrame = frames.requestFrame;
  page.window.cancelAnimationFrame = frames.cancelFrame;
  page.window.HTMLElement.prototype.getBoundingClientRect = function rect() {
    return this.classList && this.classList.contains('label') ? { width: 320, height: 260, left: 0, top: 0, right: 320, bottom: 260 } : { width: 0, height: 0, left: 0, top: 0, right: 0, bottom: 0 };
  };
  if (reduced) page.window.matchMedia = (q) => ({ matches: q.includes('reduce'), addEventListener() {}, removeEventListener() {} });
  Object.defineProperty(page.window, 'innerWidth', { value: 1440, configurable: true });
  Object.defineProperty(page.window, 'innerHeight', { value: 900, configurable: true });
  chrome = createOverlayChrome({
    getTabData: makeTabData(n),
    block: (m) => ({ results: Object.fromEntries(m.domains.map((d) => [d, true])) }),
    openOptions: { ok: true }
  });
  overlay = createOverlay({ document: page.document, window: page.window, chrome, random: () => 0.5 });
  await overlay.open();
}

afterEach(() => overlay && overlay.close());

describe('a sleeping room', () => {
  beforeEach(() => setup({ n: 30 }));

  it('starts with every eye asleep and the counter unchanged', () => {
    expect(overlay.debug.views.every((v) => v.state.openness === 0)).toBe(true);
    expect(eyes()).toHaveLength(30);
    expect(counter()).toBe('30 eyes on this page \u00b7 5 companies');
  });

  it('keeps eyes shut around a moving cursor, and at most 28% awake', () => {
    const cap = Math.floor(30 * 0.28);
    let most = 0;
    let i = 0;
    frames.advance(40000, (k) => {
      if (k % 15 === 0) { i += 1; move(700 + (i % 9) * 4, 450 + (i % 5) * 3); }
      if (frames.now() > 9000) most = Math.max(most, openCount());
    });
    expect(most).toBeLessThanOrEqual(cap);
    expect(overlay.debug.motion.debug.stillActive).toBe(false);
  });

  it('opens every eye when the cursor rests for two seconds, and shuts the near ones when it moves', () => {
    move(700, 450);
    frames.advance(3600);
    expect(openCount()).toBe(30);
    expect(counter()).toBe('30 eyes on this page \u00b7 5 companies');
    move(720, 460);
    frames.advance(200);
    const near = overlay.debug.views.filter((v) => Math.hypot(v.state.cx - 720, v.state.cy - 460) - v.state.r < 220);
    expect(near.length).toBeGreaterThan(0);
    expect(near.every((v) => v.state.openness === 0)).toBe(true);
    expect(openCount()).toBeGreaterThan(0);
  });
});

describe('prying a sleeping eye open with the pointer', () => {
  beforeEach(() => setup({ n: 10 }));

  it('opens the label only when the prying ends, and keeps the eye open and bloodshot while the label is up', () => {
    const view = overlay.debug.views[3];
    expect(view.state.openness).toBe(0);
    move(view.state.cx, view.state.cy);
    click(eyes()[3]);
    frames.advance(400);
    expect(label()).toBeNull();
    expect(view.state.openness).toBeGreaterThan(0);
    frames.advance(400);
    expect(label()).not.toBeNull();
    expect(label().querySelector('.title').textContent).toBe(view.eye.displayName);
    let k = 0;
    frames.advance(5000, (i) => { if (i % 20 === 0) { k += 1; move(view.state.cx + (k % 2), view.state.cy); } });
    expect(view.state.openness).toBeGreaterThan(0.8);
    expect(view.state.blood).toBe(1);
    expect(counter()).toBe('10 eyes on this page \u00b7 5 companies');
  });

  it('lets the eye go back to sleep after Escape closes the label', () => {
    const view = overlay.debug.views[3];
    move(view.state.cx, view.state.cy);
    click(eyes()[3]);
    frames.advance(900);
    expect(label()).not.toBeNull();
    page.window.dispatchEvent(new page.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(label()).toBeNull();
    expect(overlay.isOpen()).toBe(true);
    expect(overlay.debug.motion.debug.held).toBeNull();
    let k = 0;
    frames.advance(2500, (i) => { if (i % 20 === 0) { k += 1; move(view.state.cx + (k % 2), view.state.cy); } });
    expect(view.state.openness).toBe(0);
    expect(view.state.blood).toBe(0);
  });

  it('closes a pried eye from its label as before: blocks it and shows "This eye is closed."', async () => {
    const view = overlay.debug.views[4];
    click(eyes()[4]);
    frames.advance(900);
    overlay.debug.shadow.querySelector('.close-eye').click();
    await flush();
    expect(chrome.runtime.sent.filter((m) => m.type === 'block')).toEqual([{ type: 'block', domains: ['t4.example'] }]);
    expect(counter()).toBe('9 of 10 eyes open \u00b7 5 companies');
    expect(overlay.debug.shadow.querySelector('.closed-note').textContent).toBe('This eye is closed.');
    frames.advance(1500);
    expect(view.state.openness).toBe(0);
    expect(view.state.fade).toBe(1);
    expect(view.state.blood).toBe(0);
    expect(eyes()[4].getAttribute('aria-label')).toMatch(/closed/);
    // The sleeping neighbours are not described as closed.
    expect(eyes()[5].getAttribute('aria-label')).not.toMatch(/closed/);
  });

  it('only the latest poke opens a label when two eyes are poked in a row', () => {
    click(eyes()[1]);
    frames.advance(200);
    click(eyes()[2]);
    frames.advance(1000);
    expect(overlay.debug.shadow.querySelectorAll('.label')).toHaveLength(1);
    expect(label().querySelector('.title').textContent).toBe(overlay.debug.views[2].eye.displayName);
    expect(overlay.debug.motion.debug.held).toBe(overlay.debug.views[2]);
  });

  it('a second click on the same eye closes the label and lets the eye go', () => {
    click(eyes()[6]);
    frames.advance(900);
    click(eyes()[6]);
    expect(label()).toBeNull();
    expect(overlay.debug.motion.debug.held).toBeNull();
  });
});

describe('keyboard', () => {
  beforeEach(() => setup({ n: 10 }));

  it('reaches every sleeping eye with the same name, parts it on focus and pries it open on Enter', () => {
    const list = eyes();
    expect(list.every((n) => n.getAttribute('tabindex') === '0' && n.getAttribute('role') === 'button')).toBe(true);
    const view = overlay.debug.views[2];
    move(view.state.cx, view.state.cy);
    frames.advance(300);
    key(list[2], 'Tab');
    list[2].dispatchEvent(new page.window.Event('focus'));
    frames.advance(1500);
    expect(view.state.openness).toBeGreaterThan(0.5);
    expect(view.state.openness).toBeLessThan(0.7);
    key(list[2], 'Enter');
    frames.advance(1000);
    expect(label()).not.toBeNull();
    expect(label().querySelector('.title').textContent).toBe(view.eye.displayName);
  });
});

describe('focus that follows a mouse click', () => {
  beforeEach(() => setup({ n: 10 }));

  it('does not part a sleeping eye, so the eye beside the cursor stays shut after the label closes', () => {
    const view = overlay.debug.views[3];
    move(view.state.cx, view.state.cy);
    page.window.dispatchEvent(new page.window.Event('pointerdown'));
    eyes()[3].dispatchEvent(new page.window.Event('focus'));
    frames.advance(1500);
    expect(view.state.openness).toBe(0);
  });
});

describe('reduced motion', () => {
  beforeEach(() => setup({ n: 10, reduced: true }));

  it('shows every eye half open, never wakes or snaps them, and opens the label at once', () => {
    expect(overlay.debug.views.every((v) => v.state.openness === 0.5)).toBe(true);
    let k = 0;
    frames.advance(8000, (i) => { if (i % 20 === 0) { k += 1; move(300 + (k % 7) * 50, 300); } });
    expect(overlay.debug.views.every((v) => v.state.openness === 0.5)).toBe(true);
    click(eyes()[3]);
    expect(label()).not.toBeNull();
    frames.advance(200);
    expect(overlay.debug.views[3].state.openness).toBe(0.5);
    expect(overlay.debug.views[3].state.blood).toBe(1);
  });
});

describe('closing everything with sleeping eyes', () => {
  beforeEach(() => setup({ n: 12 }));

  it('still shuts every eye in a wave and ends calm, with the counter as before', async () => {
    overlay.debug.shadow.querySelector('.close-all').click();
    await flush();
    frames.advance(5000);
    expect(overlay.debug.views.every((v) => v.state.openness === 0 && v.state.fade === 1)).toBe(true);
    expect(counter()).toBe('All 12 eyes are closed.');
    expect(overlay.debug.shadow.querySelector('.root').classList.contains('deeper')).toBe(true);
    // Nothing wakes again afterwards.
    frames.advance(20000);
    expect(overlay.debug.views.every((v) => v.state.openness === 0)).toBe(true);
  });
});
