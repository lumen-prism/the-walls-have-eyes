// Per-tab tracker state, kept in chrome.storage.session with a small write-behind cache.
//
// The service worker can be suspended at any time, so nothing here is the only copy:
// a change reaches storage within `delayMs` of the last change. A restart loses at
// most that window.

const KEY = (tabId) => `tab:${tabId}`;

/**
 * Creates a tab store.
 * @param {object} options
 * @param {{get: Function, set: Function, remove: Function}} options.storage A storage area (chrome.storage.session).
 * @param {number} [options.delayMs] Quiet time before dirty tabs are written.
 * @param {(entries: Array<{tabId: number, tab: object}>) => (void|Promise<void>)} [options.onFlush] Called after dirty tabs were written.
 * @returns {{get: Function, set: Function, flush: Function, delete: Function}}
 */
export function createTabStore({ storage, delayMs = 250, onFlush }) {
  const cache = new Map();
  const dirty = new Set();
  let timer = null;
  let flushing = Promise.resolve();

  const schedule = () => {
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      flush();
    }, delayMs);
  };

  async function writeDirty() {
    const ids = [...dirty];
    dirty.clear();
    const entries = ids.filter((id) => cache.has(id)).map((id) => ({ tabId: id, tab: cache.get(id) }));
    if (entries.length === 0) return;
    await storage.set(Object.fromEntries(entries.map((e) => [KEY(e.tabId), e.tab])));
    if (onFlush) {
      try {
        await onFlush(entries);
      } catch {
        // The hook is best effort (history); a failure must not break counting.
      }
    }
  }

  /**
   * Writes every changed tab to storage now.
   * @returns {Promise<void>}
   */
  function flush() {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    flushing = flushing.then(writeDirty, writeDirty);
    return flushing;
  }

  return {
    /**
     * Reads a tab's record (cache first, then storage).
     * @param {number} tabId
     * @returns {Promise<object|undefined>}
     */
    async get(tabId) {
      if (cache.has(tabId)) return cache.get(tabId);
      const stored = await storage.get(KEY(tabId));
      const tab = stored[KEY(tabId)];
      if (tab) cache.set(tabId, tab);
      return tab;
    },

    /**
     * Replaces a tab's record. It is written to storage after the quiet time.
     * @param {number} tabId
     * @param {object} tab
     */
    set(tabId, tab) {
      cache.set(tabId, tab);
      dirty.add(tabId);
      schedule();
    },

    flush,

    /**
     * Forgets a tab and removes its stored record.
     * @param {number} tabId
     * @returns {Promise<void>}
     */
    async delete(tabId) {
      cache.delete(tabId);
      dirty.delete(tabId);
      await flushing.catch(() => {});
      if (cache.has(tabId)) return;
      await storage.remove(KEY(tabId));
    }
  };
}
