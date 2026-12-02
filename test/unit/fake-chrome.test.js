import { describe, it, expect } from 'vitest';
import { createFakeChrome, createEvent } from '../fixtures/fake-chrome.js';

describe('createEvent', () => {
  it('calls listeners and returns their results', () => {
    const e = createEvent();
    e.addListener((x) => x + 1);
    e.addListener((x) => x * 2);
    expect(e.emit(5)).toEqual([6, 10]);
    expect(e.hasListeners()).toBe(true);
  });
});

describe('fake declarativeNetRequest', () => {
  it('adds and removes rules and refuses duplicate ids', async () => {
    const { declarativeNetRequest: dnr } = createFakeChrome();
    await dnr.updateDynamicRules({ addRules: [{ id: 1 }, { id: 2 }] });
    await expect(dnr.updateDynamicRules({ addRules: [{ id: 1 }] })).rejects.toThrow(/unique/);
    await dnr.updateDynamicRules({ removeRuleIds: [1] });
    expect((await dnr.getDynamicRules()).map((r) => r.id)).toEqual([2]);
  });

  it('rejects on demand and leaves the rules unchanged', async () => {
    const { declarativeNetRequest: dnr } = createFakeChrome();
    await dnr.updateDynamicRules({ addRules: [{ id: 1 }] });
    dnr.reject = true;
    await expect(dnr.updateDynamicRules({ addRules: [{ id: 2 }] })).rejects.toThrow();
    expect((await dnr.getDynamicRules()).map((r) => r.id)).toEqual([1]);
  });

  it('enforces the rule limit atomically', async () => {
    const { declarativeNetRequest: dnr } = createFakeChrome({ maxDynamicRules: 2 });
    await dnr.updateDynamicRules({ addRules: [{ id: 1 }] });
    await expect(dnr.updateDynamicRules({ addRules: [{ id: 2 }, { id: 3 }] })).rejects.toThrow(/limit/);
    expect((await dnr.getDynamicRules()).map((r) => r.id)).toEqual([1]);
  });
});

describe('fake runtime, tabs, scripting, action', () => {
  it('routes runtime messages to listeners, with async replies', async () => {
    const chrome = createFakeChrome();
    chrome.runtime.onMessage.addListener((msg, sender, respond) => {
      setTimeout(() => respond({ echo: msg.type, from: sender.id }), 1);
      return true;
    });
    expect(await chrome.runtime.sendMessage({ type: 'x' })).toEqual({ echo: 'x', from: 'test-extension-id' });
  });

  it('resolves undefined when no listener answers', async () => {
    const chrome = createFakeChrome();
    expect(await chrome.runtime.sendMessage({ type: 'x' })).toBeUndefined();
  });

  it('rejects tabs.sendMessage with no receiver, and accepts one after injection', async () => {
    const chrome = createFakeChrome({ tabs: [{ id: 1, url: 'https://a.example/' }] });
    await expect(chrome.tabs.sendMessage(1, { type: 'toggle' })).rejects.toThrow(/Receiving end/);
    await chrome.scripting.executeScript({ target: { tabId: 1 }, files: ['content/overlay.js'] });
    await expect(chrome.tabs.sendMessage(1, { type: 'toggle' })).resolves.toBeUndefined();
    expect(chrome.scripting.injected).toEqual([{ tabId: 1, files: ['content/overlay.js'] }]);
  });

  it('makes executeScript fail on demand', async () => {
    const chrome = createFakeChrome();
    chrome.scripting.fail = true;
    await expect(chrome.scripting.executeScript({ target: { tabId: 1 }, files: [] })).rejects.toThrow(/Cannot access/);
  });

  it('exposes tab url and incognito from tabs.get, and throws for unknown tabs', async () => {
    const chrome = createFakeChrome({ tabs: [{ id: 3, url: 'https://a.example/', incognito: true }] });
    expect(await chrome.tabs.get(3)).toMatchObject({ url: 'https://a.example/', incognito: true });
    await expect(chrome.tabs.get(9)).rejects.toThrow(/No tab/);
  });

  it('records popups and opens them unless told to fail', async () => {
    const chrome = createFakeChrome();
    await chrome.action.setPopup({ tabId: 1, popup: 'popup/popup.html' });
    await chrome.action.openPopup();
    expect(chrome.action.popups.get(1)).toBe('popup/popup.html');
    expect(chrome.action.opened).toHaveLength(1);
    chrome.action.openPopupFails = true;
    await expect(chrome.action.openPopup()).rejects.toThrow();
  });
});
