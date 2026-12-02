// Per-tab request counts, summaries, and the local visit history.
// All updates are immutable: they return new objects.

/** Default history caps (requirement R9.2). */
export const HISTORY_CAPS = Object.freeze({ sitesPerOwner: 20, maxOwners: 500 });

/**
 * Creates the record for a new top-level page.
 * @param {string} top Host of the top-level page.
 * @param {string} [site] The page's eTLD+1. Defaults to `top`.
 * @param {boolean} [incognito] Whether the tab is in an incognito window.
 * @returns {{top: string, site: string, incognito: boolean, counts: Object<string, number>}}
 */
export function emptyTab(top, site = top, incognito = false) {
  return { top, site, incognito: Boolean(incognito), counts: {} };
}

/**
 * Counts one matched third-party request for a tracker domain.
 * @param {ReturnType<typeof emptyTab>} tab The current record.
 * @param {string} domain The dataset domain the request was attributed to.
 * @returns {ReturnType<typeof emptyTab>} A new record with the count raised by one.
 */
export function recordRequest(tab, domain) {
  const counts = { ...tab.counts, [domain]: (tab.counts[domain] || 0) + 1 };
  return { ...tab, counts };
}

function toSet(closed) {
  if (closed instanceof Set) return closed;
  if (Array.isArray(closed)) return new Set(closed);
  if (closed && typeof closed === 'object') return new Set(Object.keys(closed));
  return new Set();
}

const byCountThenName = (a, b, key) => b.count - a.count || (a[key] < b[key] ? -1 : a[key] > b[key] ? 1 : 0);

/**
 * Summarizes a tab for display. Trackers are sorted by request count, highest
 * first, ties by domain ascending. Domains missing from the index are skipped.
 * Closed trackers stay in the list so their eyes can be shown as closed.
 * @param {ReturnType<typeof emptyTab>} tab The tab record.
 * @param {{trackers: Map<string, object>}} index The index from `buildIndex`.
 * @param {Set<string>|string[]|Object<string, number>} closed Blocked tracker domains.
 * @returns {{site: string, trackers: object[], companies: object[], eyeCount: number, openCount: number, companyCount: number, requestCount: number}}
 *   Each tracker has domain, owner, displayName, category, fingerprinting, count and closed.
 *   Each company has owner, displayName, category (of its busiest tracker), domains, count, closedCount.
 */
export function summarize(tab, index, closed) {
  const closedSet = toSet(closed);
  const trackers = [];
  for (const domain of Object.keys(tab.counts)) {
    const entry = index.trackers.get(domain);
    if (!entry) continue;
    trackers.push({
      domain,
      owner: entry.owner,
      displayName: entry.displayName,
      category: entry.category,
      fingerprinting: entry.fingerprinting,
      count: tab.counts[domain],
      closed: closedSet.has(domain)
    });
  }
  trackers.sort((a, b) => byCountThenName(a, b, 'domain'));

  const byOwner = new Map();
  for (const t of trackers) {
    let c = byOwner.get(t.owner);
    if (!c) {
      // Trackers arrive busiest first, so the first one sets the company's category.
      c = { owner: t.owner, displayName: t.displayName, category: t.category, domains: [], count: 0, closedCount: 0 };
      byOwner.set(t.owner, c);
    }
    c.domains.push(t.domain);
    c.count += t.count;
    if (t.closed) c.closedCount += 1;
  }
  const companies = [...byOwner.values()].sort((a, b) => byCountThenName(a, b, 'owner'));

  return {
    site: tab.site,
    trackers,
    companies,
    eyeCount: trackers.length,
    openCount: trackers.filter((t) => !t.closed).length,
    companyCount: companies.length,
    requestCount: trackers.reduce((n, t) => n + t.count, 0)
  };
}

/**
 * Records that a site was visited while these companies were watching.
 * Keeps at most `caps.sitesPerOwner` sites per company (newest first, no
 * duplicates) and at most `caps.maxOwners` companies (oldest dropped first;
 * companies named by an integer-like string count as oldest-by-number, a limit
 * of JavaScript object key order).
 * @param {Object<string, string[]>} history The stored history.
 * @param {string[]} owners Company names seen on this page.
 * @param {string} site The page's eTLD+1.
 * @param {{sitesPerOwner: number, maxOwners: number}} [caps] Limits.
 * @returns {Object<string, string[]>} The new history.
 */
export function recordVisit(history, owners, site, caps = HISTORY_CAPS) {
  if (!site || !Array.isArray(owners) || owners.length === 0) return { ...history };
  const next = { ...history };
  for (const owner of new Set(owners)) {
    const previous = next[owner] || [];
    delete next[owner];
    next[owner] = [site, ...previous.filter((s) => s !== site)].slice(0, caps.sitesPerOwner);
  }
  const keys = Object.keys(next);
  const excess = keys.length - caps.maxOwners;
  if (excess > 0) {
    const current = new Set(owners);
    let dropped = 0;
    for (const key of keys) {
      if (dropped >= excess) break;
      if (current.has(key)) continue;
      delete next[key];
      dropped += 1;
    }
  }
  return next;
}

/**
 * Lists other sites where a company was seen before.
 * @param {Object<string, string[]>} history The stored history.
 * @param {string} owner Company name.
 * @param {string} currentSite The page being viewed, which is left out.
 * @param {number} [limit] How many sites to return.
 * @returns {{sites: string[], more: number}} Up to `limit` sites, newest first, and how many more there are.
 */
export function alsoSeenAt(history, owner, currentSite, limit = 5) {
  const all = (history[owner] || []).filter((s) => s !== currentSite);
  return { sites: all.slice(0, limit), more: Math.max(0, all.length - limit) };
}
