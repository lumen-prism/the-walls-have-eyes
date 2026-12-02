import { describe, it, expect } from 'vitest';
import { emptyTab, recordRequest, summarize, recordVisit, alsoSeenAt, HISTORY_CAPS } from '../../src/core/aggregate.js';
import { smallIndex as index } from '../fixtures/index.js';

const record = (tab, domains) => domains.reduce((t, d) => recordRequest(t, d), tab);

describe('emptyTab and recordRequest', () => {
  it('starts empty and defaults site and incognito', () => {
    expect(emptyTab('www.example.com')).toEqual({ top: 'www.example.com', site: 'www.example.com', incognito: false, counts: {} });
    expect(emptyTab('www.example.com', 'example.com', true)).toMatchObject({ site: 'example.com', incognito: true });
  });

  it('counts per domain without mutating the old record', () => {
    const a = emptyTab('x.com');
    const b = recordRequest(a, 'doubleclick.net');
    const c = recordRequest(b, 'doubleclick.net');
    expect(a.counts).toEqual({});
    expect(b.counts).toEqual({ 'doubleclick.net': 1 });
    expect(c.counts).toEqual({ 'doubleclick.net': 2 });
  });
});

describe('summarize', () => {
  const tab = record(emptyTab('news.example', 'news.example'), [
    'doubleclick.net', 'doubleclick.net', 'doubleclick.net',
    'google-analytics.com', 'google-analytics.com',
    'hotjar.com',
    'facebook.com',
    'googleapis.com', 'googleapis.com'
  ]);

  it('lists trackers by count descending with a domain tie break', () => {
    const s = summarize(tab, index, new Set());
    expect(s.trackers.map((t) => [t.domain, t.count])).toEqual([
      ['doubleclick.net', 3],
      ['google-analytics.com', 2],
      ['googleapis.com', 2],
      ['facebook.com', 1],
      ['hotjar.com', 1]
    ]);
  });

  it('breaks ties by code unit order, so "-" sorts before letters', () => {
    const t = record(emptyTab('x.com'), ['googleapis.com', 'google-analytics.com']);
    expect(summarize(t, index, []).trackers.map((x) => x.domain)).toEqual(['google-analytics.com', 'googleapis.com']);
  });

  it('groups by company', () => {
    const s = summarize(tab, index, new Set());
    expect(s.companyCount).toBe(3);
    const google = s.companies.find((c) => c.owner === 'Google LLC');
    expect(google).toMatchObject({ displayName: 'Google', count: 7, domains: ['doubleclick.net', 'google-analytics.com', 'googleapis.com'], closedCount: 0 });
    expect(google.category).toBe('advertising');
    expect(s.companies.map((c) => c.owner)).toEqual(['Google LLC', 'Facebook, Inc.', 'Hotjar Ltd']);
  });

  it('reports counter numbers', () => {
    const s = summarize(tab, index, new Set());
    expect(s).toMatchObject({ eyeCount: 5, openCount: 5, companyCount: 3, requestCount: 9, site: 'news.example' });
  });

  it('handles closed trackers given as a Set, an array or the blocked map, and keeps them listed', () => {
    for (const closed of [new Set(['doubleclick.net']), ['doubleclick.net'], { 'doubleclick.net': 7 }]) {
      const s = summarize(tab, index, closed);
      expect(s.eyeCount).toBe(5);
      expect(s.openCount).toBe(4);
      expect(s.trackers.find((t) => t.domain === 'doubleclick.net').closed).toBe(true);
      expect(s.companies.find((c) => c.owner === 'Google LLC').closedCount).toBe(1);
    }
  });

  it('ignores closed domains that have no eye', () => {
    expect(summarize(tab, index, ['unseen.com']).openCount).toBe(5);
  });

  it('skips domains that are not in the index and handles an empty tab', () => {
    const t = record(emptyTab('x.com'), ['not-in-index.com']);
    expect(summarize(t, index, new Set()).eyeCount).toBe(0);
    expect(summarize(emptyTab('x.com'), index, undefined)).toMatchObject({ eyeCount: 0, companyCount: 0, requestCount: 0, trackers: [], companies: [] });
  });
});

describe('recordVisit', () => {
  it('puts the newest site first and removes duplicates', () => {
    let h = recordVisit({}, ['Google LLC'], 'a.com');
    h = recordVisit(h, ['Google LLC'], 'b.com');
    h = recordVisit(h, ['Google LLC'], 'a.com');
    expect(h['Google LLC']).toEqual(['a.com', 'b.com']);
  });

  it('does not change the input and ignores empty input', () => {
    const h = { X: ['a.com'] };
    const n = recordVisit(h, ['X'], 'b.com');
    expect(h).toEqual({ X: ['a.com'] });
    expect(n).toEqual({ X: ['b.com', 'a.com'] });
    expect(recordVisit(h, [], 'b.com')).toEqual(h);
    expect(recordVisit(h, ['X'], '')).toEqual(h);
  });

  it('caps sites per owner at 20', () => {
    let h = {};
    for (let i = 0; i < 30; i += 1) h = recordVisit(h, ['X'], `site${i}.com`);
    expect(h.X).toHaveLength(HISTORY_CAPS.sitesPerOwner);
    expect(h.X[0]).toBe('site29.com');
    expect(h.X[19]).toBe('site10.com');
  });

  it('caps owners at 500 and drops the oldest first', () => {
    let h = {};
    for (let i = 0; i < 510; i += 1) h = recordVisit(h, [`Owner ${i}`], 'a.com');
    const keys = Object.keys(h);
    expect(keys).toHaveLength(HISTORY_CAPS.maxOwners);
    expect(keys[0]).toBe('Owner 10');
    expect(keys.at(-1)).toBe('Owner 509');
  });

  it('refreshes an owner seen again so it is not dropped first', () => {
    const caps = { sitesPerOwner: 20, maxOwners: 3 };
    let h = {};
    for (const o of ['A', 'B', 'C']) h = recordVisit(h, [o], 'a.com', caps);
    h = recordVisit(h, ['A'], 'b.com', caps);
    h = recordVisit(h, ['D'], 'c.com', caps);
    expect(Object.keys(h)).toEqual(['C', 'A', 'D']);
  });

  it('keeps the cap even when one visit names more owners than the cap (counterexample found by P9)', () => {
    const caps = { sitesPerOwner: 20, maxOwners: 5 };
    const h = recordVisit({}, ['A', 'A ', 'Aa', 'Ab', 'Ac', 'A  '], 'a.com', caps);
    expect(Object.keys(h)).toHaveLength(5);
  });

  it('keeps the first-listed (busiest) owners when a single visit exceeds the cap', () => {
    const caps = { sitesPerOwner: 20, maxOwners: 2 };
    const h = recordVisit({ Old: ['x.com'] }, ['B', 'C', 'D'], 'y.com', caps);
    expect(Object.keys(h).sort()).toEqual(['B', 'C']);
  });
});

describe('alsoSeenAt', () => {
  const history = { X: ['now.com', 'a.com', 'b.com', 'c.com', 'd.com', 'e.com', 'f.com', 'g.com'] };

  it('excludes the current site and returns newest first', () => {
    expect(alsoSeenAt(history, 'X', 'now.com').sites).toEqual(['a.com', 'b.com', 'c.com', 'd.com', 'e.com']);
  });

  it('reports how many more there are', () => {
    expect(alsoSeenAt(history, 'X', 'now.com').more).toBe(2);
    expect(alsoSeenAt(history, 'X', 'now.com', 7)).toMatchObject({ more: 0 });
  });

  it('returns nothing for an unknown owner or only the current site', () => {
    expect(alsoSeenAt(history, 'Y', 'now.com')).toEqual({ sites: [], more: 0 });
    expect(alsoSeenAt({ X: ['now.com'] }, 'X', 'now.com')).toEqual({ sites: [], more: 0 });
  });
});
