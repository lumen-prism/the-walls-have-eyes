// Host names, registrable domains (eTLD+1) and the third-party test.
// Pure: takes a prepared suffix list and returns values.

const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;

/**
 * Lowercases a host, trims it, removes IPv6 brackets and trailing dots.
 * @param {string} host Any host name, possibly with a trailing dot or uppercase letters.
 * @returns {string} The normalized host, or '' when the input is not a usable string.
 */
export function normalizeHost(host) {
  if (typeof host !== 'string') return '';
  let h = host.trim().toLowerCase();
  if (h.startsWith('[') && h.endsWith(']')) h = h.slice(1, -1);
  return h.replace(/\.+$/, '');
}

function isIpLiteral(host) {
  return host.includes(':') || IPV4.test(host);
}

/**
 * Prepares the suffix snapshot for lookups.
 * @param {{rules: Object<string, string[]>}} snapshot The parsed psl.snapshot.json.
 * @returns {{normal: Set<string>, wildcard: Set<string>, exception: Set<string>}}
 *   Rule sets. A wildcard rule "*.ck" is stored as "ck", an exception "!www.ck" as "www.ck".
 */
export function buildPsl(snapshot) {
  const normal = new Set();
  const wildcard = new Set();
  const exception = new Set();
  const rules = (snapshot && snapshot.rules) || {};
  for (const tld of Object.keys(rules)) {
    for (const entry of rules[tld]) {
      if (entry.startsWith('!')) {
        exception.add(`${entry.slice(1)}.${tld}`);
      } else if (entry === '*') {
        wildcard.add(tld);
      } else if (entry.startsWith('*.')) {
        wildcard.add(`${entry.slice(2)}.${tld}`);
      } else {
        normal.add(`${entry}.${tld}`);
      }
    }
  }
  return { normal, wildcard, exception };
}

/**
 * Number of trailing labels that form the public suffix of a label list.
 * Follows the Public Suffix List algorithm: an exception rule wins, otherwise
 * the longest matching rule, otherwise the default rule "*" (one label).
 */
function suffixLength(labels, psl) {
  const n = labels.length;
  const tail = (k) => labels.slice(n - k).join('.');
  for (let k = n; k >= 2; k -= 1) {
    if (psl.exception.has(tail(k))) return k - 1;
  }
  for (let k = n; k >= 2; k -= 1) {
    if (psl.normal.has(tail(k)) || psl.wildcard.has(tail(k - 1))) return k;
  }
  return 1;
}

/**
 * Tells whether a host is itself a public suffix (for example "co.uk" or "com").
 * IP literals and the empty string are not public suffixes.
 * @param {string} host A host name.
 * @param {ReturnType<typeof buildPsl>} psl Prepared suffix list.
 * @returns {boolean}
 */
export function isPublicSuffix(host, psl) {
  const h = normalizeHost(host);
  if (!h || isIpLiteral(h)) return false;
  const labels = h.split('.');
  return suffixLength(labels, psl) >= labels.length;
}

/**
 * Returns the registrable domain (eTLD+1) of a host. A host with no registrable
 * part (an IP address, a single label such as "localhost", or a public suffix)
 * is its own site and is returned unchanged.
 * @param {string} host A host name.
 * @param {ReturnType<typeof buildPsl>} psl Prepared suffix list.
 * @returns {string} The registrable domain, or '' for an empty host.
 */
export function etld1(host, psl) {
  const h = normalizeHost(host);
  if (!h || isIpLiteral(h)) return h;
  const labels = h.split('.');
  if (labels.length < 2) return h;
  const len = suffixLength(labels, psl);
  if (len >= labels.length) return h;
  return labels.slice(labels.length - len - 1).join('.');
}

/**
 * A request is third-party when its registrable domain differs from the page's.
 * An empty host on either side is never third-party, because the site cannot be judged.
 * @param {string} reqHost Host of the request.
 * @param {string} topHost Host of the top-level page.
 * @param {ReturnType<typeof buildPsl>} psl Prepared suffix list.
 * @returns {boolean}
 */
export function isThirdParty(reqHost, topHost, psl) {
  const a = etld1(reqHost, psl);
  const b = etld1(topHost, psl);
  if (!a || !b) return false;
  return a !== b;
}
