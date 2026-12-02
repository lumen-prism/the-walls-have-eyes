// Regenerates src/data/trackers.snapshot.json and src/data/psl.snapshot.json.
//
// Usage: node scripts/build-trackers.mjs [--tds file] [--psl file] [--out dir]
//
// Without --tds and --psl the two public sources are downloaded. This is the
// only network use in the repository. It never runs inside the extension or in
// the tests. The output is deterministic: sorted keys, no timestamps.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { domainToASCII, fileURLToPath } from 'node:url';

export const TDS_URL = 'https://staticcdn.duckduckgo.com/trackerblocking/v6/current/extension-tds.json';
export const PSL_URL = 'https://publicsuffix.org/list/public_suffix_list.dat';
export const TDS_LICENSE = 'CC BY-NC-SA 4.0';
export const PSL_LICENSE = 'MPL-2.0';

const ADVERTISING = new Set(['Advertising', 'Action Pixels', 'Ad Motivated Tracking', 'Ad Fraud']);
const ANALYTICS = new Set(['Analytics', 'Third-Party Analytics Marketing', 'Audience Measurement']);

/**
 * Maps upstream categories and a fingerprinting score to one of the five
 * categories. Precedence: replay, social, analytics, advertising, other.
 * @param {string[]} categories Upstream category names.
 * @param {number} fingerprinting Upstream fingerprinting score, 0 to 3.
 * @returns {'replay'|'social'|'analytics'|'advertising'|'other'}
 */
export function mapCategory(categories, fingerprinting) {
  const cats = Array.isArray(categories) ? categories : [];
  const hasAd = cats.some((c) => ADVERTISING.has(c));
  const hasAnalytics = cats.some((c) => ANALYTICS.has(c));
  if (cats.includes('Session Replay') || (fingerprinting === 3 && !hasAd && !hasAnalytics)) return 'replay';
  if (cats.some((c) => c.startsWith('Social'))) return 'social';
  if (hasAnalytics) return 'analytics';
  if (hasAd) return 'advertising';
  return 'other';
}

const byCodeUnit = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

function clampScore(n) {
  const v = Number.isFinite(n) ? Math.trunc(n) : 0;
  return Math.min(3, Math.max(0, v));
}

/**
 * Turns the upstream tracker blocklist into the bundled snapshot object.
 * @param {object} tds Parsed upstream `extension-tds.json`.
 * @returns {object} The tracker snapshot (version 1).
 */
export function transform(tds) {
  const entries = Object.entries(tds.trackers || {});
  const ownerNames = new Set();
  const display = new Map();
  for (const [, t] of entries) {
    const name = t.owner && t.owner.name;
    if (!name) continue;
    ownerNames.add(name);
    if (!display.has(name)) display.set(name, (t.owner.displayName || name));
  }
  const sortedNames = [...ownerNames].sort(byCodeUnit);
  const ownerId = new Map(sortedNames.map((n, i) => [n, i]));

  const trackers = {};
  for (const [key, t] of entries.sort((a, b) => byCodeUnit(a[0], b[0]))) {
    const name = t.owner && t.owner.name;
    if (!name) continue;
    const domain = String(t.domain || key).toLowerCase();
    const fp = clampScore(t.fingerprinting);
    trackers[domain] = [ownerId.get(name), mapCategory(t.categories, fp), fp];
  }

  const build = tds._builtWith && tds._builtWith['tracker-radar'];
  return {
    version: 1,
    source: {
      name: 'DuckDuckGo Tracker Blocklist',
      url: TDS_URL,
      build: typeof build === 'string' ? build : 'unknown',
      license: TDS_LICENSE
    },
    owners: sortedNames.map((name) => ({ name, displayName: display.get(name) })),
    trackers: Object.fromEntries(Object.entries(trackers).sort((a, b) => byCodeUnit(a[0], b[0])))
  };
}

/**
 * Trims the Public Suffix List to its ICANN rules, converted to punycode and
 * grouped by last label. Each entry is the rule without that label ("co" under
 * "uk" is co.uk, "*" under "ck" is *.ck, "!www" under "ck" is !www.ck). A bare
 * TLD rule is dropped because it equals the default rule "*".
 * @param {string} text Contents of `public_suffix_list.dat`.
 * @returns {object} The suffix snapshot (version 1).
 */
export function transformPsl(text) {
  const begin = text.indexOf('// ===BEGIN ICANN DOMAINS===');
  const end = text.indexOf('// ===END ICANN DOMAINS===');
  if (begin < 0 || end < begin) throw new Error('ICANN section markers not found in the suffix list');
  const groups = new Map();
  for (const raw of text.slice(begin, end).split(/\r?\n/)) {
    const line = raw.trim().split(/\s+/)[0];
    if (!line || line.startsWith('//')) continue;
    const neg = line.startsWith('!');
    const wild = line.startsWith('*.');
    const body = line.slice(neg ? 1 : 0);
    const labels = body.split('.').map((l) => (l === '*' ? l : domainToASCII(l).toLowerCase()));
    if (labels.some((l) => !l)) continue;
    if (labels.length < 2) continue;
    const tld = labels[labels.length - 1];
    const entry = (neg ? '!' : '') + labels.slice(0, -1).join('.');
    if (wild && labels[0] !== '*') continue;
    if (!groups.has(tld)) groups.set(tld, new Set());
    groups.get(tld).add(entry);
  }
  const rules = {};
  for (const tld of [...groups.keys()].sort(byCodeUnit)) rules[tld] = [...groups.get(tld)].sort(byCodeUnit);
  const commit = /^\/\/ COMMIT: ([0-9a-f]+)\s*$/m.exec(text);
  return {
    version: 1,
    source: {
      name: 'Public Suffix List',
      url: PSL_URL,
      build: commit ? commit[1] : 'unknown',
      license: PSL_LICENSE
    },
    rules
  };
}

/**
 * Serializes a tracker snapshot with one tracker per line (small and diff-friendly).
 * @param {object} snap Result of `transform`.
 * @returns {string}
 */
export function serializeTrackers(snap) {
  const lines = Object.entries(snap.trackers).map(([d, v]) => `    ${JSON.stringify(d)}: ${JSON.stringify(v)}`);
  const owners = snap.owners.map((o) => `    ${JSON.stringify(o)}`);
  return [
    '{',
    `  "version": ${snap.version},`,
    `  "source": ${JSON.stringify(snap.source)},`,
    '  "owners": [',
    owners.join(',\n'),
    '  ],',
    '  "trackers": {',
    lines.join(',\n'),
    '  }',
    '}',
    ''
  ].join('\n');
}

/**
 * Serializes a suffix snapshot with one last label per line.
 * @param {object} snap Result of `transformPsl`.
 * @returns {string}
 */
export function serializePsl(snap) {
  const lines = Object.entries(snap.rules).map(([tld, entries]) => `    ${JSON.stringify(tld)}: ${JSON.stringify(entries)}`);
  return [
    '{',
    `  "version": ${snap.version},`,
    `  "source": ${JSON.stringify(snap.source)},`,
    '  "rules": {',
    lines.join(',\n'),
    '  }',
    '}',
    ''
  ].join('\n');
}

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 2) {
    const k = argv[i];
    if (!['--tds', '--psl', '--out'].includes(k) || argv[i + 1] === undefined) {
      throw new Error(`Usage: node scripts/build-trackers.mjs [--tds file] [--psl file] [--out dir]`);
    }
    args[k.slice(2)] = argv[i + 1];
  }
  return args;
}

async function download(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Download failed (${res.status}): ${url}`);
  return res.text();
}

async function main() {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const args = parseArgs(process.argv.slice(2));
  const out = resolve(args.out || join(root, 'src/data'));
  const tdsText = args.tds ? await readFile(args.tds, 'utf8') : await download(TDS_URL);
  const pslText = args.psl ? await readFile(args.psl, 'utf8') : await download(PSL_URL);
  const trackers = transform(JSON.parse(tdsText));
  const psl = transformPsl(pslText);
  await mkdir(out, { recursive: true });
  const t = serializeTrackers(trackers);
  const p = serializePsl(psl);
  await writeFile(join(out, 'trackers.snapshot.json'), t);
  await writeFile(join(out, 'psl.snapshot.json'), p);
  const counts = {};
  for (const v of Object.values(trackers.trackers)) counts[v[1]] = (counts[v[1]] || 0) + 1;
  console.log(`trackers.snapshot.json: ${Object.keys(trackers.trackers).length} trackers, ${trackers.owners.length} owners, ${t.length} bytes`);
  console.log(`  by category: ${JSON.stringify(counts)}`);
  console.log(`psl.snapshot.json: ${Object.values(psl.rules).reduce((n, r) => n + r.length, 0)} rules, ${p.length} bytes`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  await main();
}
