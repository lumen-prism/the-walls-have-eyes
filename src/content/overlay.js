// Overlay entry. Injected on demand by the service worker (scripting.executeScript).
//
// One host element is added to the page, with a closed shadow root that holds every
// node and every style. Nothing else in the page is touched: no layout, scroll
// position or style changes. Closing removes the host and every listener.

import { el, svg } from './dom.js';
import { OVERLAY_CSS } from './overlay.css.js';
import { createBar } from './bar.js';
import { createEyeLayer } from './eyes.js';
import { buildScene } from '../core/scene.js';
import { layoutEyes } from '../core/layout.js';
import { createMotion } from './motion.js';
import { createLabel } from './label.js';
import { hashString, mulberry32 } from '../core/prng.js';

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
 * @param {() => number} [deps.random] Source of randomness for motion timing (default Math.random). Layout never uses it.
 * @returns {{toggle: Function, open: Function, close: Function, isOpen: Function, debug: object}}
 */
export function createOverlay({ document, window, chrome, random = Math.random }) {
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
    const labelLayer = el(document, 'div', { class: 'label-layer' });
    root.append(
      el(document, 'div', { class: 'dim' }),
      el(document, 'div', { class: 'vignette' }),
      buildGrain(),
      el(document, 'div', { class: 'deepen' }),
      eyesSvg,
      labelLayer,
      bar.element
    );
    shadow.append(style, root);

    const previousFocus = document.activeElement;
    const current = { host, shadow, root, eyesSvg, bar, previousFocus, disposers: [], closed: false, layer: createEyeLayer({ doc: document, svgRoot: eyesSvg }), scene: null, layout: null, label: null };
    current.label = createLabel({ doc: document, layer: labelLayer, viewport: viewportSize, reduced: reducedMotion, onCloseEye: (eye) => closeEye(current, eye) });
    session = current;

    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        // Escape closes the label first, then the overlay.
        if (current.label.isOpen()) closeLabel(current);
        else close();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    current.disposers.push(() => window.removeEventListener('keydown', onKeyDown, true));

    // Lay the eyes out again when the viewport changes (at most once per frame).
    let resizePending = false;
    const onResize = () => {
      if (resizePending || current.closed) return;
      resizePending = true;
      window.requestAnimationFrame(() => {
        resizePending = false;
        if (!current.closed) relayout(current);
      });
    };
    window.addEventListener('resize', onResize);
    current.disposers.push(() => window.removeEventListener('resize', onResize));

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
    render(current, data && typeof data === 'object' ? data : { site: '', eyeCount: 0, openCount: 0, companyCount: 0, trackers: [] });
  }

  function viewportSize() {
    const el = document.documentElement;
    return {
      width: el.clientWidth || window.innerWidth || 0,
      height: el.clientHeight || window.innerHeight || 0
    };
  }

  // Runs the layout for the current scene and viewport. The same site always gives the same arrangement.
  function computeLayout(current) {
    const viewport = viewportSize();
    current.eyesSvg.setAttribute('viewBox', `0 0 ${viewport.width} ${viewport.height}`);
    const items = current.scene.eyes.map((e) => ({ id: e.id, count: e.count }));
    return layoutEyes(items, viewport, current.bar.rect(viewport), hashString(current.scene.site || ''));
  }

  function render(current, data) {
    current.data = data;
    current.scene = buildScene(data);
    current.bar.setSummary(current.scene);
    if (current.scene.eyeCount === 0) {
      current.root.append(el(document, 'div', { class: 'empty', 'aria-hidden': 'true' }, 'No known trackers contacted this page.'));
      return;
    }
    current.layout = computeLayout(current);
    // In the unlikely case that an eye did not fit at all, it is left out rather than drawn on top of another.
    const placed = new Set(current.layout.eyes.map((e) => e.id));
    current.shown = current.scene.eyes.filter((e) => placed.has(e.id));
    // Eyes start with shut lids; the motion loop parts them one by one.
    current.views = current.layer.render(current.shown, current.layout.eyes, { startClosed: true });
    startMotion(current);
  }

  function startMotion(current) {
    const reduced = reducedMotion();
    const motion = createMotion({
      views: current.views,
      requestFrame: (cb) => window.requestAnimationFrame(cb),
      cancelFrame: (id) => window.cancelAnimationFrame(id),
      rand: mulberry32(Math.floor(random() * 2 ** 32)),
      reducedMotion: reduced
    });
    current.motion = motion;
    motion.start();
    if (document.hidden) motion.pause();

    const onPointerMove = (event) => motion.setPointer(event.clientX, event.clientY);
    window.addEventListener('pointermove', onPointerMove, { passive: true, capture: true });
    current.disposers.push(() => window.removeEventListener('pointermove', onPointerMove, { capture: true }));

    // No frames are drawn while the page is hidden.
    const onVisibility = () => (document.hidden ? motion.pause() : motion.resume());
    document.addEventListener('visibilitychange', onVisibility);
    current.disposers.push(() => document.removeEventListener('visibilitychange', onVisibility));

    for (const view of current.views) {
      view.node.addEventListener('click', () => toggleLabel(current, view));
      view.node.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          toggleLabel(current, view);
        }
      });
      view.node.addEventListener('pointerenter', () => motion.setHover(view, true));
      view.node.addEventListener('pointerleave', () => motion.setHover(view, false));
      view.node.addEventListener('focus', () => motion.setFocus(view, true));
      view.node.addEventListener('blur', () => motion.setFocus(view, false));
    }
    current.disposers.push(() => motion.stop());
  }

  function relayout(current) {
    if (!current.scene || current.scene.eyeCount === 0) return;
    current.layout = computeLayout(current);
    current.layer.relayout(current.layout.eyes);
    current.label.reposition();
  }

  // A second click on the same eye closes its label; a click on another eye opens that one instead.
  function toggleLabel(current, view) {
    if (current.label.current() === view) closeLabel(current);
    else current.label.open(view, current.data);
  }

  function closeLabel(current) {
    const view = current.label.close();
    if (view && view.node.isConnected) view.node.focus({ preventScroll: true });
  }

  // Closing an eye is wired in the next step; until then the label reports that it could not.
  async function closeEye() {
    return false;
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
    debug: {
      get shadow() { return session && session.shadow; },
      get host() { return session && session.host; },
      get layout() { return session && session.layout; },
      get scene() { return session && session.scene; },
      get views() { return session && session.views; },
      get motion() { return session && session.motion; }
    }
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
