// Closing eyes: declarativeNetRequest dynamic rules plus the blocked map in storage.local.
//
// Storage holds `blocked` (domain -> rule id) and `nextRuleId`. Rules are added first and
// the map is written only after that succeeded. If the worker dies between the two
// steps, `reconcile` makes the rules match the map again.

import { allocateRuleIds, buildRule } from '../core/blocking-rules.js';

const HOST_PATTERN = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$|^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+xn--[a-z0-9-]+$/;

/**
 * Tells whether a string looks like a lowercase DNS host name (the form of every dataset domain).
 * @param {unknown} domain
 * @returns {boolean}
 */
export function isValidDomain(domain) {
  return typeof domain === 'string' && HOST_PATTERN.test(domain);
}

// Object.fromEntries creates own properties, so even a key such as "__proto__" is kept as data.
const resultsOf = (map) => ({ results: Object.fromEntries(map) });

/**
 * Creates the blocking module.
 * @param {{chrome: typeof chrome}} deps The chrome API (a fake in tests).
 * @returns {{block: Function, unblock: Function, listBlocked: Function, reconcile: Function}}
 */
export function createBlocking({ chrome }) {
  const local = chrome.storage.local;
  const dnr = chrome.declarativeNetRequest;

  // Read-modify-write steps run one at a time.
  let chain = Promise.resolve();
  const serial = (job) => {
    const run = chain.then(job, job);
    chain = run.catch(() => {});
    return run;
  };

  async function readState() {
    const { blocked = {}, nextRuleId = 1 } = await local.get({ blocked: {}, nextRuleId: 1 });
    return { blocked, nextRuleId };
  }

  return {
    /**
     * Closes trackers: adds one blocking rule per new domain.
     * A domain that is already closed counts as success and gets no second rule. If the
     * rule update fails, nothing is written and every new domain is reported as false.
     * @param {string[]} domains Tracker domains.
     * @returns {Promise<{results: Object<string, boolean>}>}
     */
    block(domains) {
      return serial(async () => {
        const results = new Map();
        const valid = [];
        for (const d of Array.isArray(domains) ? domains : []) {
          if (isValidDomain(d)) valid.push(d);
          else results.set(String(d), false);
        }
        if (valid.length === 0) return resultsOf(results);
        const state = await readState();
        const next = allocateRuleIds(state.blocked, state.nextRuleId, valid);
        for (const d of valid) results.set(d, true);
        if (next.added.length === 0) return resultsOf(results);
        try {
          await dnr.updateDynamicRules({ addRules: next.added.map((d) => buildRule(d, next.blocked[d])) });
        } catch {
          for (const d of next.added) results.set(d, false);
          return resultsOf(results);
        }
        await local.set({ blocked: next.blocked, nextRuleId: next.nextId });
        return resultsOf(results);
      });
    },

    /**
     * Opens trackers again: removes their rules. A domain that is not closed counts as success.
     * @param {string[]} domains Tracker domains.
     * @returns {Promise<{results: Object<string, boolean>}>}
     */
    unblock(domains) {
      return serial(async () => {
        const results = new Map();
        const list = (Array.isArray(domains) ? domains : []).filter((d) => typeof d === 'string');
        const state = await readState();
        const toRemove = list.filter((d) => Object.prototype.hasOwnProperty.call(state.blocked, d));
        for (const d of list) results.set(d, true);
        if (toRemove.length === 0) return resultsOf(results);
        try {
          await dnr.updateDynamicRules({ removeRuleIds: toRemove.map((d) => state.blocked[d]) });
        } catch {
          for (const d of toRemove) results.set(d, false);
          return resultsOf(results);
        }
        const blocked = { ...state.blocked };
        for (const d of toRemove) delete blocked[d];
        await local.set({ blocked });
        return resultsOf(results);
      });
    },

    /**
     * Lists the closed tracker domains.
     * @returns {Promise<string[]>} Sorted domains.
     */
    async listBlocked() {
      const { blocked } = await readState();
      return Object.keys(blocked).sort();
    },

    /**
     * Makes the dynamic rules match the blocked map: adds missing rules and removes
     * rules that are not in the map.
     * @returns {Promise<{added: number, removed: number}>}
     */
    reconcile() {
      return serial(async () => {
        const state = await readState();
        const rules = await dnr.getDynamicRules();
        const wanted = new Map(Object.entries(state.blocked).map(([domain, id]) => [id, domain]));
        const present = new Map(rules.map((r) => [r.id, r]));
        const removeRuleIds = [];
        const addRules = [];
        for (const rule of rules) {
          const domain = wanted.get(rule.id);
          const sameDomain = domain && rule.condition && Array.isArray(rule.condition.requestDomains) && rule.condition.requestDomains[0] === domain;
          if (!sameDomain) removeRuleIds.push(rule.id);
        }
        for (const [id, domain] of wanted) {
          const rule = present.get(id);
          const ok = rule && !removeRuleIds.includes(id);
          if (!ok) addRules.push(buildRule(domain, id));
        }
        if (removeRuleIds.length || addRules.length) await dnr.updateDynamicRules({ removeRuleIds, addRules });
        const maxId = Math.max(0, ...wanted.keys());
        if (state.nextRuleId <= maxId) await local.set({ nextRuleId: maxId + 1 });
        return { added: addRules.length, removed: removeRuleIds.length };
      });
    }
  };
}
