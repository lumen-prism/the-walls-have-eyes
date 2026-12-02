import { describe, it, expect, beforeEach } from 'vitest';
import { createToolbarHandler, popupPathFor } from '../../src/background/toolbar.js';
import { createWorker } from '../../src/background/service-worker.js';
import { createFakeChrome } from '../fixtures/fake-chrome.js';
import { smallSnapshot } from '../fixtures/index.js';
import { miniPslSnapshot } from '../fixtures/psl.js';

let chrome;
let click;
const toggles = () => chrome.tabs.sent.filter((s) => s.message.type === 'toggle');

beforeEach(() => {
  chrome = createFakeChrome({ tabs: [{ id: 1, url: 'https://news.example.com/' }, { id: 2, url: 'chrome://extensions/' }] });
  click = createToolbarHandler({ chrome });
});

describe('path 1: the overlay is already in the page', () => {
  it('sends toggle once and does not inject', async () => {
    chrome._receivers.set(1, () => undefined);
    expect(await click({ id: 1 })).toBe('toggled');
    expect(toggles()).toHaveLength(1);
    expect(chrome.scripting.injected).toEqual([]);
    expect(chrome.action.popups.size).toBe(0);
  });
});

describe('path 2: inject and retry', () => {
  it('injects the overlay when nobody listens, then sends toggle again', async () => {
    expect(await click({ id: 1 })).toBe('injected');
    expect(chrome.scripting.injected).toEqual([{ tabId: 1, files: ['content/overlay.js'] }]);
    expect(toggles()).toHaveLength(2);
    expect(chrome.action.popups.size).toBe(0);
  });

  it('injects only once: the second click finds the receiver', async () => {
    await click({ id: 1 });
    expect(await click({ id: 1 })).toBe('toggled');
    expect(chrome.scripting.injected).toHaveLength(1);
  });
});

describe('path 3: injection fails, so the popup is used', () => {
  beforeEach(() => { chrome.scripting.fail = true; });

  it('attaches the popup to that tab and opens it', async () => {
    expect(await click({ id: 2 })).toBe('popup');
    expect(chrome.action.popups.get(2)).toBe('popup/popup.html?mode=popup&tabId=2');
    expect(chrome.action.opened).toHaveLength(1);
    expect(chrome.action.popups.has(1)).toBe(false);
  });

  it('puts a badge on the tab when the popup cannot open yet', async () => {
    chrome.action.openPopupFails = true;
    expect(await click({ id: 2 })).toBe('popup-badge');
    expect(chrome.action.popups.get(2)).toBeDefined();
    expect(chrome.action.badge.get(2)).toBe('!');
  });

  it('also falls back when the overlay is injected but never answers', async () => {
    chrome.scripting.fail = false;
    chrome.scripting.onInject = () => {};
    expect(await click({ id: 1 })).toBe('popup');
    expect(chrome.action.popups.get(1)).toBe(popupPathFor(1));
  });
});

describe('bad input', () => {
  it('ignores a click without a tab id', async () => {
    expect(await click({})).toBe('ignored');
    expect(await click(undefined)).toBe('ignored');
    expect(await click({ id: -1 })).toBe('ignored');
    expect(chrome.tabs.sent).toEqual([]);
  });
});

describe('wiring', () => {
  it('the worker registers the toolbar listener and never sets a default popup', () => {
    createWorker({ chrome, trackerSnapshot: smallSnapshot, pslSnapshot: miniPslSnapshot });
    expect(chrome.action.onClicked.listenerCount).toBe(1);
    expect(chrome.action.popups.size).toBe(0);
  });

  it('a real click event reaches the handler', async () => {
    createWorker({ chrome, trackerSnapshot: smallSnapshot, pslSnapshot: miniPslSnapshot });
    await Promise.all(chrome.action.onClicked.emit({ id: 1 }));
    expect(chrome.scripting.injected).toHaveLength(1);
  });
});
