import { describe, it, expect } from 'vitest';
import { readFileSync, statSync } from 'node:fs';

const dir = new URL('../../src/data/', import.meta.url);
const trackersUrl = new URL('trackers.snapshot.json', dir);
const pslUrl = new URL('psl.snapshot.json', dir);
const trackers = JSON.parse(readFileSync(trackersUrl, 'utf8'));
const psl = JSON.parse(readFileSync(pslUrl, 'utf8'));
const CATEGORIES = ['advertising', 'analytics', 'replay', 'social', 'other'];

describe('trackers.snapshot.json', () => {
  it('is version 1, under 100 KB, and names its license and upstream build', () => {
    expect(trackers.version).toBe(1);
    expect(statSync(trackersUrl).size).toBeLessThan(100 * 1024);
    expect(trackers.source.license).toBe('CC BY-NC-SA 4.0');
    expect(trackers.source.name).toContain('DuckDuckGo');
    expect(trackers.source.build).toMatch(/\S/);
    expect(trackers.source.build).not.toBe('unknown');
  });

  it('has a valid owner index, category and fingerprinting score for every tracker', () => {
    const entries = Object.entries(trackers.trackers);
    expect(entries.length).toBeGreaterThan(500);
    for (const [domain, [owner, category, fp]] of entries) {
      expect(domain).toBe(domain.toLowerCase());
      expect(Number.isInteger(owner) && owner >= 0 && owner < trackers.owners.length).toBe(true);
      expect(CATEGORIES).toContain(category);
      expect([0, 1, 2, 3]).toContain(fp);
    }
  });

  it('has owners with a name and display name, and uses all five categories', () => {
    for (const o of trackers.owners) {
      expect(typeof o.name).toBe('string');
      expect(typeof o.displayName).toBe('string');
    }
    const used = new Set(Object.values(trackers.trackers).map((t) => t[1]));
    expect([...used].sort()).toEqual([...CATEGORIES].sort());
  });

  it('is sorted and has no timestamps', () => {
    const keys = Object.keys(trackers.trackers);
    expect(keys).toEqual([...keys].sort());
    expect(readFileSync(trackersUrl, 'utf8')).not.toMatch(/\d{4}-\d{2}-\d{2}T/);
  });

  it('lists well-known trackers in the categories a person expects', () => {
    const cat = (d) => trackers.trackers[d]?.[1];
    expect(cat('google-analytics.com')).toBe('analytics');
    expect(cat('doubleclick.net')).toBe('advertising');
    expect(cat('facebook.com')).toBe('social');
  });
});

describe('psl.snapshot.json', () => {
  it('is version 1, under 100 KB, and names its license', () => {
    expect(psl.version).toBe(1);
    expect(statSync(pslUrl).size).toBeLessThan(100 * 1024);
    expect(psl.source.license).toBe('MPL-2.0');
    expect(psl.source.name).toBe('Public Suffix List');
  });

  it('groups rules by last label with non-empty entries', () => {
    expect(psl.rules.uk).toContain('co');
    expect(psl.rules.ck).toEqual(['!www', '*']);
    for (const [tld, entries] of Object.entries(psl.rules)) {
      expect(tld).toMatch(/^[a-z0-9-]+$/);
      expect(entries.length).toBeGreaterThan(0);
      for (const e of entries) expect(e).not.toBe('');
    }
  });
});
