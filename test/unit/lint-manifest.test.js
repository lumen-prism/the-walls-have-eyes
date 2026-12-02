import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { lintManifest } from '../../scripts/lint-manifest.mjs';

const good = JSON.parse(readFileSync(new URL('../fixtures/manifests/good.json', import.meta.url), 'utf8'));
const real = JSON.parse(readFileSync(new URL('../../manifest.json', import.meta.url), 'utf8'));
const mutate = (fn) => {
  const m = structuredClone(good);
  fn(m);
  return m;
};

describe('lintManifest', () => {
  it('accepts the good fixture and the real manifest', () => {
    expect(lintManifest(good)).toEqual([]);
    expect(lintManifest(real)).toEqual([]);
  });

  it('rejects a wrong manifest_version', () => {
    expect(lintManifest(mutate((m) => { m.manifest_version = 2; })).join()).toMatch(/manifest_version/);
  });

  it.each(['webRequestBlocking', 'tabs', 'activeTab', 'webNavigation', 'history', 'cookies'])(
    'rejects the forbidden permission %s',
    (p) => {
      const problems = lintManifest(mutate((m) => { m.permissions.push(p); }));
      expect(problems.join()).toContain(`forbidden permission: ${p}`);
    }
  );

  it('rejects a permission outside the spec', () => {
    expect(lintManifest(mutate((m) => { m.permissions.push('bookmarks'); })).join()).toMatch(/not in the spec/);
  });

  it('rejects default_popup', () => {
    const problems = lintManifest(mutate((m) => { m.action.default_popup = 'popup/popup.html'; }));
    expect(problems.join()).toMatch(/default_popup/);
  });

  it.each(['webRequest', 'declarativeNetRequest', 'storage', 'scripting'])('rejects a missing %s', (p) => {
    const problems = lintManifest(mutate((m) => { m.permissions = m.permissions.filter((x) => x !== p); }));
    expect(problems.join()).toContain(`missing required permission: ${p}`);
  });

  it('rejects other host permissions', () => {
    expect(lintManifest(mutate((m) => { m.host_permissions = ['https://example.com/*']; })).length).toBeGreaterThan(0);
  });

  it('rejects a relaxed content_security_policy', () => {
    const problems = lintManifest(mutate((m) => {
      m.content_security_policy = { extension_pages: "script-src 'self' 'unsafe-eval'; object-src 'self'" };
    }));
    expect(problems.join()).toMatch(/content_security_policy/);
  });

  it('rejects remote URLs anywhere in the manifest', () => {
    const problems = lintManifest(mutate((m) => { m.homepage_url = 'https://example.com'; }));
    expect(problems.join()).toMatch(/remote URL/);
  });

  it('rejects static content scripts and a low minimum Chrome version', () => {
    expect(lintManifest(mutate((m) => { m.content_scripts = [{ matches: ['<all_urls>'], js: ['a.js'] }]; })).join()).toMatch(/content_scripts/);
    expect(lintManifest(mutate((m) => { m.minimum_chrome_version = '110'; })).join()).toMatch(/minimum_chrome_version/);
  });

  it('rejects non-object input', () => {
    expect(lintManifest(null)).toEqual(['manifest is not an object']);
  });
});
