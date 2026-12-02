// Matches request hosts against the tracker dataset.

import { normalizeHost } from './domain.js';

/**
 * Builds a lookup index from the tracker snapshot.
 * @param {{owners: {name: string, displayName: string}[], trackers: Object<string, [number, string, number]>}} snapshot
 *   The parsed trackers.snapshot.json.
 * @returns {{trackers: Map<string, {domain: string, owner: string, displayName: string, category: string, fingerprinting: number}>}}
 */
export function buildIndex(snapshot) {
  const trackers = new Map();
  const owners = (snapshot && snapshot.owners) || [];
  const entries = (snapshot && snapshot.trackers) || {};
  for (const domain of Object.keys(entries)) {
    const [ownerId, category, fingerprinting] = entries[domain];
    const owner = owners[ownerId];
    if (!owner) continue;
    trackers.set(domain, {
      domain,
      owner: owner.name,
      displayName: owner.displayName || owner.name,
      category,
      fingerprinting
    });
  }
  return { trackers };
}

/**
 * Finds the dataset entry for a host. The host is tried from most to least
 * specific label list, so the longest listed suffix wins and a subdomain of a
 * listed domain matches. A host that merely ends with a listed name, without a
 * label boundary, does not match.
 * @param {string} host A request host.
 * @param {ReturnType<typeof buildIndex>} index The index from `buildIndex`.
 * @returns {{domain: string, owner: string, displayName: string, category: string, fingerprinting: number} | null}
 *   The matching entry, or null when the host is not in the dataset.
 */
export function lookup(host, index) {
  const h = normalizeHost(host);
  if (!h) return null;
  const labels = h.split('.');
  for (let i = 0; i < labels.length; i += 1) {
    const hit = index.trackers.get(labels.slice(i).join('.'));
    if (hit) return hit;
  }
  return null;
}
