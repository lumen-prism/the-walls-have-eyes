import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { createHistory } from '../../src/background/history.js';
import { createTabStore } from '../../src/background/tab-store.js';
import { createFakeChrome } from '../fixtures/fake-chrome.js';
import { smallIndex as index } from '../fixtures/index.js';
import { emptyTab, recordRequest } from '../../src/core/aggregate.js';

let chrome;
let history;
const stored = () => chrome.storage.local.snapshot().history;
const tab = (site, domains, incognito = false) => domains.reduce((t, d) => recordRequest(t, d), emptyTab(`www.${site}`, site, incognito));

beforeEach(() => {
  chrome = createFakeChrome();
  history = createHistory({ storage: chrome.storage.local, index });
});

describe('recordTabs', () => {
  it('records the site under every company that watched', async () => {
    await history.recordTabs([{ tabId: 1, tab: tab('news.com', ['doubleclick.net', 'google-analytics.com', 'hotjar.com']) }]);
    expect(stored()).toEqual({ 'Google LLC': ['news.com'], 'Hotjar Ltd': ['news.com'] });
  });

  it('never records incognito tabs', async () => {
    await history.recordTabs([{ tabId: 1, tab: tab('secret.com', ['doubleclick.net'], true) }]);
    expect(stored()).toBeUndefined();
    expect(chrome.storage.local.snapshot()).toEqual({});
  });

  it('skips tabs without trackers or without a site', async () => {
    await history.recordTabs([{ tabId: 1, tab: tab('quiet.com', []) }, { tabId: 2, tab: { ...tab('x.com', ['doubleclick.net']), site: '' } }]);
    expect(stored()).toBeUndefined();
  });

  it('keeps newest first and no duplicates across visits', async () => {
    await history.recordTabs([{ tabId: 1, tab: tab('a.com', ['doubleclick.net']) }]);
    await history.recordTabs([{ tabId: 1, tab: tab('b.com', ['doubleclick.net']) }]);
    await history.recordTabs([{ tabId: 1, tab: tab('a.com', ['doubleclick.net']) }]);
    expect(stored()['Google LLC']).toEqual(['a.com', 'b.com']);
  });

  it('respects the caps: 20 sites per company', async () => {
    for (let i = 0; i < 30; i += 1) await history.recordTabs([{ tabId: 1, tab: tab(`site${i}.com`, ['doubleclick.net']) }]);
    expect(stored()['Google LLC']).toHaveLength(20);
    expect(stored()['Google LLC'][0]).toBe('site29.com');
  });

  it('does not write when nothing changes', async () => {
    await history.recordTabs([{ tabId: 1, tab: tab('a.com', ['doubleclick.net']) }]);
    let writes = 0;
    const set = chrome.storage.local.set;
    chrome.storage.local.set = async (...a) => { writes += 1; return set(...a); };
    await history.recordTabs([{ tabId: 1, tab: tab('a.com', ['doubleclick.net', 'doubleclick.net']) }]);
    expect(writes).toBe(0);
  });

  it('stores only site names, never paths, queries or titles', async () => {
    await history.recordTabs([{ tabId: 1, tab: tab('a.com', ['doubleclick.net']) }]);
    expect(JSON.stringify(stored())).not.toMatch(/[/?#]/);
  });
});

describe('forget', () => {
  it('empties the history and leaves other data alone', async () => {
    await chrome.storage.local.set({ settings: { sound: true }, blocked: { 'a.com': 1 } });
    await history.recordTabs([{ tabId: 1, tab: tab('a.com', ['doubleclick.net']) }]);
    await history.forget();
    expect(await history.read()).toEqual({});
    expect(chrome.storage.local.snapshot()).toEqual({ settings: { sound: true }, blocked: { 'a.com': 1 } });
  });
});

describe('alsoSeenFor', () => {
  it('lists other sites, newest first, leaving out the current one', async () => {
    await history.recordTabs([{ tabId: 1, tab: tab('a.com', ['doubleclick.net']) }]);
    await history.recordTabs([{ tabId: 1, tab: tab('b.com', ['doubleclick.net']) }]);
    await history.recordTabs([{ tabId: 1, tab: tab('now.com', ['doubleclick.net', 'hotjar.com']) }]);
    expect(await history.alsoSeenFor(['Google LLC', 'Hotjar Ltd', 'Facebook, Inc.'], 'now.com')).toEqual({ 'Google LLC': ['b.com', 'a.com'] });
  });
});

describe('history written on tab store flush', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('is written when the tab store flushes', async () => {
    const store = createTabStore({ storage: chrome.storage.session, onFlush: (e) => history.recordTabs(e) });
    store.set(1, tab('a.com', ['doubleclick.net']));
    expect(stored()).toBeUndefined();
    await vi.advanceTimersByTimeAsync(300);
    expect(stored()).toEqual({ 'Google LLC': ['a.com'] });
  });

  it('is not written for an incognito tab, even after a flush', async () => {
    const store = createTabStore({ storage: chrome.storage.session, onFlush: (e) => history.recordTabs(e) });
    store.set(1, tab('a.com', ['doubleclick.net'], true));
    await store.flush();
    expect(stored()).toBeUndefined();
  });
});
