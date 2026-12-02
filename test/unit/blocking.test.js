import { describe, it, expect, beforeEach } from 'vitest';
import { createBlocking, isValidDomain } from '../../src/background/blocking.js';
import { createFakeChrome } from '../fixtures/fake-chrome.js';
import { buildRule } from '../../src/core/blocking-rules.js';

let chrome;
let blocking;
const stored = () => chrome.storage.local.snapshot();
const ruleIds = async () => (await chrome.declarativeNetRequest.getDynamicRules()).map((r) => r.id);

beforeEach(() => {
  chrome = createFakeChrome();
  blocking = createBlocking({ chrome });
});

describe('isValidDomain', () => {
  it('accepts host names and rejects everything else', () => {
    expect(isValidDomain('doubleclick.net')).toBe(true);
    expect(isValidDomain('a.b-c.example.co.uk')).toBe(true);
    expect(isValidDomain('xn--55qx5d.cn')).toBe(true);
    for (const bad of ['', 'localhost', '__proto__', 'a b.com', 'a.com/path', 'http://a.com', '-a.com', 'a..com', 42, null, undefined]) {
      expect(isValidDomain(bad)).toBe(false);
    }
  });
});

describe('block', () => {
  it('adds a rule, then writes the map and the next id', async () => {
    const r = await blocking.block(['doubleclick.net']);
    expect(r).toEqual({ results: { 'doubleclick.net': true } });
    expect(stored()).toEqual({ blocked: { 'doubleclick.net': 1 }, nextRuleId: 2 });
    const rules = await chrome.declarativeNetRequest.getDynamicRules();
    expect(rules).toEqual([buildRule('doubleclick.net', 1)]);
  });

  it('gives different domains different ids in one call', async () => {
    await blocking.block(['a.com', 'b.com', 'c.com']);
    expect(stored().blocked).toEqual({ 'a.com': 1, 'b.com': 2, 'c.com': 3 });
    expect(await ruleIds()).toEqual([1, 2, 3]);
  });

  it('is idempotent: blocking the same domain twice creates no second rule', async () => {
    await blocking.block(['a.com']);
    const calls = chrome.declarativeNetRequest.calls.length;
    const r = await blocking.block(['a.com']);
    expect(r.results).toEqual({ 'a.com': true });
    expect(chrome.declarativeNetRequest.calls.length).toBe(calls);
    expect(await ruleIds()).toEqual([1]);
    expect(stored().nextRuleId).toBe(2);
  });

  it('keeps existing ids when new domains join', async () => {
    await blocking.block(['a.com']);
    await blocking.block(['b.com', 'a.com']);
    expect(stored().blocked).toEqual({ 'a.com': 1, 'b.com': 2 });
  });

  it('on rejection leaves storage and rules unchanged and reports false', async () => {
    await blocking.block(['a.com']);
    const before = stored();
    chrome.declarativeNetRequest.reject = true;
    const r = await blocking.block(['b.com', 'c.com']);
    expect(r.results).toEqual({ 'b.com': false, 'c.com': false });
    expect(stored()).toEqual(before);
    expect(await ruleIds()).toEqual([1]);
  });

  it('on a rule limit leaves everything unchanged', async () => {
    chrome = createFakeChrome({ maxDynamicRules: 1 });
    blocking = createBlocking({ chrome });
    await blocking.block(['a.com']);
    const r = await blocking.block(['b.com']);
    expect(r.results['b.com']).toBe(false);
    expect(stored().blocked).toEqual({ 'a.com': 1 });
  });

  it('works again after a rejection and does not skip ids', async () => {
    chrome.declarativeNetRequest.reject = true;
    await blocking.block(['a.com']);
    chrome.declarativeNetRequest.reject = false;
    await blocking.block(['b.com']);
    expect(stored().blocked).toEqual({ 'b.com': 1 });
  });

  it('rejects invalid domains without touching anything', async () => {
    const r = await blocking.block(['__proto__', 'a b', 5, 'ok.com']);
    expect(Object.keys(r.results).sort()).toEqual(['5', '__proto__', 'a b', 'ok.com']);
    expect(Object.entries(r.results).filter(([, ok]) => ok).map(([d]) => d)).toEqual(['ok.com']);
    expect(stored().blocked).toEqual({ 'ok.com': 1 });
    expect(await blocking.block('not an array')).toEqual({ results: {} });
    expect(await blocking.block([])).toEqual({ results: {} });
  });

  it('serializes concurrent calls so ids stay unique', async () => {
    await Promise.all([blocking.block(['a.com']), blocking.block(['b.com']), blocking.block(['c.com', 'a.com'])]);
    const ids = Object.values(stored().blocked);
    expect(new Set(ids).size).toBe(3);
    expect((await ruleIds()).sort()).toEqual(ids.sort());
  });

  it('survives a worker restart: a new instance sees the same state and adds no duplicate', async () => {
    await blocking.block(['a.com']);
    const restarted = createBlocking({ chrome });
    expect(await restarted.listBlocked()).toEqual(['a.com']);
    await restarted.block(['a.com', 'b.com']);
    expect(stored().blocked).toEqual({ 'a.com': 1, 'b.com': 2 });
    expect(await ruleIds()).toEqual([1, 2]);
  });
});

describe('unblock', () => {
  it('removes the rule and the map entry, and never reuses the id', async () => {
    await blocking.block(['a.com', 'b.com']);
    const r = await blocking.unblock(['a.com']);
    expect(r.results).toEqual({ 'a.com': true });
    expect(stored().blocked).toEqual({ 'b.com': 2 });
    expect(await ruleIds()).toEqual([2]);
    await blocking.block(['c.com']);
    expect(stored().blocked['c.com']).toBe(3);
  });

  it('treats a domain that is not closed as success without calling the API', async () => {
    const r = await blocking.unblock(['nope.com']);
    expect(r.results).toEqual({ 'nope.com': true });
    expect(chrome.declarativeNetRequest.calls).toHaveLength(0);
  });

  it('on rejection keeps the map and reports false', async () => {
    await blocking.block(['a.com']);
    chrome.declarativeNetRequest.reject = true;
    const r = await blocking.unblock(['a.com']);
    expect(r.results).toEqual({ 'a.com': false });
    expect(stored().blocked).toEqual({ 'a.com': 1 });
    expect(await ruleIds()).toEqual([1]);
  });
});

describe('listBlocked', () => {
  it('returns sorted domains', async () => {
    await blocking.block(['b.com', 'a.com']);
    expect(await blocking.listBlocked()).toEqual(['a.com', 'b.com']);
  });

  it('is empty at first', async () => {
    expect(await blocking.listBlocked()).toEqual([]);
  });
});

describe('reconcile', () => {
  it('does nothing when rules and map agree', async () => {
    await blocking.block(['a.com']);
    const calls = chrome.declarativeNetRequest.calls.length;
    expect(await blocking.reconcile()).toEqual({ added: 0, removed: 0 });
    expect(chrome.declarativeNetRequest.calls.length).toBe(calls);
  });

  it('adds rules that are in the map but missing (crash after write, or rules cleared)', async () => {
    await chrome.storage.local.set({ blocked: { 'a.com': 1, 'b.com': 2 }, nextRuleId: 3 });
    expect(await blocking.reconcile()).toEqual({ added: 2, removed: 0 });
    expect(await chrome.declarativeNetRequest.getDynamicRules()).toEqual([buildRule('a.com', 1), buildRule('b.com', 2)]);
  });

  it('removes orphan rules that are not in the map (crash between rules and write)', async () => {
    await chrome.declarativeNetRequest.updateDynamicRules({ addRules: [buildRule('orphan.com', 9)] });
    expect(await blocking.reconcile()).toEqual({ added: 0, removed: 1 });
    expect(await ruleIds()).toEqual([]);
  });

  it('replaces a rule whose id belongs to another domain', async () => {
    await chrome.storage.local.set({ blocked: { 'a.com': 1 }, nextRuleId: 2 });
    await chrome.declarativeNetRequest.updateDynamicRules({ addRules: [buildRule('wrong.com', 1)] });
    expect(await blocking.reconcile()).toEqual({ added: 1, removed: 1 });
    expect(await chrome.declarativeNetRequest.getDynamicRules()).toEqual([buildRule('a.com', 1)]);
  });

  it('does both at once and repairs nextRuleId', async () => {
    await chrome.storage.local.set({ blocked: { 'a.com': 5 } });
    await chrome.declarativeNetRequest.updateDynamicRules({ addRules: [buildRule('orphan.com', 2)] });
    await blocking.reconcile();
    expect(await chrome.declarativeNetRequest.getDynamicRules()).toEqual([buildRule('a.com', 5)]);
    expect(stored().nextRuleId).toBe(6);
  });

  it('is stable when run twice', async () => {
    await chrome.storage.local.set({ blocked: { 'a.com': 1 }, nextRuleId: 2 });
    await blocking.reconcile();
    expect(await blocking.reconcile()).toEqual({ added: 0, removed: 0 });
  });
});
