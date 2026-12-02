import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createTabStore } from '../../src/background/tab-store.js';
import { createFakeChrome } from '../fixtures/fake-chrome.js';
import { emptyTab, recordRequest } from '../../src/core/aggregate.js';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const tabWith = (...domains) => domains.reduce((t, d) => recordRequest(t, d), emptyTab('news.example', 'news.example'));

describe('fake chrome storage', () => {
  it('clones values and supports the get forms', async () => {
    const { storage } = createFakeChrome();
    const value = { a: [1] };
    await storage.local.set({ k: value });
    value.a.push(2);
    expect(await storage.local.get('k')).toEqual({ k: { a: [1] } });
    expect(await storage.local.get(['k', 'missing'])).toEqual({ k: { a: [1] } });
    expect(await storage.local.get({ missing: 5 })).toEqual({ missing: 5 });
    await storage.local.remove('k');
    expect(await storage.local.get(null)).toEqual({});
  });
});

describe('createTabStore', () => {
  it('returns undefined for an unknown tab', async () => {
    const chrome = createFakeChrome();
    const store = createTabStore({ storage: chrome.storage.session });
    expect(await store.get(1)).toBeUndefined();
  });

  it('serves reads from the cache and writes to storage after 250 ms of quiet', async () => {
    const chrome = createFakeChrome();
    const store = createTabStore({ storage: chrome.storage.session });
    store.set(1, tabWith('a.com'));
    expect((await store.get(1)).counts).toEqual({ 'a.com': 1 });
    expect(chrome.storage.session.snapshot()).toEqual({});
    await vi.advanceTimersByTimeAsync(249);
    expect(chrome.storage.session.snapshot()).toEqual({});
    await vi.advanceTimersByTimeAsync(2);
    expect(chrome.storage.session.snapshot()['tab:1'].counts).toEqual({ 'a.com': 1 });
  });

  it('restarts the quiet period on every change', async () => {
    const chrome = createFakeChrome();
    const store = createTabStore({ storage: chrome.storage.session });
    store.set(1, tabWith('a.com'));
    await vi.advanceTimersByTimeAsync(200);
    store.set(1, tabWith('a.com', 'a.com'));
    await vi.advanceTimersByTimeAsync(200);
    expect(chrome.storage.session.snapshot()).toEqual({});
    await vi.advanceTimersByTimeAsync(60);
    expect(chrome.storage.session.snapshot()['tab:1'].counts).toEqual({ 'a.com': 2 });
  });

  it('keeps counts across a simulated worker restart', async () => {
    const chrome = createFakeChrome();
    const first = createTabStore({ storage: chrome.storage.session });
    first.set(7, tabWith('a.com', 'b.com', 'a.com'));
    await first.flush();
    // The worker is suspended: module state is gone, storage.session remains.
    const second = createTabStore({ storage: chrome.storage.session });
    expect((await second.get(7)).counts).toEqual({ 'a.com': 2, 'b.com': 1 });
  });

  it('loses at most the unflushed window on a restart', async () => {
    const chrome = createFakeChrome();
    const first = createTabStore({ storage: chrome.storage.session });
    first.set(7, tabWith('a.com'));
    await first.flush();
    first.set(7, tabWith('a.com', 'a.com'));
    const second = createTabStore({ storage: chrome.storage.session });
    expect((await second.get(7)).counts).toEqual({ 'a.com': 1 });
  });

  it('flush writes only changed tabs and calls onFlush with them', async () => {
    const chrome = createFakeChrome();
    const onFlush = vi.fn();
    const store = createTabStore({ storage: chrome.storage.session, onFlush });
    store.set(1, tabWith('a.com'));
    await store.flush();
    expect(onFlush).toHaveBeenCalledTimes(1);
    expect(onFlush.mock.calls[0][0].map((e) => e.tabId)).toEqual([1]);
    store.set(2, tabWith('b.com'));
    await store.flush();
    expect(onFlush.mock.calls[1][0].map((e) => e.tabId)).toEqual([2]);
    await store.flush();
    expect(onFlush).toHaveBeenCalledTimes(2);
  });

  it('survives a failing onFlush hook', async () => {
    const chrome = createFakeChrome();
    const store = createTabStore({ storage: chrome.storage.session, onFlush: () => { throw new Error('boom'); } });
    store.set(1, tabWith('a.com'));
    await expect(store.flush()).resolves.toBeUndefined();
    expect(chrome.storage.session.snapshot()['tab:1']).toBeDefined();
  });

  it('deletes a tab from cache and storage, and a pending flush does not bring it back', async () => {
    const chrome = createFakeChrome();
    const store = createTabStore({ storage: chrome.storage.session });
    store.set(1, tabWith('a.com'));
    await store.flush();
    store.set(1, tabWith('a.com', 'a.com'));
    await store.delete(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(chrome.storage.session.snapshot()).toEqual({});
    expect(await store.get(1)).toBeUndefined();
  });

  it('keeps tabs separate', async () => {
    const chrome = createFakeChrome();
    const store = createTabStore({ storage: chrome.storage.session });
    store.set(1, tabWith('a.com'));
    store.set(2, tabWith('b.com'));
    await store.flush();
    await store.delete(1);
    expect(Object.keys(chrome.storage.session.snapshot())).toEqual(['tab:2']);
  });
});
