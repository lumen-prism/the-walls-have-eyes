// Overlay entry. Injected on demand by the service worker (scripting.executeScript).
//
// One host element is added to the page, with a closed shadow root that holds every
// node and every style. Nothing else in the page is touched: no layout, scroll
// position or style changes. Closing removes the host and every listener.

import { el, svg } from './dom.js';
import { OVERLAY_CSS } from './overlay.css.js';
import { createBar } from './bar.js';

const HOST_TAG = 'whe-overlay';
const HOST_STYLE = [
  ['all', 'initial'],
  ['position', 'fixed'],
  ['inset', '0'],
  ['z-index', '2147483647'],
  ['pointer-events', 'none'],
  ['display', 'block']
];

/**
 * Creates the overlay controller for one document.
 * @param {object} deps
 * @param {Document} deps.document
 * @param {Window} deps.window
 * @param {typeof chrome} deps.chrome
 * @returns {{toggle: Function, open: Function, close: Function, isOpen: Function, debug: object}}
 */
export function createOverlay({ document, window, chrome }) {
  let session = null;

  const reducedMotion = () => Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  function buildGrain() {
    // Static film grain: one filter, rendered once, never animated.
    const grain = svg(document, 'svg', { class: 'grain', 'aria-hidden': 'true', focusable: 'false' });
    const filter = svg(document, 'filter', { id: 'grain', x: '0', y: '0', width: '100%', height: '100%' });
    filter.append(svg(document, 'feTurbulence', { type: 'fractalNoise', baseFrequency: '0.8', numOctaves: '2', seed: '7', stitchTiles: 'stitch' }));
    filter.append(svg(document, 'feColorMatrix', { type: 'saturate', values: '0' }));
    grain.append(svg(document, 'defs'), svg(document, 'rect', { width: '100%', height: '100%', filter: 'url(#grain)' }));
    grain.firstChild.append(filter);
    return grain;
  }

  async function open() {
    if (session) return;
    const host = document.createElement(HOST_TAG);
    for (const [prop, value] of HOST_STYLE) host.style.setProperty(prop, value, 'important');
    const shadow = host.attachShadow({ mode: 'closed' });

    const style = el(document, 'style');
    style.textContent = OVERLAY_CSS;
    const root = el(document, 'div', { class: reducedMotion() ? 'root reduced' : 'root' });
    const eyesSvg = svg(document, 'svg', { class: 'eyes', role: 'group', 'aria-label': 'Eyes' });
    const bar = createBar({ doc: document, onDone: () => close() });
    root.append(
      el(document, 'div', { class: 'dim' }),
      el(document, 'div', { class: 'vignette' }),
      buildGrain(),
      el(document, 'div', { class: 'deepen' }),
      eyesSvg,
      bar.element
    );
    shadow.append(style, root);

    const previousFocus = document.activeElement;
    const current = { host, shadow, root, eyesSvg, bar, previousFocus, disposers: [], closed: false };
    session = current;

    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        close();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    current.disposers.push(() => window.removeEventListener('keydown', onKeyDown, true));

    document.documentElement.append(host);
    // Let the browser paint the starting state, then fade the scene in.
    window.requestAnimationFrame(() => {
      if (!current.closed) root.classList.add('visible');
    });
    bar.done.focus({ preventScroll: true });

    let data;
    try {
      data = await chrome.runtime.sendMessage({ type: 'getTabData' });
    } catch {
      data = null;
    }
    if (current.closed) return;
    render(current, data && typeof data === 'object' ? data : { eyeCount: 0, openCount: 0, companyCount: 0, trackers: [] });
  }

  function render(current, data) {
    current.data = data;
    current.bar.setSummary(data);
    if (data.eyeCount === 0) {
      current.root.append(el(document, 'div', { class: 'empty', 'aria-hidden': 'true' }, 'No known trackers contacted this page.'));
    }
  }

  function close() {
    const current = session;
    if (!current) return;
    session = null;
    current.closed = true;
    for (const dispose of current.disposers.splice(0)) dispose();
    current.host.remove();
    const prev = current.previousFocus;
    if (prev && typeof prev.focus === 'function' && prev.isConnected) prev.focus({ preventScroll: true });
  }

  return {
    open,
    close,
    toggle: () => (session ? close() : open()),
    isOpen: () => session !== null,
    // Test hook: the closed shadow root cannot be reached from outside, so tests read it here.
    debug: { get shadow() { return session && session.shadow; }, get host() { return session && session.host; } }
  };
}

/**
 * Starts the overlay in a real page: one controller per document, listening for `toggle`.
 * @param {typeof globalThis} scope The content script's global scope.
 */
export function start(scope) {
  const flag = '__theWallsHaveEyes';
  if (scope[flag]) return;
  scope[flag] = true;
  const overlay = createOverlay({ document: scope.document, window: scope, chrome: scope.chrome });
  scope.chrome.runtime.onMessage.addListener((message, sender) => {
    if (sender && sender.id !== scope.chrome.runtime.id) return false;
    if (message && message.type === 'toggle') overlay.toggle();
    return false;
  });
}

if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.id && typeof document !== 'undefined') {
  start(globalThis);
}
