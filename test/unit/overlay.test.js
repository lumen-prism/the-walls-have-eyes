import { describe, it, expect, beforeEach } from 'vitest';
import { createOverlay, start } from '../../src/content/overlay.js';
import { createPage, createOverlayChrome, emptyData, tick } from '../fixtures/dom.js';

let page;
let chrome;
let overlay;
const query = (sel) => overlay.debug.shadow.querySelector(sel);

beforeEach(() => {
  page = createPage();
  chrome = createOverlayChrome({ getTabData: emptyData });
  overlay = createOverlay({ document: page.document, window: page.window, chrome });
});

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
    expect(query('style').textContent).toContain('backdrop-filter: saturate(0.6) brightness(0.55)');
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
