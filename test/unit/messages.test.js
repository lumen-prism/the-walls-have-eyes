import { describe, it, expect, beforeEach } from 'vitest';
import { createWorker } from '../../src/background/service-worker.js';
import { createFakeChrome } from '../fixtures/fake-chrome.js';
import { smallSnapshot } from '../fixtures/index.js';
import { miniPslSnapshot } from '../fixtures/psl.js';

let chrome;
let worker;
const send = (message, sender) => chrome.runtime.sendMessage(message, sender);
const overlaySender = (tabId) => ({ id: 'test-extension-id', tab: { id: tabId } });
const request = (tabId, url, type = 'script') => worker.onBeforeRequest({ tabId, url, type, frameId: 0 });

beforeEach(async () => {
  chrome = createFakeChrome({
    tabs: [
      { id: 1, url: 'https://news.example.com/' },
      { id: 2, url: 'https://other.example.org/' }
    ]
  });
  worker = createWorker({ chrome, trackerSnapshot: smallSnapshot, pslSnapshot: miniPslSnapshot });
  request(1, 'https://news.example.com/', 'main_frame');
  for (const u of ['https://a.doubleclick.net/1', 'https://a.doubleclick.net/2', 'https://www.google-analytics.com/c', 'https://www.hotjar.com/h']) request(1, u);
  request(2, 'https://other.example.org/', 'main_frame');
  request(2, 'https://a.doubleclick.net/1');
  await worker.whenIdle();
});

describe('sender check', () => {
  it('gives no reply and has no effect for a foreign sender', async () => {
    expect(await send({ type: 'block', domains: ['doubleclick.net'] }, { id: 'someone-else' })).toBeUndefined();
    expect(await send({ type: 'setSetting', key: 'sound', value: true }, { id: 'someone-else' })).toBeUndefined();
    expect(await send({ type: 'forgetHistory' }, {})).toBeUndefined();
    expect(await send({ type: 'getTabData' }, null)).toBeUndefined();
    expect(chrome.storage.local.snapshot()).toEqual({});
    expect(chrome.declarativeNetRequest.calls).toHaveLength(0);
  });
});

describe('malformed messages', () => {
  const invalid = { ok: false, error: 'invalid-message' };

  it.each([
    [null],
    ['block'],
    [42],
    [[]],
    [{}],
    [{ type: 5 }],
    [{ type: 'nope' }],
    [{ type: 'block' }],
    [{ type: 'block', domains: 'a.com' }],
    [{ type: 'block', domains: [1] }],
    [{ type: 'unblock', domains: [{}] }],
    [{ type: 'setSetting', key: 'sound', value: 'yes' }],
    [{ type: 'setSetting', key: 'volume', value: true }],
    [{ type: 'getTabData', tabId: 'one' }],
    [{ type: 'getTabData', tabId: -3 }],
    [{ type: 'getTabData', tabId: 1.5 }]
  ])('rejects %j', async (message) => {
    expect(await send(message)).toEqual(invalid);
  });

  it('rejects an oversized domain list', async () => {
    expect(await send({ type: 'block', domains: Array(2001).fill('a.com') })).toEqual(invalid);
  });

  it('has no effect', () => {
    expect(chrome.storage.local.snapshot()).toEqual({});
  });
});

describe('getTabData', () => {
  it('returns the summary for the sender\'s own tab, in the shape of design section 5', async () => {
    const data = await send({ type: 'getTabData' }, overlaySender(1));
    expect(data.site).toBe('example.com');
    expect(data.trackers.map((t) => [t.domain, t.count])).toEqual([['doubleclick.net', 2], ['google-analytics.com', 1], ['hotjar.com', 1]]);
    expect(data.trackers[0]).toEqual({ domain: 'doubleclick.net', owner: 'Google LLC', displayName: 'Google', category: 'advertising', fingerprinting: 1, count: 2, closed: false });
    expect(data).toMatchObject({ eyeCount: 3, openCount: 3, companyCount: 2, requestCount: 4, settings: { sound: false }, blocked: [], alsoSeen: {} });
    expect(data.companies.map((c) => c.owner)).toEqual(['Google LLC', 'Hotjar Ltd']);
  });

  it('ignores a tabId sent by a content script and uses its own tab', async () => {
    const data = await send({ type: 'getTabData', tabId: 2 }, overlaySender(1));
    expect(data.requestCount).toBe(4);
  });

  it('lets an extension page ask for a given tab', async () => {
    const data = await send({ type: 'getTabData', tabId: 2 }, { id: 'test-extension-id' });
    expect(data.trackers.map((t) => t.domain)).toEqual(['doubleclick.net']);
  });

  it('returns only settings and blocked for the settings page (no tab)', async () => {
    await send({ type: 'block', domains: ['hotjar.com'] });
    const data = await send({ type: 'getTabData' }, { id: 'test-extension-id' });
    expect(data.eyeCount).toBe(0);
    expect(data.trackers).toEqual([]);
    expect(data.blocked).toEqual([{ domain: 'hotjar.com', owner: 'Hotjar Ltd', displayName: 'Hotjar', category: 'replay' }]);
  });

  it('marks closed trackers and keeps them listed', async () => {
    await send({ type: 'block', domains: ['doubleclick.net'] });
    const data = await send({ type: 'getTabData' }, overlaySender(1));
    expect(data.trackers.find((t) => t.domain === 'doubleclick.net').closed).toBe(true);
    expect(data).toMatchObject({ eyeCount: 3, openCount: 2 });
  });

  it('returns an empty summary for a tab with no data and for an unknown tab', async () => {
    chrome._tabs.set(5, { id: 5, url: 'chrome://extensions/' });
    expect(await send({ type: 'getTabData' }, overlaySender(5))).toMatchObject({ eyeCount: 0, trackers: [] });
    expect(await send({ type: 'getTabData' }, overlaySender(77))).toMatchObject({ eyeCount: 0, trackers: [] });
  });

  it('flushes pending tab data so history is written before it answers, and reports other sites', async () => {
    expect(chrome.storage.local.snapshot().history).toBeUndefined();
    const first = await send({ type: 'getTabData' }, overlaySender(1));
    // Both tabs were pending, so both visits are in the history now.
    expect(chrome.storage.local.snapshot().history).toEqual({
      'Google LLC': ['example.org', 'example.com'],
      'Hotjar Ltd': ['example.com']
    });
    expect(first.alsoSeen).toEqual({ 'Google LLC': ['example.org'] });
    const other = await send({ type: 'getTabData' }, overlaySender(2));
    expect(other.alsoSeen).toEqual({ 'Google LLC': ['example.com'] });
  });
});

describe('block and unblock', () => {
  it('blocks dataset domains, reports each result and stores the rule', async () => {
    const r = await send({ type: 'block', domains: ['doubleclick.net', 'hotjar.com'] });
    expect(r).toEqual({ results: { 'doubleclick.net': true, 'hotjar.com': true } });
    expect(chrome.storage.local.snapshot().blocked).toEqual({ 'doubleclick.net': 1, 'hotjar.com': 2 });
  });

  it('refuses domains that are not in the dataset', async () => {
    const r = await send({ type: 'block', domains: ['example.org', 'doubleclick.net'] });
    expect(r.results).toEqual({ 'example.org': false, 'doubleclick.net': true });
    expect(Object.keys(chrome.storage.local.snapshot().blocked)).toEqual(['doubleclick.net']);
  });

  it('reports false for every domain when the rule update is rejected', async () => {
    chrome.declarativeNetRequest.reject = true;
    const r = await send({ type: 'block', domains: ['doubleclick.net'] });
    expect(r.results).toEqual({ 'doubleclick.net': false });
    expect(chrome.storage.local.snapshot().blocked).toBeUndefined();
  });

  it('unblocks', async () => {
    await send({ type: 'block', domains: ['doubleclick.net'] });
    const r = await send({ type: 'unblock', domains: ['doubleclick.net'] });
    expect(r).toEqual({ results: { 'doubleclick.net': true } });
    expect(chrome.storage.local.snapshot().blocked).toEqual({});
  });
});

describe('settings, history and options', () => {
  it('persists the sound setting, off by default', async () => {
    expect((await send({ type: 'getTabData' }, overlaySender(1))).settings).toEqual({ sound: false });
    expect(await send({ type: 'setSetting', key: 'sound', value: true })).toEqual({ ok: true });
    expect(chrome.storage.local.snapshot().settings).toEqual({ sound: true });
    expect((await send({ type: 'getTabData' }, overlaySender(1))).settings).toEqual({ sound: true });
  });

  it('forgets the history only', async () => {
    await send({ type: 'getTabData' }, overlaySender(1));
    await send({ type: 'setSetting', key: 'sound', value: true });
    await send({ type: 'block', domains: ['hotjar.com'] });
    expect(await send({ type: 'forgetHistory' })).toEqual({ ok: true });
    expect(chrome.storage.local.snapshot()).toEqual({ settings: { sound: true }, blocked: { 'hotjar.com': 1 }, nextRuleId: 2 });
  });

  it('opens the options page on behalf of the overlay', async () => {
    expect(await send({ type: 'openOptions' }, overlaySender(1))).toEqual({ ok: true });
    expect(chrome.runtime.optionsOpened).toBe(1);
  });
});

describe('startup', () => {
  it('reconciles rules on install and on browser start', async () => {
    await chrome.storage.local.set({ blocked: { 'doubleclick.net': 4 }, nextRuleId: 5 });
    chrome.runtime.onInstalled.emit({ reason: 'update' });
    await new Promise((r) => setTimeout(r, 5));
    expect((await chrome.declarativeNetRequest.getDynamicRules()).map((r) => r.id)).toEqual([4]);
    await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: [4] });
    chrome.runtime.onStartup.emit();
    await new Promise((r) => setTimeout(r, 5));
    expect((await chrome.declarativeNetRequest.getDynamicRules()).map((r) => r.id)).toEqual([4]);
  });

  it('registers one message listener', () => {
    expect(chrome.runtime.onMessage.listenerCount).toBe(1);
  });
});
