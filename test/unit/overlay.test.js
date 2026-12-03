import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createOverlay, start } from '../../src/content/overlay.js';
import { createPage, createOverlayChrome, emptyData, tick, makeTabData } from '../fixtures/dom.js';
import { layoutProblems } from '../fixtures/layout-check.js';
import { createFakeFrames } from '../fixtures/frames.js';

let page;
let chrome;
let overlay;
const query = (sel) => overlay.debug.shadow.querySelector(sel);

beforeEach(() => {
  page = createPage();
  chrome = createOverlayChrome({ getTabData: emptyData });
  overlay = createOverlay({ document: page.document, window: page.window, chrome });
});

afterEach(() => overlay.close());

describe('opening', () => {
  it('adds exactly one host element to the document element', async () => {
    const before = page.document.documentElement.children.length;
    await overlay.open();
    expect(page.document.documentElement.children.length).toBe(before + 1);
    expect(page.document.querySelectorAll('whe-overlay')).toHaveLength(1);
    expect(overlay.isOpen()).toBe(true);
  });

  it('uses a closed shadow root: the page cannot reach it', async () => {
    await overlay.open();
    const host = page.document.querySelector('whe-overlay');
    expect(host.shadowRoot).toBeNull();
    expect(overlay.debug.shadow).toBeTruthy();
    expect(host.childNodes).toHaveLength(0);
  });

  it('puts all styles and nodes inside the shadow root and none in the page', async () => {
    await overlay.open();
    expect(page.document.querySelectorAll('style')).toHaveLength(0);
    expect(query('style').textContent).toContain('backdrop-filter: saturate(0.4) brightness(0.22)');
    expect(query('.dim')).toBeTruthy();
    expect(query('.vignette')).toBeTruthy();
    expect(query('.grain feTurbulence')).toBeTruthy();
    expect(query('.bar')).toBeTruthy();
  });

  it('is fixed, topmost and not a filter on the body', async () => {
    await overlay.open();
    const host = page.document.querySelector('whe-overlay');
    expect(host.style.getPropertyValue('position')).toBe('fixed');
    expect(host.style.getPropertyValue('z-index')).toBe('2147483647');
    expect(page.document.body.getAttribute('style')).toBeNull();
    expect(page.document.documentElement.getAttribute('style')).toBeNull();
  });

  it('asks the service worker for the tab data once', async () => {
    await overlay.open();
    await overlay.open();
    expect(chrome.runtime.sent).toEqual([{ type: 'getTabData' }]);
  });

  it('fades the scene in on the next frame', async () => {
    await overlay.open();
    expect(query('.root').classList.contains('visible')).toBe(false);
    await new Promise((r) => page.window.requestAnimationFrame(() => r()));
    await tick();
    expect(query('.root').classList.contains('visible')).toBe(true);
  });

  it('marks the root as reduced when the user prefers reduced motion', async () => {
    page.window.matchMedia = (q) => ({ matches: q.includes('reduce'), addEventListener() {}, removeEventListener() {} });
    await overlay.open();
    expect(query('.root').classList.contains('reduced')).toBe(true);
  });
});

describe('the empty scene', () => {
  it('shows the dimmed room with the message and no eyes', async () => {
    await overlay.open();
    expect(query('.empty').textContent).toBe('No known trackers contacted this page.');
    expect(query('.counter').textContent).toBe('No known trackers contacted this page.');
    expect(overlay.debug.shadow.querySelectorAll('.eye')).toHaveLength(0);
  });

  it('also shows the empty scene when the service worker does not answer', async () => {
    chrome.runtime.sendMessage = async () => { throw new Error('no worker'); };
    await overlay.open();
    expect(query('.empty')).toBeTruthy();
  });

  it('shows the empty scene for an unexpected reply', async () => {
    chrome.runtime.sendMessage = async () => undefined;
    await overlay.open();
    expect(query('.counter').textContent).toBe('No known trackers contacted this page.');
  });
});

describe('closing', () => {
  it('removes the host and leaves the page exactly as it was', async () => {
    const before = page.document.documentElement.outerHTML;
    await overlay.open();
    expect(page.document.documentElement.outerHTML).not.toBe(before);
    overlay.close();
    expect(page.document.documentElement.outerHTML).toBe(before);
    expect(overlay.isOpen()).toBe(false);
  });

  it('closes on "Done"', async () => {
    await overlay.open();
    query('.done').click();
    expect(page.document.querySelector('whe-overlay')).toBeNull();
  });

  it('closes on Escape and removes its key listener', async () => {
    await overlay.open();
    const event = new page.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    page.window.dispatchEvent(event);
    expect(page.document.querySelector('whe-overlay')).toBeNull();
    expect(event.defaultPrevented).toBe(true);
    // A later Escape does nothing and does not throw.
    page.window.dispatchEvent(new page.window.KeyboardEvent('keydown', { key: 'Escape' }));
  });

  it('ignores other keys', async () => {
    await overlay.open();
    page.window.dispatchEvent(new page.window.KeyboardEvent('keydown', { key: 'a' }));
    expect(overlay.isOpen()).toBe(true);
  });

  it('gives focus back to the element that had it', async () => {
    const field = page.document.getElementById('field');
    field.focus();
    await overlay.open();
    expect(page.document.activeElement).not.toBe(field);
    overlay.close();
    expect(page.document.activeElement).toBe(field);
  });

  it('does nothing when closed twice, and a late reply after closing does not throw', async () => {
    let answer;
    chrome.runtime.sendMessage = () => new Promise((resolve) => { answer = resolve; });
    const opening = overlay.open();
    overlay.close();
    overlay.close();
    answer(emptyData);
    await opening;
    expect(page.document.querySelector('whe-overlay')).toBeNull();
  });
});

describe('toggle', () => {
  it('a second toggle closes the overlay, and a third opens it again', async () => {
    await overlay.toggle();
    expect(overlay.isOpen()).toBe(true);
    await overlay.toggle();
    expect(overlay.isOpen()).toBe(false);
    await overlay.toggle();
    expect(overlay.isOpen()).toBe(true);
    expect(page.document.querySelectorAll('whe-overlay')).toHaveLength(1);
  });
});

describe('start', () => {
  it('listens for toggle messages from this extension only, and initializes once', async () => {
    const scope = page.window;
    scope.chrome = chrome;
    start(scope);
    start(scope);
    expect(chrome.runtime.onMessage.listenerCount).toBe(1);
    chrome.runtime.onMessage.emit({ type: 'toggle' }, { id: 'someone-else' });
    await tick();
    expect(page.document.querySelector('whe-overlay')).toBeNull();
    chrome.runtime.onMessage.emit({ type: 'other' }, { id: 'test-extension-id' });
    await tick();
    expect(page.document.querySelector('whe-overlay')).toBeNull();
    chrome.runtime.onMessage.emit({ type: 'toggle' }, { id: 'test-extension-id' });
    await tick();
    expect(page.document.querySelectorAll('whe-overlay')).toHaveLength(1);
    chrome.runtime.onMessage.emit({ type: 'toggle' }, { id: 'test-extension-id' });
    await tick();
    expect(page.document.querySelector('whe-overlay')).toBeNull();
  });
});

describe('rendering the scene', () => {
  const setViewport = (w, h) => {
    Object.defineProperty(page.window, 'innerWidth', { value: w, configurable: true });
    Object.defineProperty(page.window, 'innerHeight', { value: h, configurable: true });
  };
  const open = async (data, w = 1440, h = 900) => {
    setViewport(w, h);
    chrome = createOverlayChrome({ getTabData: data });
    overlay = createOverlay({ document: page.document, window: page.window, chrome });
    await overlay.open();
  };
  const transforms = () => [...overlay.debug.shadow.querySelectorAll('g.eye')].map((g) => g.getAttribute('transform'));

  it('draws one eye per tracker with a name, and the true counter', async () => {
    await open(makeTabData(12));
    const eyes = overlay.debug.shadow.querySelectorAll('g.eye');
    expect(eyes).toHaveLength(12);
    expect(eyes[0].getAttribute('aria-label')).toMatch(/^Owner 0, advertising, 13 requests\. Press Enter for details\.$/);
    expect(query('.counter').textContent).toBe('12 eyes on this page \u00b7 5 companies');
    expect(query('.empty')).toBeNull();
  });

  it('draws 60 eyes plus an others eye for 100 trackers, and still counts 100', async () => {
    await open(makeTabData(100));
    expect(overlay.debug.shadow.querySelectorAll('g.eye')).toHaveLength(61);
    expect(overlay.debug.shadow.querySelectorAll('g.eye[data-id="others"]')).toHaveLength(1);
    expect(query('.counter').textContent).toBe('100 eyes on this page \u00b7 5 companies');
  });

  it('shows closed eyes as seams and counts them as closed', async () => {
    await open(makeTabData(4, { closed: ['t0.example', 't1.example'] }));
    expect(query('.counter').textContent).toBe('2 of 4 eyes open \u00b7 4 companies');
    expect(overlay.debug.shadow.querySelectorAll('g.eye[data-closed="true"]')).toHaveLength(2);
  });

  it('lays eyes out inside the viewport, clear of the bar and of each other', async () => {
    await open(makeTabData(37), 1440, 900);
    const { layout } = overlay.debug;
    const bar = overlay.debug.views && { x: (1440 - 560) / 2 - 8, y: 900 - 8 - 44 - 8, width: 576, height: 60 };
    expect(layoutProblems(layout, { width: 1440, height: 900 }, bar)).toEqual([]);
    expect(layout.eyes).toHaveLength(37);
  });

  it('gives the same arrangement for the same site, and a different one for another site', async () => {
    await open(makeTabData(20, { site: 'one.test' }));
    const first = transforms();
    overlay.close();
    await open(makeTabData(20, { site: 'one.test' }));
    expect(transforms()).toEqual(first);
    overlay.close();
    await open(makeTabData(20, { site: 'two.test' }));
    expect(transforms()).not.toEqual(first);
  });

  it('sets the svg view box to the viewport', async () => {
    await open(makeTabData(3), 800, 600);
    expect(query('.eyes').getAttribute('viewBox')).toBe('0 0 800 600');
  });

  it('lays the eyes out again on resize, deterministically', async () => {
    await open(makeTabData(25), 1440, 900);
    const before = transforms();
    setViewport(700, 500);
    page.window.dispatchEvent(new page.window.Event('resize'));
    await new Promise((r) => page.window.requestAnimationFrame(() => r()));
    const after = transforms();
    expect(after).toHaveLength(25);
    expect(after).not.toEqual(before);
    expect(query('.eyes').getAttribute('viewBox')).toBe('0 0 700 500');
    expect(layoutProblems(overlay.debug.layout, { width: 700, height: 500 }, { x: 70 - 8, y: 500 - 8 - 44 - 8, width: 576, height: 60 })).toEqual([]);
    // Going back gives the first arrangement again.
    setViewport(1440, 900);
    page.window.dispatchEvent(new page.window.Event('resize'));
    await new Promise((r) => page.window.requestAnimationFrame(() => r()));
    expect(transforms()).toEqual(before);
  });

  it('does not touch the page when it has drawn many eyes, and removes everything on close', async () => {
    const before = page.document.documentElement.outerHTML;
    await open(makeTabData(61));
    overlay.close();
    expect(page.document.documentElement.outerHTML).toBe(before);
  });

  it('ignores resize events after closing', async () => {
    await open(makeTabData(5));
    overlay.close();
    expect(() => page.window.dispatchEvent(new page.window.Event('resize'))).not.toThrow();
  });
});

describe('motion wiring', () => {
  let frames;
  const setup = async ({ reduced = false, n = 6, random = () => 0.5 } = {}) => {
    frames = createFakeFrames();
    page.window.requestAnimationFrame = frames.requestFrame;
    page.window.cancelAnimationFrame = frames.cancelFrame;
    Object.defineProperty(page.window, 'innerWidth', { value: 1440, configurable: true });
    Object.defineProperty(page.window, 'innerHeight', { value: 900, configurable: true });
    if (reduced) page.window.matchMedia = (q) => ({ matches: q.includes('reduce'), addEventListener() {}, removeEventListener() {} });
    chrome = createOverlayChrome({ getTabData: makeTabData(n) });
    overlay = createOverlay({ document: page.document, window: page.window, chrome, random });
    await overlay.open();
  };
  const eyes = () => [...overlay.debug.shadow.querySelectorAll('g.eye')];

  it('starts one animation loop in which the room sleeps, a few eyes wake, and a still cursor wakes them all', async () => {
    await setup({ n: 12 });
    expect(overlay.debug.motion.isRunning()).toBe(true);
    // The overlay's own fade-in frame, plus the single motion frame.
    expect(frames.pending()).toBeLessThanOrEqual(2);
    expect(overlay.debug.views.every((v) => v.state.openness === 0)).toBe(true);
    frames.advance(1900);
    const open = overlay.debug.views.filter((v) => v.state.openness > 0.01).length;
    expect(open).toBeLessThanOrEqual(3);
    frames.advance(6000);
    expect(overlay.debug.motion.debug.anims.every((a) => a.mode === 'live')).toBe(true);
    expect(overlay.debug.views.filter((v) => v.state.openness > 0.01).length).toBe(12);
  });

  it('moves the pupils with the pointer, inside their ellipse', async () => {
    await setup({ n: 4 });
    frames.advance(6000);
    page.window.dispatchEvent(new page.window.Event('pointermove'));
    const move = new page.window.MouseEvent('pointermove', { clientX: 1400, clientY: 20 });
    page.window.dispatchEvent(move);
    frames.advance(1500);
    for (const v of overlay.debug.views) {
      expect((v.state.lookX / 0.32) ** 2 + (v.state.lookY / 0.18) ** 2).toBeLessThanOrEqual(1 + 1e-9);
    }
    expect(overlay.debug.views.some((v) => v.state.lookX !== 0)).toBe(true);
  });

  it('widens an eye on hover and on focus', async () => {
    await setup({ n: 3 });
    frames.advance(6000);
    const [first, second] = eyes();
    first.dispatchEvent(new page.window.Event('pointerenter'));
    frames.advance(300);
    expect(first.getAttribute('transform')).not.toBe(overlay.debug.views[0].node.getAttribute('data-none'));
    expect(overlay.debug.views[0].state.scale).toBeCloseTo(1.12, 3);
    first.dispatchEvent(new page.window.Event('pointerleave'));
    second.dispatchEvent(new page.window.Event('focus'));
    frames.advance(300);
    expect(overlay.debug.views[0].state.scale).toBe(1);
    expect(overlay.debug.views[1].state.scale).toBeCloseTo(1.12, 3);
    second.dispatchEvent(new page.window.Event('blur'));
    frames.advance(300);
    expect(overlay.debug.views[1].state.scale).toBe(1);
  });

  it('pauses while the document is hidden and resumes when it is visible again', async () => {
    await setup({ n: 3 });
    frames.advance(500);
    Object.defineProperty(page.document, 'hidden', { value: true, configurable: true });
    page.document.dispatchEvent(new page.window.Event('visibilitychange'));
    expect(overlay.debug.motion.isRunning()).toBe(false);
    const before = overlay.debug.motion.debug.clock;
    frames.advance(5000);
    expect(overlay.debug.motion.debug.clock).toBe(before);
    Object.defineProperty(page.document, 'hidden', { value: false, configurable: true });
    page.document.dispatchEvent(new page.window.Event('visibilitychange'));
    expect(overlay.debug.motion.isRunning()).toBe(true);
  });

  it('stays paused when opened in a hidden tab', async () => {
    Object.defineProperty(page.document, 'hidden', { value: true, configurable: true });
    await setup({ n: 3 });
    expect(overlay.debug.motion.isRunning()).toBe(false);
  });

  it('stops the loop and removes the listeners when closed', async () => {
    await setup({ n: 3 });
    const motion = overlay.debug.motion;
    overlay.close();
    expect(motion.isRunning()).toBe(false);
    frames.advance(1000);
    expect(frames.pending()).toBe(0);
  });

  it('with reduced motion shows every eye half open at once, never blinks and does not drift', async () => {
    await setup({ n: 15, reduced: true });
    expect(overlay.debug.views.every((v) => v.state.openness === 0.5)).toBe(true);
    expect(overlay.debug.shadow.querySelector('.root').classList.contains('reduced')).toBe(true);
    let min = 1;
    frames.advance(60000, () => overlay.debug.views.forEach((v) => { min = Math.min(min, v.state.openness); }));
    expect(min).toBe(0.5);
    expect(overlay.debug.motion.debug.blinkLog).toEqual([]);
    expect(overlay.debug.views.every((v) => v.state.lookX === 0 && v.state.lookY === 0)).toBe(true);
  });
});
