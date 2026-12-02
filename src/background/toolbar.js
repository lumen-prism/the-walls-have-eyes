// The toolbar click: toggle the overlay, injecting it on first use, or fall back to the popup.

/** Path of the overlay script inside the extension package. */
export const OVERLAY_FILE = 'content/overlay.js';

/**
 * Path of the fallback popup for a tab. The tab id is part of the URL because the
 * popup runs in the extension's own page and cannot tell which tab opened it.
 * @param {number} tabId
 * @returns {string}
 */
export function popupPathFor(tabId) {
  return `popup/popup.html?mode=popup&tabId=${tabId}`;
}

/**
 * Creates the handler for `chrome.action.onClicked`.
 *
 * 1. Send `toggle` to the overlay. 2. If nothing is listening, inject the overlay and
 * send `toggle` again. 3. If the page cannot be injected (chrome:// pages, the Web
 * Store, the PDF viewer), attach the popup to this tab and open it. If the popup
 * cannot open without a gesture, put a "!" badge on the tab: the next click opens it.
 * @param {{chrome: typeof chrome}} deps
 * @returns {(tab: {id?: number}) => Promise<'toggled'|'injected'|'popup'|'popup-badge'|'ignored'>}
 */
export function createToolbarHandler({ chrome }) {
  async function showPopup(tabId) {
    await chrome.action.setPopup({ tabId, popup: popupPathFor(tabId) });
    try {
      await chrome.action.openPopup();
      return 'popup';
    } catch {
      await chrome.action.setBadgeText({ tabId, text: '!' });
      return 'popup-badge';
    }
  }

  return async function onClicked(tab) {
    const tabId = tab && tab.id;
    if (!Number.isInteger(tabId) || tabId < 0) return 'ignored';
    try {
      await chrome.tabs.sendMessage(tabId, { type: 'toggle' });
      return 'toggled';
    } catch {
      // No receiver: the overlay is not in this page yet (or the page cannot have it).
    }
    try {
      await chrome.scripting.executeScript({ target: { tabId }, files: [OVERLAY_FILE] });
      await chrome.tabs.sendMessage(tabId, { type: 'toggle' });
      return 'injected';
    } catch {
      return showPopup(tabId);
    }
  };
}
