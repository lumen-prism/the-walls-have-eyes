import { describe, it, expect, beforeEach } from 'vitest';
import { createBar, BAR_MARGIN } from '../../src/content/bar.js';
import { createOverlay } from '../../src/content/overlay.js';
import { createPage, createOverlayChrome, makeTabData } from '../fixtures/dom.js';
import { createFakeFrames } from '../fixtures/frames.js';
import { layoutProblems } from '../fixtures/layout-check.js';

let page;
let doc;
let calls;
let bar;

const s = (eyeCount, openCount, companyCount) => ({ eyeCount, openCount, companyCount });
const text = (sel) => bar.element.querySelector(sel).textContent;

beforeEach(() => {
  page = createPage();
  doc = page.document;
  calls = [];
  bar = createBar({
    doc,
    onDone: () => calls.push('done'),
    onCloseAll: () => calls.push('closeAll'),
    onManage: () => calls.push('manage'),
    onSound: (on) => calls.push(`sound:${on}`)
  });
  doc.body.append(bar.element);
});

describe('counter states', () => {
  it('shows eyes open', () => {
    bar.setSummary(s(37, 37, 12));
    expect(text('.counter')).toBe('37 eyes on this page \u00b7 12 companies');
  });

  it('shows some closed', () => {
    bar.setSummary(s(37, 30, 12));
    expect(text('.counter')).toBe('30 of 37 eyes open \u00b7 12 companies');
  });

  it('shows all closed', () => {
    bar.setSummary(s(37, 0, 12));
    expect(text('.counter')).toBe('All 37 eyes are closed.');
  });

  it('shows nothing found', () => {
    bar.setSummary(s(0, 0, 0));
    expect(text('.counter')).toBe('No known trackers contacted this page.');
  });

  it('uses singular forms', () => {
    bar.setSummary(s(1, 1, 1));
    expect(text('.counter')).toBe('1 eye on this page \u00b7 1 company');
  });

  it('records the state for styling', () => {
    bar.setSummary(s(3, 3, 1));
    expect(bar.element.dataset.state).toBe('open');
    bar.setSummary(s(3, 1, 1));
    expect(bar.element.dataset.state).toBe('some-closed');
    bar.setSummary(s(3, 0, 1));
    expect(bar.element.dataset.state).toBe('all-closed');
    bar.setSummary(s(0, 0, 0));
    expect(bar.element.dataset.state).toBe('none');
  });

  it('is a polite live region so changes are announced', () => {
    const c = bar.element.querySelector('.counter');
    expect(c.getAttribute('aria-live')).toBe('polite');
    expect(c.getAttribute('aria-atomic')).toBe('true');
  });
});

describe('controls', () => {
  it('has the counter, "Close them all", the sound toggle, "Manage" and "Done", in that order', () => {
    expect([...bar.element.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Close them all', 'Sound: off', 'Manage', 'Done']);
    expect([...bar.element.children].map((c) => c.className)).toEqual(['counter', 'close-all', 'sound', 'manage', 'done', 'note']);
  });

  it('calls back for each button', () => {
    bar.setSummary(s(3, 3, 1));
    for (const sel of ['.close-all', '.sound', '.manage', '.done']) bar.element.querySelector(sel).click();
    expect(calls).toEqual(['closeAll', 'sound:true', 'manage', 'done']);
  });

  it('toggles the sound label and its pressed state', () => {
    bar.setSound(true);
    expect(text('.sound')).toBe('Sound: on');
    expect(bar.element.querySelector('.sound').getAttribute('aria-pressed')).toBe('true');
    bar.element.querySelector('.sound').click();
    expect(calls).toEqual(['sound:false']);
    bar.setSound(false);
    expect(text('.sound')).toBe('Sound: off');
    expect(bar.element.querySelector('.sound').getAttribute('aria-pressed')).toBe('false');
  });

  it('disables "Close them all" when no eye is open', () => {
    bar.setSummary(s(3, 3, 1));
    expect(bar.closeAll.disabled).toBe(false);
    bar.setSummary(s(3, 0, 1));
    expect(bar.closeAll.disabled).toBe(true);
    bar.setSummary(s(0, 0, 0));
    expect(bar.closeAll.disabled).toBe(true);
    bar.setSummary(s(3, 2, 1));
    expect(bar.closeAll.disabled).toBe(false);
    bar.setBusy(true);
    expect(bar.closeAll.disabled).toBe(true);
  });

  it('shows and clears a note in a status region', () => {
    bar.setNote('This eye could not be closed.');
    expect(text('.note')).toBe('This eye could not be closed.');
    expect(bar.element.querySelector('.note').getAttribute('role')).toBe('status');
    bar.setNote('');
    expect(text('.note')).toBe('');
  });

  it('is a labelled region, and every control is a real button', () => {
    expect(bar.element.getAttribute('role')).toBe('region');
    expect(bar.element.getAttribute('aria-label')).toBe('Trackers on this page');
    expect(bar.element.querySelectorAll('button')).toHaveLength(4);
    for (const b of bar.element.querySelectorAll('button')) expect(b.getAttribute('type')).toBe('button');
  });
});

describe('the reserved rectangle', () => {
  it('uses the measured bar plus a margin', () => {
    bar.element.getBoundingClientRect = () => ({ left: 440, top: 830, width: 560, height: 52, right: 1000, bottom: 882 });
    expect(bar.rect({ width: 1440, height: 900 })).toEqual({ x: 440 - BAR_MARGIN, y: 830 - BAR_MARGIN, width: 560 + 2 * BAR_MARGIN, height: 52 + 2 * BAR_MARGIN });
  });

  it('estimates a bottom-center rectangle when the browser has not laid it out', () => {
    const r = bar.rect({ width: 1440, height: 900 });
    expect(r.x + r.width / 2).toBeCloseTo(720, 5);
    expect(r.y + r.height).toBeCloseTo(900 - 8 + BAR_MARGIN, 5);
  });

  it('shrinks the estimate to a narrow viewport', () => {
    const r = bar.rect({ width: 320, height: 240 });
    expect(r.width).toBe(304 + 2 * BAR_MARGIN);
  });
});

describe('the layout keeps the bar clear', () => {
  it('places no eye inside the measured bar rectangle', async () => {
    const frames = createFakeFrames();
    page.window.requestAnimationFrame = frames.requestFrame;
    page.window.cancelAnimationFrame = frames.cancelFrame;
    Object.defineProperty(page.window, 'innerWidth', { value: 1000, configurable: true });
    Object.defineProperty(page.window, 'innerHeight', { value: 700, configurable: true });
    // A tall bar, as when its buttons wrap onto a second line.
    page.window.HTMLElement.prototype.getBoundingClientRect = function rect() {
      return this.classList && this.classList.contains('bar') ? { left: 300, top: 560, width: 400, height: 132, right: 700, bottom: 692 } : { left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0 };
    };
    const overlay = createOverlay({ document: page.document, window: page.window, chrome: createOverlayChrome({ getTabData: makeTabData(30) }), random: () => 0.5 });
    await overlay.open();
    const reserved = { x: 292, y: 552, width: 416, height: 148 };
    expect(layoutProblems(overlay.debug.layout, { width: 1000, height: 700 }, reserved)).toEqual([]);
    expect(overlay.debug.layout.eyes).toHaveLength(30);
    overlay.close();
  });
});
