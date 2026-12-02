// A small in-memory stand-in for the parts of `chrome.*` the extension uses.
// No network, no timers of its own. Values are cloned on the way in and out,
// like the real storage areas, so tests cannot share references by accident.

const clone = (v) => (v === undefined ? undefined : structuredClone(v));

/** A chrome-style event with listeners and a test-only `emit`. */
export function createEvent() {
  const listeners = [];
  return {
    addListener: (fn) => { listeners.push(fn); },
    removeListener: (fn) => {
      const i = listeners.indexOf(fn);
      if (i >= 0) listeners.splice(i, 1);
    },
    hasListener: (fn) => listeners.includes(fn),
    hasListeners: () => listeners.length > 0,
    /** Calls every listener and returns their return values. */
    emit: (...args) => listeners.map((fn) => fn(...args)),
    get listenerCount() { return listeners.length; }
  };
}

/** An in-memory `chrome.storage.*` area. */
export function createStorageArea(initial = {}) {
  let data = clone(initial);
  const area = {
    async get(keys) {
      if (keys === null || keys === undefined) return clone(data);
      if (typeof keys === 'string') return keys in data ? { [keys]: clone(data[keys]) } : {};
      if (Array.isArray(keys)) return Object.fromEntries(keys.filter((k) => k in data).map((k) => [k, clone(data[k])]));
      return Object.fromEntries(Object.entries(keys).map(([k, dflt]) => [k, k in data ? clone(data[k]) : clone(dflt)]));
    },
    async set(items) {
      for (const [k, v] of Object.entries(items)) data[k] = clone(v);
    },
    async remove(keys) {
      for (const k of Array.isArray(keys) ? keys : [keys]) delete data[k];
    },
    async clear() {
      data = {};
    },
    /** Test helper: the raw stored object (a copy). */
    snapshot: () => clone(data)
  };
  return area;
}

/**
 * Creates a fake `chrome` object.
 * @param {object} [options]
 * @param {string} [options.extensionId] Value of `chrome.runtime.id`.
 * @param {Array<{id: number, url: string, incognito?: boolean}>} [options.tabs] Open tabs.
 * @param {number} [options.maxDynamicRules] Rule limit enforced by the fake DNR.
 * @param {object} [options.local] Initial contents of storage.local.
 * @param {object} [options.session] Initial contents of storage.session.
 */
export function createFakeChrome(options = {}) {
  const extensionId = options.extensionId || 'test-extension-id';
  const tabs = new Map((options.tabs || []).map((t) => [t.id, { incognito: false, ...t }]));

  // --- declarativeNetRequest ---
  const rules = new Map();
  const dnr = {
    /** Set to true, or to a function (opts) => boolean, to make updateDynamicRules reject. */
    reject: false,
    maxRules: options.maxDynamicRules ?? 30000,
    calls: [],
    async updateDynamicRules({ addRules = [], removeRuleIds = [] } = {}) {
      dnr.calls.push({ addRules: clone(addRules), removeRuleIds: [...removeRuleIds] });
      const rejects = typeof dnr.reject === 'function' ? dnr.reject({ addRules, removeRuleIds }) : dnr.reject;
      if (rejects) throw new Error('Rule update rejected by the fake declarativeNetRequest');
      const next = new Map(rules);
      for (const id of removeRuleIds) next.delete(id);
      for (const rule of addRules) {
        if (next.has(rule.id)) throw new Error(`Rule with id ${rule.id} does not have a unique ID.`);
        next.set(rule.id, clone(rule));
      }
      if (next.size > dnr.maxRules) throw new Error('Dynamic rule count exceeds the limit.');
      rules.clear();
      for (const [id, rule] of next) rules.set(id, rule);
    },
    async getDynamicRules() {
      return [...rules.values()].map(clone);
    }
  };

  // --- runtime messaging ---
  const onMessage = createEvent();
  const runtime = {
    id: extensionId,
    onMessage,
    onInstalled: createEvent(),
    onStartup: createEvent(),
    getURL: (path) => `chrome-extension://${extensionId}/${path}`,
    openOptionsPage: async () => { runtime.optionsOpened += 1; },
    optionsOpened: 0,
    /**
     * Sends a message to the registered `onMessage` listeners as if from `sender`.
     * Resolves with the first response, or undefined if no listener answers.
     */
    async sendMessage(message, sender = { id: extensionId }) {
      return new Promise((resolve) => {
        let answered = false;
        const respond = (value) => {
          if (!answered) {
            answered = true;
            resolve(clone(value));
          }
        };
        const results = onMessage.emit(clone(message), sender, respond);
        const async = results.some((r) => r === true);
        if (!async) setTimeout(() => respond(undefined), 0);
      });
    }
  };

  // --- tabs and scripting ---
  /** Tab ids that currently have the overlay script listening. */
  const receivers = new Map();
  const tabsApi = {
    onRemoved: createEvent(),
    sent: [],
    async get(tabId) {
      if (!tabs.has(tabId)) throw new Error(`No tab with id: ${tabId}.`);
      return clone(tabs.get(tabId));
    },
    async sendMessage(tabId, message) {
      tabsApi.sent.push({ tabId, message: clone(message) });
      const receiver = receivers.get(tabId);
      if (!receiver) throw new Error('Could not establish connection. Receiving end does not exist.');
      return receiver(clone(message));
    }
  };
  const scripting = {
    /** Set to true, or an Error, to make executeScript fail (chrome:// pages, the Web Store). */
    fail: false,
    injected: [],
    /** Called with the tab id after a successful injection. By default it installs a receiver. */
    onInject: (tabId) => { receivers.set(tabId, () => undefined); },
    async executeScript(injection) {
      const tabId = injection.target.tabId;
      if (scripting.fail) throw scripting.fail instanceof Error ? scripting.fail : new Error('Cannot access contents of the page.');
      scripting.injected.push({ tabId, files: injection.files });
      scripting.onInject(tabId);
      return [{ result: undefined }];
    }
  };

  // --- action ---
  const action = {
    onClicked: createEvent(),
    popups: new Map(),
    badge: new Map(),
    opened: [],
    openPopupFails: false,
    async setPopup({ tabId, popup }) { action.popups.set(tabId, popup); },
    async setBadgeText({ tabId, text }) { action.badge.set(tabId, text); },
    async openPopup() {
      if (action.openPopupFails) throw new Error('Could not open the popup.');
      action.opened.push(true);
    }
  };

  const chrome = {
    runtime,
    storage: {
      session: createStorageArea(options.session),
      local: createStorageArea(options.local)
    },
    declarativeNetRequest: dnr,
    tabs: tabsApi,
    scripting,
    action,
    webRequest: { onBeforeRequest: createEvent() },
    // Test helpers, not part of chrome.*
    _tabs: tabs,
    _receivers: receivers,
    _rules: rules
  };
  return chrome;
}
