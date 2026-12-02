// Checks manifest.json for Manifest V3 and least privilege (requirement R9.5).
// Usage: node scripts/lint-manifest.mjs [path/to/manifest.json]
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const REQUIRED_PERMISSIONS = ['webRequest', 'declarativeNetRequest', 'storage', 'scripting'];
export const FORBIDDEN_PERMISSIONS = [
  'webRequestBlocking',
  'webRequestAuthProvider',
  'tabs',
  'activeTab',
  'webNavigation',
  'history',
  'cookies'
];
const MIN_CHROME = 127;

/**
 * Collects every string value in a JSON-like structure.
 * @param {unknown} value
 * @param {string[]} out
 * @returns {string[]}
 */
function collectStrings(value, out = []) {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) value.forEach((v) => collectStrings(v, out));
  else if (value && typeof value === 'object') Object.values(value).forEach((v) => collectStrings(v, out));
  return out;
}

/**
 * Lints a parsed manifest.
 * @param {any} manifest Parsed manifest object.
 * @returns {string[]} Problems found. Empty when the manifest is acceptable.
 */
export function lintManifest(manifest) {
  const problems = [];
  if (!manifest || typeof manifest !== 'object') return ['manifest is not an object'];

  if (manifest.manifest_version !== 3) {
    problems.push(`manifest_version must be 3, got ${JSON.stringify(manifest.manifest_version)}`);
  }

  const permissions = Array.isArray(manifest.permissions) ? manifest.permissions : [];
  const optional = Array.isArray(manifest.optional_permissions) ? manifest.optional_permissions : [];
  for (const p of REQUIRED_PERMISSIONS) {
    if (!permissions.includes(p)) problems.push(`missing required permission: ${p}`);
  }
  for (const p of [...permissions, ...optional]) {
    if (FORBIDDEN_PERMISSIONS.includes(p)) problems.push(`forbidden permission: ${p}`);
    else if (!REQUIRED_PERMISSIONS.includes(p)) problems.push(`permission not in the spec: ${p}`);
  }

  const hosts = manifest.host_permissions;
  if (!Array.isArray(hosts) || hosts.length !== 1 || hosts[0] !== '<all_urls>') {
    problems.push('host_permissions must be exactly ["<all_urls>"]');
  }

  if (manifest.action && manifest.action.default_popup !== undefined) {
    problems.push('action.default_popup must not be set (it disables action.onClicked)');
  }
  if (manifest.browser_action || manifest.page_action) {
    problems.push('browser_action and page_action are not allowed in Manifest V3');
  }
  if (manifest.content_scripts !== undefined) {
    problems.push('static content_scripts are not allowed (the overlay is injected on demand)');
  }

  if (manifest.content_security_policy !== undefined) {
    const csp = manifest.content_security_policy;
    const text = typeof csp === 'string' ? csp : JSON.stringify(csp);
    if (/unsafe-eval|unsafe-inline|wasm-unsafe-eval|\*|https?:/i.test(text)) {
      problems.push('content_security_policy is relaxed; keep the default');
    }
  }

  const major = parseInt(String(manifest.minimum_chrome_version || ''), 10);
  if (!(major >= MIN_CHROME)) {
    problems.push(`minimum_chrome_version must be ${MIN_CHROME} or higher`);
  }

  for (const s of collectStrings(manifest)) {
    if (/https?:\/\//i.test(s)) problems.push(`remote URL in manifest: ${s}`);
  }

  return problems;
}

async function main() {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const file = process.argv[2] || join(root, 'manifest.json');
  let manifest;
  try {
    manifest = JSON.parse(await readFile(file, 'utf8'));
  } catch (err) {
    console.error(`Cannot read ${file}: ${err.message}`);
    process.exit(1);
  }
  const problems = lintManifest(manifest);
  if (problems.length) {
    console.error(`manifest lint failed (${file}):`);
    for (const p of problems) console.error(`  - ${p}`);
    process.exit(1);
  }
  console.log('manifest lint: ok');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  await main();
}
