import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { build } from 'esbuild';
import { bundleOptions } from '../../scripts/build.mjs';
import { lintManifest } from '../../scripts/lint-manifest.mjs';
import { FORBIDDEN } from '../fixtures/privacy-rules.js';

// Task 27.1. The privacy test scans the sources. This one scans what is actually shipped:
// the minified bundles (built in memory, so no dist/ is needed), the HTML pages and the manifest.
const url = (p) => new URL(`../../${p}`, import.meta.url);
const read = (p) => readFileSync(url(p), 'utf8');

async function bundles() {
  const out = {};
  for (const options of bundleOptions('/virtual')) {
    const result = await build({ ...options, write: false, logLevel: 'silent' });
    out[options.outfile.split('/').slice(-2).join('/')] = result.outputFiles[0].text;
  }
  return out;
}

describe('the shipped build', () => {
  it('contains none of the forbidden network and injection APIs', async () => {
    const files = await bundles();
    for (const [name, text] of Object.entries(files)) {
      for (const rule of FORBIDDEN.filter((r) => r.name !== 'http(s) URL')) {
        expect(rule.re.test(text), `${name} contains ${rule.name}`).toBe(false);
      }
      expect(/\bimportScripts\b|\bEventSource\b|\bnew\s+Worker\s*\(|\bimport\s*\(/.test(text), `${name} loads code at run time`).toBe(false);
    }
  });

  it('contains no URL except the two source URLs that the snapshots carry as data', async () => {
    const allowed = new Set([
      JSON.parse(read('src/data/trackers.snapshot.json')).source.url,
      JSON.parse(read('src/data/psl.snapshot.json')).source.url
    ]);
    expect(allowed.size).toBe(2);
    const found = new Set();
    for (const [name, text] of Object.entries(await bundles())) {
      for (const m of text.matchAll(/(?:https?|wss?|ftp):\/\/[^"'`\s)<>\\]+/gi)) {
        found.add(m[0]);
        expect(allowed.has(m[0]), `${name} contains ${m[0]}`).toBe(true);
      }
    }
    // They are metadata strings only: nothing in the code ever reads them as a request target.
    expect([...found].every((u) => allowed.has(u))).toBe(true);
  });

  it('has HTML pages with no remote references, inline scripts or inline handlers', () => {
    for (const page of readdirSync(url('src/popup')).filter((f) => f.endsWith('.html'))) {
      const html = read(`src/popup/${page}`);
      expect(/https?:\/\/|\/\/[a-z0-9.-]+\.[a-z]{2,}/i.test(html), `${page} has a remote reference`).toBe(false);
      expect(/<script(?![^>]*\bsrc=)/i.test(html), `${page} has an inline script`).toBe(false);
      expect(/\son[a-z]+\s*=/i.test(html), `${page} has an inline handler`).toBe(false);
      expect(/<style/i.test(html), `${page} has inline style`).toBe(false);
    }
  });

  it('passes the manifest lint and keeps the default content security policy', () => {
    const manifest = JSON.parse(read('manifest.json'));
    expect(lintManifest(manifest)).toEqual([]);
    expect(manifest.content_security_policy).toBeUndefined();
    expect(manifest.permissions.slice().sort()).toEqual(['declarativeNetRequest', 'scripting', 'storage', 'webRequest']);
    expect(manifest.host_permissions).toEqual(['<all_urls>']);
    expect(manifest.web_accessible_resources).toBeUndefined();
    expect(manifest.externally_connectable).toBeUndefined();
  });
});
