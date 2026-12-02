import { describe, it, expect, beforeEach } from 'vitest';
import { createWorker } from '../../src/background/service-worker.js';
import { createFakeChrome } from '../fixtures/fake-chrome.js';
import { smallSnapshot } from '../fixtures/index.js';
import { miniPslSnapshot } from '../fixtures/psl.js';

let chrome;
let worker;

const request = (tabId, url, type = 'script') => worker.onBeforeRequest({ tabId, url, type, frameId: 0 });
const settle = () => worker.whenIdle();
const counts = async (tabId) => (await worker.store.get(tabId))?.counts;

beforeEach(() => {
  chrome = createFakeChrome({
    tabs: [
      { id: 1, url: 'https://news.example.com/story' },
      { id: 2, url: 'https://www.blog.co.uk/post', incognito: true }
    ]
  });
  worker = createWorker({ chrome, trackerSnapshot: smallSnapshot, pslSnapshot: miniPslSnapshot });
});

describe('listener registration', () => {
  it('registers its listeners synchronously and observes only (no blocking)', () => {
    expect(chrome.webRequest.onBeforeRequest.listenerCount).toBe(1);
    expect(chrome.tabs.onRemoved.listenerCount).toBe(1);
  });
});

describe('request classification', () => {
  it('resets the tab on a main-frame request and stores the incognito flag', async () => {
    request(2, 'https://www.blog.co.uk/post', 'main_frame');
    await settle();
    expect(await worker.store.get(2)).toEqual({ top: 'www.blog.co.uk', site: 'blog.co.uk', incognito: true, counts: {} });
  });

  it('discards the previous page data on a new main-frame request', async () => {
    request(1, 'https://news.example.com/', 'main_frame');
    request(1, 'https://stats.g.doubleclick.net/x');
    await settle();
    expect(await counts(1)).toEqual({ 'doubleclick.net': 1 });
    request(1, 'https://other.example.org/', 'main_frame');
    await settle();
    expect(await counts(1)).toEqual({});
    expect((await worker.store.get(1)).site).toBe('example.org');
  });

  it('attributes a subdomain to the listed domain and counts every request', async () => {
    request(1, 'https://news.example.com/', 'main_frame');
    request(1, 'https://stats.g.doubleclick.net/a');
    request(1, 'https://doubleclick.net/b');
    request(1, 'https://www.google-analytics.com/c');
    await settle();
    expect(await counts(1)).toEqual({ 'doubleclick.net': 2, 'google-analytics.com': 1 });
  });

  it('uses the longest listed suffix', async () => {
    request(1, 'https://news.example.com/', 'main_frame');
    request(1, 'https://fonts.googleapis.com/css');
    request(1, 'https://maps.googleapis.com/js');
    await settle();
    expect(await counts(1)).toEqual({ 'fonts.googleapis.com': 1, 'googleapis.com': 1 });
  });

  it('ignores first-party requests, even to a listed domain', async () => {
    request(1, 'https://www.facebook.com/', 'main_frame');
    request(1, 'https://static.facebook.com/x.js');
    request(1, 'https://www.facebook.com/api');
    await settle();
    expect(await counts(1)).toEqual({});
  });

  it('ignores hosts that are not in the dataset', async () => {
    request(1, 'https://news.example.com/', 'main_frame');
    request(1, 'https://cdn.unlisted.net/x.js');
    request(1, 'https://notgoogle-analytics.com/x.js');
    await settle();
    expect(await counts(1)).toEqual({});
  });

  it('derives the top host from the tab URL when there is no prior state', async () => {
    request(1, 'https://stats.g.doubleclick.net/a');
    await settle();
    const tab = await worker.store.get(1);
    expect(tab.counts).toEqual({ 'doubleclick.net': 1 });
  });

  it('does not count a request without state when the tab URL is the tracker itself', async () => {
    chrome._tabs.set(5, { id: 5, url: 'https://doubleclick.net/', incognito: false });
    request(5, 'https://stats.g.doubleclick.net/a');
    await settle();
    expect(await counts(5)).toBeUndefined();
  });

  it('ignores requests from tabId -1, non-http URLs and bad URLs', async () => {
    request(-1, 'https://stats.g.doubleclick.net/a');
    request(1, 'chrome-extension://abc/x.js');
    request(1, 'data:text/plain,hi');
    request(1, 'not a url');
    worker.onBeforeRequest(undefined);
    await settle();
    expect(chrome.storage.session.snapshot()).toEqual({});
    expect(await counts(1)).toBeUndefined();
  });

  it('ignores a request for a tab it knows nothing about', async () => {
    request(99, 'https://stats.g.doubleclick.net/a');
    await settle();
    expect(await counts(99)).toBeUndefined();
  });

  it('keeps counting attempts to a closed tracker', async () => {
    await chrome.storage.local.set({ blocked: { 'doubleclick.net': 1 } });
    request(1, 'https://news.example.com/', 'main_frame');
    request(1, 'https://stats.g.doubleclick.net/a');
    await settle();
    expect(await counts(1)).toEqual({ 'doubleclick.net': 1 });
  });

  it('applies a main-frame reset before the requests that follow, even without waiting', async () => {
    request(1, 'https://old.example.org/', 'main_frame');
    request(1, 'https://ads.doubleclick.net/old');
    request(1, 'https://new.example.com/', 'main_frame');
    request(1, 'https://ads.doubleclick.net/new');
    request(1, 'https://ads.doubleclick.net/new2');
    await settle();
    expect(await counts(1)).toEqual({ 'doubleclick.net': 2 });
  });

  it('keeps tabs separate', async () => {
    request(1, 'https://news.example.com/', 'main_frame');
    request(2, 'https://www.blog.co.uk/', 'main_frame');
    request(1, 'https://ads.doubleclick.net/a');
    request(2, 'https://www.hotjar.com/a');
    await settle();
    expect(await counts(1)).toEqual({ 'doubleclick.net': 1 });
    expect(await counts(2)).toEqual({ 'hotjar.com': 1 });
  });

  it('counts requests to a tracker from a page on a public-suffix site correctly', async () => {
    request(2, 'https://www.blog.co.uk/post', 'main_frame');
    request(2, 'https://other.co.uk/x');
    request(2, 'https://ads.doubleclick.net/x');
    await settle();
    expect(await counts(2)).toEqual({ 'doubleclick.net': 1 });
  });
});

describe('restart and tab removal', () => {
  it('still reports counts collected before the worker was suspended', async () => {
    request(1, 'https://news.example.com/', 'main_frame');
    request(1, 'https://ads.doubleclick.net/a');
    await settle();
    await worker.store.flush();
    const restarted = createWorker({ chrome, trackerSnapshot: smallSnapshot, pslSnapshot: miniPslSnapshot });
    expect((await restarted.store.get(1)).counts).toEqual({ 'doubleclick.net': 1 });
    restarted.onBeforeRequest({ tabId: 1, url: 'https://ads.doubleclick.net/b', type: 'script' });
    await restarted.whenIdle();
    expect((await restarted.store.get(1)).counts).toEqual({ 'doubleclick.net': 2 });
  });

  it('deletes the stored data when the tab is closed', async () => {
    request(1, 'https://news.example.com/', 'main_frame');
    request(1, 'https://ads.doubleclick.net/a');
    await settle();
    await worker.store.flush();
    expect(chrome.storage.session.snapshot()['tab:1']).toBeDefined();
    chrome.tabs.onRemoved.emit(1);
    await settle();
    expect(chrome.storage.session.snapshot()['tab:1']).toBeUndefined();
    expect(await worker.store.get(1)).toBeUndefined();
  });
});
