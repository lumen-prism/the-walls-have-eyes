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
 * @param {() => void} [options.onCloseAll] Called when "Close them all" is pressed.
 * @param {() => void} [options.onManage] Called when "Manage" is pressed.
 * @param {(on: boolean) => void} [options.onSound] Called with the new value when the sound toggle is pressed.
 * @param {boolean} [options.sound] Whether sound is on when the bar opens.
 * @returns {{element: HTMLElement, done: HTMLElement, closeAll: HTMLElement, soundButton: HTMLElement, setSummary: Function, setSound: Function, setNote: Function, rect: Function}}
 */
export function createBar({ doc, onDone, onCloseAll = () => {}, onManage = () => {}, onSound = () => {}, sound = false }) {
  // The counter is a polite live region, so changes are announced without taking focus.
  const counter = el(doc, 'span', { class: 'counter', 'aria-live': 'polite', 'aria-atomic': 'true' }, '');
  const closeAll = el(doc, 'button', { type: 'button', class: 'close-all' }, 'Close them all');
  const soundButton = el(doc, 'button', { type: 'button', class: 'sound', 'aria-pressed': 'false' }, 'Sound: off');
  const manage = el(doc, 'button', { type: 'button', class: 'manage' }, 'Manage');
  const done = el(doc, 'button', { type: 'button', class: 'done' }, 'Done');
  const note = el(doc, 'span', { class: 'note', role: 'status' }, '');
  const bar = el(doc, 'div', { class: 'bar', role: 'region', 'aria-label': 'Trackers on this page' });
  bar.append(counter, closeAll, soundButton, manage, done, note);

  let soundOn = false;
  const setSound = (on) => {
    soundOn = Boolean(on);
    soundButton.textContent = soundOn ? 'Sound: on' : 'Sound: off';
    soundButton.setAttribute('aria-pressed', soundOn ? 'true' : 'false');
  };
  setSound(sound);

  closeAll.addEventListener('click', () => onCloseAll());
  soundButton.addEventListener('click', () => onSound(!soundOn));
  manage.addEventListener('click', () => onManage());
  done.addEventListener('click', () => onDone());

  return {
    element: bar,
    done,
    closeAll,
    soundButton,
    manage,

    /**
     * Shows the counter text for a summary and enables "Close them all" only while an eye is open.
     * @param {{eyeCount: number, openCount: number, companyCount: number}} summary
     */
    setSummary(summary) {
      counter.textContent = formatCounter(summary);
      bar.dataset.state = counterState(summary);
      closeAll.disabled = summary.openCount === 0;
    },

    /**
     * Shows "Sound: on" or "Sound: off".
     * @param {boolean} on
     */
    setSound,

    /**
     * Shows a short line next to the counter, for example when an eye could not be closed.
     * @param {string} text Empty text clears it.
     */
    setNote(text) {
      note.textContent = text;
    },

    /**
     * Enables or disables "Close them all" while a close-all run is in progress.
     * @param {boolean} busy
     */
    setBusy(busy) {
      if (busy) closeAll.disabled = true;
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
