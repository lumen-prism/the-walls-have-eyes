// The message router. The service worker owns every privilege; the overlay and the
// popup send requests here. Every message is checked by shape, and messages from
// any sender other than this extension get no reply and no effect (R9.7).

import { emptyTab, summarize } from '../core/aggregate.js';
import { isValidDomain } from './blocking.js';

const SETTINGS_KEY = 'settings';
const DEFAULT_SETTINGS = Object.freeze({ sound: false });
const MAX_DOMAINS = 2000;

const INVALID = Object.freeze({ ok: false, error: 'invalid-message' });

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isTabId = (v) => Number.isInteger(v) && v >= 0;
const isDomainList = (v) => Array.isArray(v) && v.length <= MAX_DOMAINS && v.every((d) => typeof d === 'string' && d.length <= 253);

/**
 * Creates the router.
 * @param {object} deps
 * @param {typeof chrome} deps.chrome The chrome API (a fake in tests).
 * @param {{trackers: Map<string, object>}} deps.index The tracker index.
 * @param {{flush: Function}} deps.store The tab store.
 * @param {(tabId: number) => Promise<object|undefined>} deps.currentTab Returns the tab record, deriving it if needed.
 * @param {{block: Function, unblock: Function, listBlocked: Function}} deps.blocking The blocking module.
 * @param {{forget: Function, alsoSeenFor: Function}} deps.history The history module.
 * @returns {{handle: Function, isFromThisExtension: Function}}
 */
export function createMessageRouter({ chrome, index, store, currentTab, blocking, history }) {
  async function readSettings() {
    const stored = await chrome.storage.local.get(SETTINGS_KEY);
    return { ...DEFAULT_SETTINGS, ...(stored[SETTINGS_KEY] || {}) };
  }

  async function getTabData(message, sender) {
    // A content script can only ask about its own tab. Extension pages name the tab.
    const tabId = sender.tab ? sender.tab.id : message.tabId;
    const closed = await blocking.listBlocked();
    const settings = await readSettings();
    const blocked = closed.map((domain) => {
      const entry = index.trackers.get(domain);
      return entry
        ? { domain, owner: entry.owner, displayName: entry.displayName, category: entry.category }
        : { domain, owner: domain, displayName: domain, category: 'other' };
    });
    let tab = emptyTab('', '');
    if (isTabId(tabId)) {
      await store.flush();
      tab = (await currentTab(tabId)) || tab;
    }
    const summary = summarize(tab, index, closed);
    const alsoSeen = await history.alsoSeenFor(summary.companies.map((c) => c.owner), summary.site);
    return { ...summary, blocked, settings, alsoSeen };
  }

  async function block(message) {
    const listed = message.domains.filter((d) => index.trackers.has(d) && isValidDomain(d));
    const { results } = await blocking.block(listed);
    const all = Object.fromEntries(message.domains.map((d) => [d, results[d] === true]));
    return { results: all };
  }

  return {
    /**
     * Tells whether a message sender is this extension (content scripts and extension pages).
     * @param {{id?: string}} sender
     * @returns {boolean}
     */
    isFromThisExtension(sender) {
      return Boolean(sender) && sender.id === chrome.runtime.id;
    },

    /**
     * Handles one message.
     * @param {unknown} message The message body.
     * @param {object} sender The sender, as given by chrome.runtime.onMessage.
     * @returns {Promise<object|undefined>} The reply, or undefined for a foreign sender.
     */
    async handle(message, sender) {
      if (!this.isFromThisExtension(sender)) return undefined;
      if (!isObject(message) || typeof message.type !== 'string') return INVALID;
      switch (message.type) {
        case 'getTabData':
          if (message.tabId !== undefined && !isTabId(message.tabId)) return INVALID;
          return getTabData(message, sender);
        case 'block':
          if (!isDomainList(message.domains)) return INVALID;
          return block(message);
        case 'unblock':
          if (!isDomainList(message.domains)) return INVALID;
          return blocking.unblock(message.domains);
        case 'setSetting': {
          if (message.key !== 'sound' || typeof message.value !== 'boolean') return INVALID;
          const settings = await readSettings();
          await chrome.storage.local.set({ [SETTINGS_KEY]: { ...settings, sound: message.value } });
          return { ok: true };
        }
        case 'forgetHistory':
          await history.forget();
          return { ok: true };
        case 'openOptions':
          await chrome.runtime.openOptionsPage();
          return { ok: true };
        default:
          return INVALID;
      }
    }
  };
}
