// Stable rule ids and the shape of declarativeNetRequest rules.

/**
 * Gives each domain a stable rule id. Domains that already have an id keep it.
 * New domains get consecutive ids from `nextId`. Ids only ever grow, so they are
 * never reused and two domains never share one.
 * @param {Object<string, number>} blocked The stored map from domain to rule id.
 * @param {number} nextId The next unused id (starts at 1).
 * @param {string[]} domains Domains to block.
 * @returns {{blocked: Object<string, number>, nextId: number, added: string[]}}
 *   The new map, the new `nextId`, and the domains that got a new id (in order).
 */
export function allocateRuleIds(blocked, nextId, domains) {
  const map = { ...blocked };
  let next = nextId;
  const added = [];
  for (const domain of domains) {
    if (Object.prototype.hasOwnProperty.call(map, domain)) continue;
    map[domain] = next;
    next += 1;
    added.push(domain);
  }
  return { blocked: map, nextId: next, added };
}

/** Resource types a rule blocks. `main_frame` is left out on purpose. */
export const BLOCKED_RESOURCE_TYPES = Object.freeze([
  'sub_frame',
  'stylesheet',
  'script',
  'image',
  'font',
  'object',
  'xmlhttprequest',
  'ping',
  'csp_report',
  'media',
  'websocket',
  'other'
]);

/**
 * Builds the declarativeNetRequest rule that closes a tracker. It blocks the
 * domain and its subdomains, only for third-party requests, and never blocks
 * the navigation to the tracker's own site.
 * @param {string} domain The tracker domain.
 * @param {number} id The rule id from `allocateRuleIds`.
 * @returns {object} A dynamic rule.
 */
export function buildRule(domain, id) {
  return {
    id,
    priority: 1,
    action: { type: 'block' },
    condition: {
      requestDomains: [domain],
      domainType: 'thirdParty',
      resourceTypes: [...BLOCKED_RESOURCE_TYPES]
    }
  };
}
