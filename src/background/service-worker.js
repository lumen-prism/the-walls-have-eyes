// Service worker entry. Observes requests, keeps per-tab tracker counts, and
// (in later tasks) handles the toolbar click, messages and blocking.
//
// The worker is ephemeral: no state lives only in module variables. Per-tab
// state is in chrome.storage.session through the tab store. All listeners are
// registered synchronously at top level (inside createWorker, called below).

import trackerSnapshot from '../data/trackers.snapshot.json' with { type: 'json' };
import pslSnapshot from '../data/psl.snapshot.json' with { type: 'json' };
import { buildPsl, etld1, isThirdParty, normalizeHost } from '../core/domain.js';
import { buildIndex, lookup } from '../core/match.js';
import { emptyTab, recordRequest } from '../core/aggregate.js';
import { createTabStore } from './tab-store.js';
import { createBlocking } from './blocking.js';
import { createHistory } from './history.js';
import { createMessageRouter } from './messages.js';
import { createToolbarHandler } from './toolbar.js';

/**
 * Parses a request URL.
 * @param {string} url
 * @returns {string} The normalized host of an http(s) URL, or '' for anything else.
 */
function httpHost(url) {
  try {
    const u = new URL(url);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
    return normalizeHost(u.hostname);
  } catch {
    return '';
  }
}

/**
 * Wires the extension together and registers every listener synchronously.
 * @param {object} deps
 * @param {typeof chrome} deps.chrome The chrome API (a fake in tests).
 * @param {object} deps.trackerSnapshot Parsed trackers.snapshot.json.
 * @param {object} deps.pslSnapshot Parsed psl.snapshot.json.
 * @returns {{store: object, blocking: object, history: object, router: object, onBeforeRequest: Function, whenIdle: () => Promise<void>}}
 *   Handles used by tests.
 */
export function createWorker({ chrome, trackerSnapshot: trackers, pslSnapshot: suffixes }) {
  const psl = buildPsl(suffixes);
  const index = buildIndex(trackers);
  const history = createHistory({ storage: chrome.storage.local, index });
  const blocking = createBlocking({ chrome });
  const store = createTabStore({ storage: chrome.storage.session, onFlush: (entries) => history.recordTabs(entries) });

  // Events for one tab run one after another, so a cold-started worker cannot
  // apply a request that follows a main-frame reset before the reset itself.
  const queues = new Map();
  function enqueue(tabId, job) {
    const previous = queues.get(tabId) || Promise.resolve();
    const next = previous.then(job).catch(() => {});
    queues.set(tabId, next);
    next.then(() => {
      if (queues.get(tabId) === next) queues.delete(tabId);
    });
    return next;
  }

  async function startPage(tabId, host) {
    let incognito = false;
    try {
      incognito = Boolean((await chrome.tabs.get(tabId)).incognito);
    } catch {
      // The tab may already be gone. Treat it as a normal tab; it will be deleted anyway.
    }
    store.set(tabId, emptyTab(host, etld1(host, psl), incognito));
  }

  async function currentTab(tabId) {
    const existing = await store.get(tabId);
    if (existing) return existing;
    // The extension was installed after the page loaded, or the session was cleared:
    // take the top-level host from the tab itself.
    try {
      const tab = await chrome.tabs.get(tabId);
      const host = httpHost(tab.url || '');
      if (!host) return undefined;
      return emptyTab(host, etld1(host, psl), Boolean(tab.incognito));
    } catch {
      return undefined;
    }
  }

  async function classify(details, host) {
    const tab = await currentTab(details.tabId);
    if (!tab) return;
    if (!isThirdParty(host, tab.top, psl)) return;
    const hit = lookup(host, index);
    if (!hit) return;
    // Requests to closed trackers still arrive here (R1.8), so they are counted too.
    store.set(details.tabId, recordRequest(tab, hit.domain));
  }

  function onBeforeRequest(details) {
    if (!details || typeof details.tabId !== 'number' || details.tabId < 0) return;
    const host = httpHost(details.url);
    if (!host) return;
    if (details.type === 'main_frame') {
      enqueue(details.tabId, () => startPage(details.tabId, host));
    } else {
      enqueue(details.tabId, () => classify(details, host));
    }
  }

  chrome.webRequest.onBeforeRequest.addListener(onBeforeRequest, { urls: ['<all_urls>'] });

  chrome.tabs.onRemoved.addListener((tabId) => {
    enqueue(tabId, () => store.delete(tabId));
  });

  const router = createMessageRouter({ chrome, index, store, currentTab, blocking, history });
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!router.isFromThisExtension(sender)) return false;
    router.handle(message, sender).then(sendResponse, () => sendResponse({ ok: false, error: 'failed' }));
    return true;
  });

  chrome.action.onClicked.addListener(createToolbarHandler({ chrome }));

  // Make the dynamic rules match the blocked map after install, update and browser start.
  const reconcile = () => blocking.reconcile().catch(() => {});
  chrome.runtime.onInstalled.addListener(reconcile);
  chrome.runtime.onStartup.addListener(reconcile);

  return {
    store,
    blocking,
    history,
    router,
    onBeforeRequest,
    /** Resolves when every queued job has finished. */
    async whenIdle() {
      while (queues.size > 0) await Promise.all([...queues.values()]);
    }
  };
}

if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.id) {
  createWorker({ chrome, trackerSnapshot, pslSnapshot });
}
