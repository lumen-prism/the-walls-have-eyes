// Local-only visit history: which companies watched the user on which sites.
// Stored in chrome.storage.local as { [company]: [site eTLD+1, ...] }. Never for
// incognito tabs, never full URLs, capped by the core (20 sites, 500 companies).

import { recordVisit, alsoSeenAt, summarize } from '../core/aggregate.js';

const KEY = 'history';

/**
 * Creates the history module.
 * @param {object} deps
 * @param {{get: Function, set: Function, remove: Function}} deps.storage chrome.storage.local (or a fake).
 * @param {{trackers: Map<string, object>}} deps.index The tracker index.
 * @returns {{recordTabs: Function, forget: Function, alsoSeenFor: Function, read: Function}}
 */
export function createHistory({ storage, index }) {
  let chain = Promise.resolve();
  const serial = (job) => {
    const run = chain.then(job, job);
    chain = run.catch(() => {});
    return run;
  };

  async function read() {
    const stored = await storage.get(KEY);
    return stored[KEY] || {};
  }

  return {
    read,

    /**
     * Records the visits in flushed tab records. Incognito tabs and tabs without
     * trackers are skipped. Nothing is written when the history does not change.
     * @param {Array<{tabId: number, tab: {site: string, incognito: boolean, counts: object}}>} entries
     * @returns {Promise<void>}
     */
    recordTabs(entries) {
      return serial(async () => {
        const visits = [];
        for (const { tab } of entries) {
          if (!tab || tab.incognito || !tab.site) continue;
          const owners = summarize(tab, index, []).companies.map((c) => c.owner);
          if (owners.length) visits.push({ owners, site: tab.site });
        }
        if (visits.length === 0) return;
        const before = await read();
        let after = before;
        for (const v of visits) after = recordVisit(after, v.owners, v.site);
        if (JSON.stringify(after) !== JSON.stringify(before)) await storage.set({ [KEY]: after });
      });
    },

    /**
     * Deletes all history (and nothing else).
     * @returns {Promise<void>}
     */
    forget() {
      return serial(async () => {
        await storage.remove(KEY);
      });
    },

    /**
     * Other sites where each company was seen before.
     * @param {string[]} owners Company names.
     * @param {string} site The current page's eTLD+1, left out of the lists.
     * @returns {Promise<Object<string, string[]>>} Only companies with at least one other site.
     */
    async alsoSeenFor(owners, site) {
      const history = await read();
      const out = {};
      for (const owner of owners) {
        const { sites } = alsoSeenAt(history, owner, site, 20);
        if (sites.length) out[owner] = sites;
      }
      return out;
    }
  };
}
