// The specimen label: a small card on aged paper that opens next to an eye.
// Every string from the dataset or from host names goes in with textContent only.

import { el, svg } from './dom.js';
import { categoryInfo } from '../core/describe.js';
import { alsoSeenAt } from '../core/aggregate.js';
import { placeLabel, footprint } from '../core/layout.js';
import { hashString } from '../core/prng.js';

export const LABEL_MAX_WIDTH = 320;
const FALLBACK_HEIGHT = 260;

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/**
 * "Also watching you at" text for a company.
 * @param {string[]} sites Other sites, newest first.
 * @param {number} [limit] How many to name.
 * @returns {string}
 */
export function formatAlsoSeen(sites, limit = 5) {
  if (!sites || sites.length === 0) return 'Not seen on any other site you have visited since you installed this.';
  const { sites: shown, more } = alsoSeenAt({ x: sites }, 'x', '', limit);
  return `Also watching you at: ${shown.join(', ')}${more > 0 ? `, +${more} more` : ''}`;
}

/** Height at the bottom of the viewport that labels leave to the counter bar, in px. */
const BAR_CLEARANCE = 60;

/**
 * Creates the label controller.
 * @param {object} options
 * @param {Document} options.doc
 * @param {HTMLElement} options.layer The element the label is added to.
 * @param {() => {width: number, height: number}} options.viewport Current viewport size.
 * @param {() => boolean} options.reduced Whether the user prefers reduced motion.
 * @param {(eye: object) => Promise<boolean>} options.onCloseEye Asked to close an eye. Resolves true on success.
 * @returns {{open: Function, close: Function, isOpen: Function, current: Function, reposition: Function, markClosed: Function, element: Function}}
 */
export function createLabel({ doc, layer, viewport, reduced, onCloseEye }) {
  let shown = null; // { view, eye, node, action, status }

  function buildGrain() {
    const grain = svg(doc, 'svg', { class: 'paper-grain', 'aria-hidden': 'true', focusable: 'false' });
    const filter = svg(doc, 'filter', { id: 'paper', x: '0', y: '0', width: '100%', height: '100%' });
    filter.append(svg(doc, 'feTurbulence', { type: 'fractalNoise', baseFrequency: '0.9', numOctaves: '2', seed: '3', stitchTiles: 'stitch' }), svg(doc, 'feColorMatrix', { type: 'saturate', values: '0' }));
    const defs = svg(doc, 'defs');
    defs.append(filter);
    grain.append(defs, svg(doc, 'rect', { width: '100%', height: '100%', filter: 'url(#paper)' }));
    return grain;
  }

  function setAction(state, text) {
    shown.action.replaceChildren();
    if (state === 'closed') {
      shown.action.append(el(doc, 'p', { class: 'closed-note' }, 'This eye is closed.'));
      return;
    }
    const button = el(doc, 'button', { type: 'button', class: 'close-eye' }, 'Close this eye');
    button.addEventListener('click', async () => {
      const current = shown;
      button.disabled = true;
      let ok = false;
      try {
        ok = await onCloseEye(current.eye);
      } catch {
        ok = false;
      }
      if (shown !== current) return;
      if (ok) {
        setAction('closed');
      } else {
        setAction('open');
        shown.action.append(el(doc, 'p', { class: 'error-note', role: 'status' }, 'This eye could not be closed.'));
      }
    });
    shown.action.append(button);
    if (text) shown.action.append(el(doc, 'p', { class: 'error-note', role: 'status' }, text));
  }

  function content(eye, data) {
    const frag = doc.createDocumentFragment();
    if (eye.isOthers) {
      frag.append(el(doc, 'h2', { class: 'title' }, 'Other trackers'));
      frag.append(el(doc, 'p', { class: 'kind' }, `${plural(eye.members.length, 'more tracker', 'more trackers')} from ${plural(eye.companies.length, 'company', 'companies')}, each with fewer requests than the eyes shown.`));
      const list = el(doc, 'ul', { class: 'companies' });
      for (const company of eye.companies) {
        const item = el(doc, 'li');
        item.append(el(doc, 'span', { class: 'company' }, company.displayName), ' ', el(doc, 'span', { class: 'mono' }, company.domains.join(', ')));
        list.append(item);
      }
      frag.append(list);
    } else {
      const info = categoryInfo(eye.category);
      frag.append(el(doc, 'h2', { class: 'title' }, eye.displayName));
      const kind = el(doc, 'p', { class: 'kind' });
      kind.append(el(doc, 'span', { class: 'category' }, info.label), ' ', el(doc, 'em', { class: 'plain' }, `${cap(info.plain)}.`));
      frag.append(kind);
      const domains = el(doc, 'ul', { class: 'domains' });
      for (const d of [eye.id, ...eye.siblings]) domains.append(el(doc, 'li', { class: 'mono' }, d));
      frag.append(domains);
    }
    frag.append(el(doc, 'p', { class: 'requests' }, `Requests on this page: ${eye.count}`));
    if (!eye.isOthers) {
      const sites = (data.alsoSeen && data.alsoSeen[eye.owner]) || [];
      frag.append(el(doc, 'p', { class: 'seen' }, formatAlsoSeen(sites)));
    }
    return frag;
  }

  function position() {
    if (!shown) return;
    const vp = viewport();
    const maxWidth = Math.min(LABEL_MAX_WIDTH, Math.max(0, vp.width - 16));
    const rect = shown.node.getBoundingClientRect();
    const size = { width: rect.width > 0 ? rect.width : maxWidth, height: rect.height > 0 ? rect.height : FALLBACK_HEIGHT };
    const s = shown.view.state;
    // The label stays above the strip where the counter bar sits.
    const free = { width: vp.width, height: Math.max(120, vp.height - BAR_CLEARANCE) };
    const p = placeLabel({ cx: s.cx, cy: s.cy, r: s.r }, size, free);
    // A tiny, fixed tilt per company, never more than 0.6 degrees.
    const tilt = ((hashString(shown.eye.id) % 13) - 6) * 0.1;
    shown.node.style.maxWidth = `${maxWidth}px`;
    shown.node.style.maxHeight = `${Math.max(120, free.height - 16)}px`;
    shown.node.style.transform = `translate(${Math.round(p.x)}px, ${Math.round(p.y)}px) rotate(${tilt.toFixed(1)}deg)`;
  }

  const api = {
    /**
     * Opens the label for an eye, replacing any other label.
     * @param {{eye: object, state: object, node: Element}} view The eye view.
     * @param {object} data The getTabData reply (for the history of this company).
     */
    open(view, data) {
      api.close();
      const eye = view.eye;
      const node = el(doc, 'div', { class: 'label', role: 'dialog', 'aria-label': `${eye.isOthers ? 'Other trackers' : eye.displayName}, specimen label`, tabindex: '-1' });
      node.append(buildGrain(), content(eye, data));
      const action = el(doc, 'div', { class: 'action' });
      node.append(action);
      shown = { view, eye, node, action };
      setAction(eye.closed ? 'closed' : 'open');
      if (reduced()) node.classList.add('reduced');
      layer.append(node);
      position();
      // Fade in on the next frame (200 ms; 150 ms with reduced motion).
      doc.defaultView.requestAnimationFrame(() => {
        if (shown && shown.node === node) node.classList.add('shown');
      });
      node.focus({ preventScroll: true });
    },

    /** Removes the label, if any. @returns {object|null} The view whose label was closed. */
    close() {
      if (!shown) return null;
      const { node, view } = shown;
      shown = null;
      node.remove();
      return view;
    },

    isOpen: () => shown !== null,
    current: () => (shown ? shown.view : null),
    element: () => (shown ? shown.node : null),

    /** Places the label again, after a resize or a layout change. */
    reposition: position,

    /**
     * Tells the label that an eye is now closed, so the action slot changes.
     * @param {object} eye The scene eye.
     */
    markClosed(eye) {
      if (shown && shown.eye === eye) setAction('closed');
    }
  };
  return api;
}

export { footprint };
