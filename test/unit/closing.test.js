import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createOverlay } from '../../src/content/overlay.js';
import { createPage, createOverlayChrome, makeTabData, tick } from '../fixtures/dom.js';
import { createFakeFrames } from '../fixtures/frames.js';

let page;
let chrome;
let overlay;
let frames;
let blockReply;

const counter = () => overlay.debug.shadow.querySelector('.counter').textContent;
const eyes = () => [...overlay.debug.shadow.querySelectorAll('g.eye')];
const click = (node) => node.dispatchEvent(new page.window.Event('click'));
const flush = async () => { await tick(); await tick(); };
const blocks = () => chrome.runtime.sent.filter((m) => m.type === 'block');

async function setup(data, reply) {
  page = createPage();
  frames = createFakeFrames();
  page.window.requestAnimationFrame = frames.requestFrame;
  page.window.cancelAnimationFrame = frames.cancelFrame;
  page.window.HTMLElement.prototype.getBoundingClientRect = function rect() {
    return this.classList && this.classList.contains('label') ? { width: 320, height: 260, left: 0, top: 0, right: 320, bottom: 260 } : { width: 0, height: 0, left: 0, top: 0, right: 0, bottom: 0 };
  };
  Object.defineProperty(page.window, 'innerWidth', { value: 1440, configurable: true });
  Object.defineProperty(page.window, 'innerHeight', { value: 900, configurable: true });
  blockReply = reply ?? ((m) => ({ results: Object.fromEntries(m.domains.map((d) => [d, true])) }));
  chrome = createOverlayChrome({ getTabData: data, block: (m) => blockReply(m), openOptions: { ok: true } });
  overlay = createOverlay({ document: page.document, window: page.window, chrome, random: () => 0.5 });
  await overlay.open();
  frames.advance(6000);
}

afterEach(() => overlay && overlay.close());

describe('Close this eye', () => {
  beforeEach(() => setup(makeTabData(5)));

  it('sends one block message for the tracker, then animates the eye shut and updates the counter', async () => {
    click(eyes()[2]);
    frames.advance(300); // the poke: the label opens after the flinch
    overlay.debug.shadow.querySelector('.close-eye').click();
    await flush();
    expect(blocks()).toEqual([{ type: 'block', domains: ['t2.example'] }]);
    expect(counter()).toBe('4 of 5 eyes open \u00b7 5 companies');
    const view = overlay.debug.views[2];
    expect(view.state.openness).toBeGreaterThan(0.9);
    frames.advance(200);
    expect(view.state.openness).toBeLessThan(0.9);
    expect(view.state.openness).toBeGreaterThan(0);
    frames.advance(300);
    expect(view.state.openness).toBe(0);
    frames.advance(500);
    expect(view.state.fade).toBe(1);
    expect(eyes()[2].getAttribute('opacity')).toBe('0.5');
  });

  it('updates the eye\'s accessible name and data-closed when it is closed in this session', async () => {
    expect(eyes()[2].getAttribute('aria-label')).not.toContain('closed');
    click(eyes()[2]);
    frames.advance(300);
    overlay.debug.shadow.querySelector('.close-eye').click();
    await flush();
    expect(eyes()[2].getAttribute('aria-label')).toMatch(/, closed\. Press Enter for details\.$/);
    expect(eyes()[2].getAttribute('data-closed')).toBe('true');
    expect(eyes()[1].getAttribute('aria-label')).not.toContain('closed');
    expect(eyes()[1].getAttribute('data-closed')).toBe('false');
  });

  it('says "This eye is closed." in the label afterwards', async () => {
    click(eyes()[0]);
    frames.advance(300); // the poke: the label opens after the flinch
    overlay.debug.shadow.querySelector('.close-eye').click();
    await flush();
    expect(overlay.debug.shadow.querySelector('.closed-note').textContent).toBe('This eye is closed.');
    expect(overlay.debug.shadow.querySelector('.close-eye')).toBeNull();
  });

  it('leaves the other eyes alone', async () => {
    click(eyes()[2]);
    frames.advance(300); // the poke: the label opens after the flinch
    overlay.debug.shadow.querySelector('.close-eye').click();
    await flush();
    frames.advance(2000);
    expect(overlay.debug.views.filter((v) => v.state.openness === 0)).toHaveLength(1);
  });

  it('keeps the eye open and says so when the block is refused', async () => {
    blockReply = (m) => ({ results: Object.fromEntries(m.domains.map((d) => [d, false])) });
    click(eyes()[1]);
    frames.advance(300); // the poke: the label opens after the flinch
    overlay.debug.shadow.querySelector('.close-eye').click();
    await flush();
    frames.advance(1500);
    expect(overlay.debug.views[1].state.openness).toBeGreaterThan(0.99);
    expect(overlay.debug.shadow.querySelector('.label .error-note').textContent).toBe('This eye could not be closed.');
    expect(overlay.debug.shadow.querySelector('.bar .note').textContent).toBe('This eye could not be closed.');
    expect(counter()).toBe('5 eyes on this page \u00b7 5 companies');
    expect(overlay.debug.shadow.querySelector('.close-eye')).toBeTruthy();
  });

  it('keeps the eye open when the message channel itself fails', async () => {
    blockReply = () => { throw new Error('worker gone'); };
    click(eyes()[1]);
    frames.advance(300); // the poke: the label opens after the flinch
    overlay.debug.shadow.querySelector('.close-eye').click();
    await flush();
    frames.advance(1500);
    expect(overlay.debug.views[1].state.openness).toBeGreaterThan(0.99);
    expect(overlay.debug.shadow.querySelector('.bar .note').textContent).toBe('This eye could not be closed.');
  });

  it('keeps the eye open when the reply is not understood', async () => {
    blockReply = () => undefined;
    click(eyes()[1]);
    frames.advance(300); // the poke: the label opens after the flinch
    overlay.debug.shadow.querySelector('.close-eye').click();
    await flush();
    expect(overlay.debug.shadow.querySelector('.bar .note').textContent).toBe('This eye could not be closed.');
  });

  it('can try again after a failure', async () => {
    blockReply = () => ({ results: { 't1.example': false } });
    click(eyes()[1]);
    frames.advance(300); // the poke: the label opens after the flinch
    overlay.debug.shadow.querySelector('.close-eye').click();
    await flush();
    blockReply = (m) => ({ results: Object.fromEntries(m.domains.map((d) => [d, true])) });
    overlay.debug.shadow.querySelector('.close-eye').click();
    await flush();
    expect(overlay.debug.shadow.querySelector('.closed-note').textContent).toBe('This eye is closed.');
    expect(overlay.debug.shadow.querySelector('.bar .note').textContent).toBe('');
  });
});

describe('Close them all', () => {
  beforeEach(() => setup(makeTabData(6)));
  const closeAll = () => overlay.debug.shadow.querySelector('.close-all');

  it('blocks every open tracker in one message', async () => {
    closeAll().click();
    await flush();
    expect(blocks()).toHaveLength(1);
    expect(blocks()[0].domains).toEqual(['t0.example', 't1.example', 't2.example', 't3.example', 't4.example', 't5.example']);
  });

  it('names every eye as closed once the wave is over', async () => {
    closeAll().click();
    await flush();
    frames.advance(6000);
    for (const g of eyes()) {
      expect(g.getAttribute('aria-label')).toMatch(/, closed\. Press Enter for details\.$/);
      expect(g.getAttribute('data-closed')).toBe('true');
    }
  });

  it('shuts the eyes in a wave: nearer the bar first, each after a delay that grows with its distance', async () => {
    closeAll().click();
    await flush();
    const views = overlay.debug.views;
    const anims = overlay.debug.motion.debug.anims;
    const now = overlay.debug.motion.debug.clock;
    // The bar is bottom center; distance is measured from its middle.
    const bar = overlay.debug.shadow.querySelector('.bar');
    expect(bar).toBeTruthy();
    const dist = views.map((v) => Math.hypot(v.state.cx - 720, v.state.cy - 880));
    const delays = anims.map((a) => a.closeStart - now);
    for (const d of delays) {
      expect(d).toBeGreaterThanOrEqual(0);
      expect(d).toBeLessThanOrEqual(3600 + 60);
    }
    const nearest = dist.indexOf(Math.min(...dist));
    const farthest = dist.indexOf(Math.max(...dist));
    expect(delays[nearest]).toBeLessThan(delays[farthest]);
    // Not a fixed 120 ms step: the gaps follow the geometry.
    const sorted = [...delays].sort((a, b) => a - b);
    const gaps = sorted.slice(1).map((d, i) => d - sorted[i]);
    expect(new Set(gaps.map((g) => Math.round(g))).size).toBeGreaterThan(2);
    // Soon after the click the nearest eye has started closing and the farthest has not.
    frames.advance(delays[nearest] + 120);
    expect(views[nearest].state.openness).toBeLessThan(0.99);
    expect(views[farthest].state.openness).toBeGreaterThan(0.99);
  });

  it('counts down as each eye closes, then reads "All 6 eyes are closed."', async () => {
    closeAll().click();
    await flush();
    const seen = new Set();
    frames.advance(3000, () => seen.add(counter()));
    expect(seen.has('5 of 6 eyes open \u00b7 5 companies')).toBe(true);
    expect(seen.has('2 of 6 eyes open \u00b7 5 companies')).toBe(true);
    expect(counter()).toBe('All 6 eyes are closed.');
    expect(closeAll().disabled).toBe(true);
  });

  it('darkens the room a further step only after the last eye is shut', async () => {
    const root = overlay.debug.shadow.querySelector('.root');
    closeAll().click();
    await flush();
    frames.advance(150);
    expect(root.classList.contains('deeper')).toBe(false);
    frames.advance(3600 + 60 + 500);
    expect(root.classList.contains('deeper')).toBe(true);
  });

  it('ends calm: every eye is a seam at half opacity and nothing keeps moving but the idle drift', async () => {
    closeAll().click();
    await flush();
    frames.advance(5000);
    expect(overlay.debug.views.every((v) => v.state.openness === 0 && v.state.fade === 1)).toBe(true);
    expect(overlay.debug.views.every((v) => v.state.lookX === 0 && v.state.scale === 1)).toBe(true);
  });

  it('leaves everything open and says so when the block fails', async () => {
    blockReply = () => ({ results: {} });
    closeAll().click();
    await flush();
    frames.advance(3000);
    expect(overlay.debug.motion.debug.anims.every((a) => a.mode === 'open')).toBe(true);
    expect(counter()).toBe('6 eyes on this page \u00b7 5 companies');
    expect(overlay.debug.shadow.querySelector('.bar .note').textContent).toBe('The eyes could not be closed.');
    expect(closeAll().disabled).toBe(false);
    expect(overlay.debug.shadow.querySelector('.root').classList.contains('deeper')).toBe(false);
  });

  it('closes only the eyes whose trackers were blocked when the answer is partial', async () => {
    blockReply = (m) => ({ results: Object.fromEntries(m.domains.map((d, i) => [d, i < 4])) });
    closeAll().click();
    await flush();
    frames.advance(3000);
    expect(counter()).toBe('2 of 6 eyes open \u00b7 5 companies');
    expect(overlay.debug.shadow.querySelector('.bar .note').textContent).toBe('Some eyes could not be closed.');
    expect(closeAll().disabled).toBe(false);
  });

  it('ignores a second press while it is running', async () => {
    closeAll().click();
    closeAll().click();
    await flush();
    expect(blocks()).toHaveLength(1);
  });

  it('skips eyes that are already closed', async () => {
    click(eyes()[0]);
    frames.advance(300); // the poke: the label opens after the flinch
    overlay.debug.shadow.querySelector('.close-eye').click();
    await flush();
    frames.advance(1000);
    closeAll().click();
    await flush();
    expect(blocks()[1].domains).toEqual(['t1.example', 't2.example', 't3.example', 't4.example', 't5.example']);
  });

  it('does nothing after the overlay was closed in the meantime', async () => {
    let answer;
    blockReply = () => new Promise((r) => { answer = r; });
    closeAll().click();
    overlay.close();
    answer({ results: { 't0.example': true } });
    await flush();
    expect(page.document.querySelector('whe-overlay')).toBeNull();
  });
});

describe('the others eye', () => {
  it('closes all of its member trackers with one eye', async () => {
    await setup(makeTabData(70));
    const others = eyes().find((g) => g.getAttribute('data-id') === 'others');
    click(others);
    frames.advance(300); // the poke: the label opens after the flinch
    overlay.debug.shadow.querySelector('.close-eye').click();
    await flush();
    const sent = blocks()[0].domains;
    expect(sent).toHaveLength(10);
    expect(sent[0]).toBe('t60.example');
    expect(counter()).toBe('60 of 70 eyes open \u00b7 5 companies');
    frames.advance(1000);
    expect(overlay.debug.views.at(-1).state.openness).toBe(0);
  });

  it('close-them-all includes the hidden trackers behind the others eye', async () => {
    await setup(makeTabData(65));
    overlay.debug.shadow.querySelector('.close-all').click();
    await flush();
    expect(blocks()[0].domains).toHaveLength(65);
    frames.advance(3600 + 60 + 1500);
    expect(counter()).toBe('All 65 eyes are closed.');
  });
});

describe('already closed eyes', () => {
  it('shows an all-closed page as closed and offers nothing to close', async () => {
    const closed = ['t0.example', 't1.example', 't2.example'];
    await setup(makeTabData(3, { closed }));
    expect(counter()).toBe('All 3 eyes are closed.');
    expect(overlay.debug.shadow.querySelector('.close-all').disabled).toBe(true);
    click(eyes()[0]);
    frames.advance(300); // the poke: the label opens after the flinch
    expect(overlay.debug.shadow.querySelector('.closed-note').textContent).toBe('This eye is closed.');
  });
});

describe('Manage', () => {
  it('asks the service worker to open the settings page', async () => {
    await setup(makeTabData(2));
    overlay.debug.shadow.querySelector('.manage').click();
    await flush();
    expect(chrome.runtime.sent.some((m) => m.type === 'openOptions')).toBe(true);
  });
});
