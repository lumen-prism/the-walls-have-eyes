// The counter bar: anchored bottom-center, with the counter text and its buttons.

import { el } from './dom.js';
import { formatCounter, counterState } from '../core/describe.js';

/** Margin kept between the bar and the nearest eye, in pixels. */
export const BAR_MARGIN = 8;

/**
 * Builds the bar.
 * @param {object} options
 * @param {Document} options.doc
 * @param {() => void} options.onDone Called when "Done" is pressed.
 * @returns {{element: HTMLElement, setSummary: Function, rect: Function}}
 */
export function createBar({ doc, onDone }) {
  const counter = el(doc, 'span', { class: 'counter', 'aria-live': 'polite', 'aria-atomic': 'true' }, '');
  const done = el(doc, 'button', { type: 'button', class: 'done' }, 'Done');
  done.addEventListener('click', () => onDone());
  const bar = el(doc, 'div', { class: 'bar', role: 'region', 'aria-label': 'Trackers on this page' });
  bar.append(counter, done);

  return {
    element: bar,
    done,

    /**
     * Shows the counter text for a summary.
     * @param {{eyeCount: number, openCount: number, companyCount: number}} summary
     */
    setSummary(summary) {
      counter.textContent = formatCounter(summary);
      bar.dataset.state = counterState(summary);
    },

    /**
     * The rectangle the layout must keep clear, in viewport coordinates, including a margin.
     * When the browser reports no size (before layout), it is estimated from the viewport.
     * @param {{width: number, height: number}} viewport
     * @returns {{x: number, y: number, width: number, height: number}}
     */
    rect(viewport) {
      const r = bar.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        return { x: r.left - BAR_MARGIN, y: r.top - BAR_MARGIN, width: r.width + 2 * BAR_MARGIN, height: r.height + 2 * BAR_MARGIN };
      }
      const width = Math.min(560, Math.max(0, viewport.width - 16));
      const height = 44;
      return { x: (viewport.width - width) / 2 - BAR_MARGIN, y: viewport.height - 8 - height - BAR_MARGIN, width: width + 2 * BAR_MARGIN, height: height + 2 * BAR_MARGIN };
    }
  };
}
