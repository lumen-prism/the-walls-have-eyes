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
import { waveDelays } from '../core/eye-math.js';
import { createMotion } from './motion.js';
import { createLabel } from './label.js';
import { createAmbience } from './audio.js';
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
 * @param {() => object} [deps.createAudio] Creates the ambience (default: WebAudio through the page's AudioContext).
 * @returns {{toggle: Function, open: Function, close: Function, isOpen: Function, debug: object}}
 */
export function createOverlay({ document, window, chrome, random = Math.random, createAudio }) {
  const makeAudio = createAudio || (() => {
    const Ctor = window.AudioContext || window.webkitAudioContext;
    return Ctor ? createAmbience({ AudioContextClass: Ctor }) : null;
  });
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
    const bar = createBar({
      doc: document,
      onDone: () => close(),
      onCloseAll: () => closeAll(current),
      onManage: () => {
        chrome.runtime.sendMessage({ type: 'openOptions' }).catch(() => {});
      },
      onSound: (on) => setSound(current, on)
    });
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
    const current = { host, shadow, root, eyesSvg, bar, previousFocus, disposers: [], closed: false, layer: createEyeLayer({ doc: document, svgRoot: eyesSvg }), scene: null, layout: null, label: null, closingAll: false, soundOn: false, audio: null };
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
    // Sound that is already switched on needs a user gesture before it may start (R7.6).
    // The first pointer press inside the overlay, or the first key press, is that gesture.
    const onGesture = () => startAudio(current);
    root.addEventListener('pointerdown', onGesture, true);
    window.addEventListener('keydown', onGesture, true);
    current.disposers.push(() => {
      root.removeEventListener('pointerdown', onGesture, true);
      window.removeEventListener('keydown', onGesture, true);
    });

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
    return layoutEyes(items, viewport, current.bar.rect(viewport), hashString(current.scene.site || ''), { content: contentRect(viewport) });
  }

  // The page's main content, as a rectangle in viewport pixels, so some groups of eyes can gather beside it.
  // This only reads geometry; nothing about the page is changed or stored.
  function contentRect(viewport) {
    const node = document.querySelector('main, [role="main"], article');
    if (!node || typeof node.getBoundingClientRect !== 'function') return null;
    const r = node.getBoundingClientRect();
    const x = Math.max(0, r.left);
    const y = Math.max(0, r.top);
    const width = Math.min(viewport.width, r.right) - x;
    const height = Math.min(viewport.height, r.bottom) - y;
    return width > 0 && height > 0 ? { x, y, width, height } : null;
  }

  function render(current, data) {
    current.data = data;
    current.soundOn = Boolean(data.settings && data.settings.sound);
    current.bar.setSound(current.soundOn);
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
      reducedMotion: reduced,
      // One soft breath for each eye that opens, panned toward where it is on the screen.
      onOpenStart: reduced ? undefined : (view) => {
        if (current.audio) current.audio.breath((view.state.cx / Math.max(1, viewportSize().width)) * 2 - 1);
      },
      // When the cursor has been still and the whole room opens at once: one soft creak, not a breath per eye.
      onStillness: reduced ? undefined : () => {
        if (current.audio) current.audio.creak();
      }
    });
    current.motion = motion;
    motion.start();
    if (document.hidden) motion.pause();

    current.lastInput = 'pointer';
    const onKeyInput = () => { current.lastInput = 'key'; };
    const onPointerInput = () => { current.lastInput = 'pointer'; };
    window.addEventListener('keydown', onKeyInput, true);
    window.addEventListener('pointerdown', onPointerInput, true);
    current.disposers.push(() => {
      window.removeEventListener('keydown', onKeyInput, true);
      window.removeEventListener('pointerdown', onPointerInput, true);
    });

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
      // Only focus from the keyboard parts a sleeping eye; focus that follows a mouse click leaves it shut.
      view.node.addEventListener('focus', () => motion.setFocus(view, true, current.lastInput === 'key'));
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

  // A second click on the same eye closes its label. A click on an eye pokes it: an awake eye flinches first
  // (about 250 ms), a sleeping one is pried open (about 700 ms, bloodshot), then its label opens, replacing any other label.
  function toggleLabel(current, view) {
    if (current.label.current() === view) {
      closeLabel(current);
      return;
    }
    // Only the latest poke opens a label, even if an earlier prying finishes after it.
    current.pokes = (current.pokes || 0) + 1;
    const token = current.pokes;
    current.motion.poke(view, () => {
      if (!current.closed && current.pokes === token) current.label.open(view, current.data);
    });
  }

  function closeLabel(current) {
    const view = current.label.close();
    // The eye was held open (and bloodshot) by its label; let it go back to the normal rules.
    if (view) current.motion.release(view);
    if (view && view.node.isConnected) view.node.focus({ preventScroll: true });
  }

  // --- sound --------------------------------------------------------------------------------

  // Starts the ambience if sound is on and nothing is running. Called from a user gesture.
  function startAudio(current) {
    if (!current.soundOn || current.closed) return;
    if (current.audio) {
      current.audio.resume();
      return;
    }
    const audio = makeAudio();
    if (!audio) return;
    current.audio = audio;
    audio.start();
  }

  function stopAudio(current) {
    if (!current.audio) return;
    const audio = current.audio;
    current.audio = null;
    audio.fadeOut();
  }

  // The toggle in the bar: persist the choice, and start or fade the sound inside this click.
  function setSound(current, on) {
    current.soundOn = on;
    current.bar.setSound(on);
    chrome.runtime.sendMessage({ type: 'setSetting', key: 'sound', value: on }).catch(() => {});
    if (on) startAudio(current);
    else stopAudio(current);
  }

  // --- closing eyes -------------------------------------------------------------------------

  function counts(current) {
    const trackers = current.data.trackers;
    return {
      eyeCount: trackers.length,
      openCount: trackers.filter((t) => !t.closed).length,
      companyCount: current.scene.companyCount
    };
  }

  // Records that these domains are now closed, in the data, the scene eyes and the counter.
  function markDomainsClosed(current, domains) {
    const closed = new Set(domains);
    for (const t of current.data.trackers) if (closed.has(t.domain)) t.closed = true;
    for (const eye of current.scene.eyes) {
      if (eye.isOthers) {
        for (const m of eye.members) if (closed.has(m.domain)) m.closed = true;
        eye.closed = eye.members.every((m) => m.closed);
      } else if (closed.has(eye.id)) {
        eye.closed = true;
      }
    }
    // The eye's accessible name says "closed" from now on, not only after a reload.
    for (const view of current.views || []) view.syncClosed();
    current.bar.setSummary(counts(current));
  }

  // Asks the service worker to block domains. Resolves with the set of domains that were closed.
  async function requestBlock(domains) {
    try {
      const reply = await chrome.runtime.sendMessage({ type: 'block', domains });
      const results = reply && reply.results && typeof reply.results === 'object' ? reply.results : {};
      return new Set(domains.filter((d) => results[d] === true));
    } catch {
      return new Set();
    }
  }

  // "Close this eye": block the tracker, then animate the eye shut. Resolves true on success.
  async function closeEye(current, eye) {
    if (eye.closed) return true;
    current.bar.setNote('');
    const ok = await requestBlock(eye.domains);
    if (current.closed) return false;
    const view = current.views.find((v) => v.eye === eye);
    if (ok.size === 0 || ok.size < eye.domains.length) {
      if (ok.size > 0) markDomainsClosed(current, [...ok]);
      current.bar.setNote('This eye could not be closed.');
      return false;
    }
    markDomainsClosed(current, eye.domains);
    if (view) current.motion.closeEye(view);
    current.label.markClosed(eye);
    if (counts(current).openCount === 0) allClosed(current);
    return true;
  }

  // "Close them all": block everything at once, then shut the eyes in a wave that ripples
  // outward from the counter bar, each eye after a delay that grows with its distance.
  async function closeAll(current) {
    if (current.closingAll) return;
    const open = current.views.filter((v) => !v.eye.closed);
    if (open.length === 0) return;
    current.closingAll = true;
    current.bar.setBusy(true);
    current.bar.setNote('');
    const domains = [...new Set(open.flatMap((v) => v.eye.domains))];
    const ok = await requestBlock(domains);
    if (current.closed) return;
    if (ok.size === 0) {
      current.closingAll = false;
      current.bar.setSummary(counts(current));
      current.bar.setNote('The eyes could not be closed.');
      return;
    }
    if (ok.size < domains.length) current.bar.setNote('Some eyes could not be closed.');
    const closing = open.filter((v) => v.eye.domains.every((d) => ok.has(d)));
    let remaining = closing.length;
    const viewport = viewportSize();
    const bar = current.bar.rect(viewport);
    const origin = bar ? { x: bar.x + bar.width / 2, y: bar.y + bar.height / 2 } : { x: viewport.width / 2, y: viewport.height };
    const delays = waveDelays(closing.map((v) => ({ cx: v.state.cx, cy: v.state.cy })), origin, mulberry32(hashString(current.scene.site || '') ^ closing.length));
    closing.forEach((view, i) => {
      current.motion.closeEye(view, {
        delay: delays[i],
        onDone: () => {
          markDomainsClosed(current, view.eye.domains);
          current.label.markClosed(view.eye);
          remaining -= 1;
          if (remaining === 0) {
            current.closingAll = false;
            if (counts(current).openCount === 0) allClosed(current);
            else current.bar.setSummary(counts(current));
          }
        }
      });
    });
  }

  // The last eye is shut: the room darkens a further step. The end state is calm.
  function allClosed(current) {
    current.root.classList.add('deeper');
    stopAudio(current);
  }

  function close() {
    const current = session;
    if (!current) return;
    session = null;
    current.closed = true;
    // The sound fades out over 1.5 s even though the overlay is gone at once.
    stopAudio(current);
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
      get motion() { return session && session.motion; },
      get audio() { return session && session.audio; }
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
