// jsdom helpers for the content script tests.
import { JSDOM } from 'jsdom';
import { createEvent } from './fake-chrome.js';

/**
 * Creates a jsdom page with a few elements of its own.
 * @param {string} [body]
 * @returns {{window: Window, document: Document}}
 */
export function createPage(body = '<main><h1>Hello</h1><a href="/x">link</a><input id="field"></main>') {
  const dom = new JSDOM(`<!doctype html><html lang="en"><head><title>t</title></head><body>${body}</body></html>`, {
    pretendToBeVisual: true,
    url: 'https://news.example.com/story',
    runScripts: 'outside-only'
  });
  return { window: dom.window, document: dom.window.document, dom };
}

/** A fake chrome for the overlay: sendMessage answers from `replies`. */
export function createOverlayChrome(replies = {}) {
  const sent = [];
  const chrome = {
    runtime: {
      id: 'test-extension-id',
      onMessage: createEvent(),
      sent,
      async sendMessage(message) {
        sent.push(message);
        const reply = replies[message.type];
        if (typeof reply === 'function') return reply(message);
        return reply;
      }
    }
  };
  return chrome;
}

/** A summary with no trackers, in the shape of the getTabData reply. */
export const emptyData = Object.freeze({
  site: 'example.com',
  trackers: [],
  companies: [],
  eyeCount: 0,
  openCount: 0,
  companyCount: 0,
  requestCount: 0,
  blocked: [],
  settings: { sound: false },
  alsoSeen: {}
});

/** Lets pending promise callbacks run. */
export const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

import { buildIndex } from '../../src/core/match.js';
import { emptyTab, recordRequest, summarize } from '../../src/core/aggregate.js';

const CATEGORY_CYCLE = ['advertising', 'analytics', 'replay', 'social', 'other'];

/**
 * Builds a getTabData reply for `n` trackers, using the real index and summarize.
 * Tracker i has domain t<i>.example, owner "Owner <i % owners>", and count n - i + 1 (so no ties at the top).
 * @param {number} n Number of trackers.
 * @param {{closed?: string[], owners?: number, site?: string, alsoSeen?: object, sound?: boolean}} [opts]
 */
export function makeTabData(n, opts = {}) {
  const owners = Array.from({ length: opts.owners ?? 5 }, (_, i) => ({ name: `Owner ${i} Inc.`, displayName: `Owner ${i}` }));
  const trackers = {};
  for (let i = 0; i < n; i += 1) trackers[`t${i}.example`] = [i % owners.length, CATEGORY_CYCLE[i % 5], 0];
  const index = buildIndex({ version: 1, owners, trackers });
  let tab = emptyTab('www.page.test', opts.site ?? 'page.test');
  for (let i = 0; i < n; i += 1) for (let k = 0; k < n - i + 1; k += 1) tab = recordRequest(tab, `t${i}.example`);
  const summary = summarize(tab, index, opts.closed ?? []);
  return {
    ...summary,
    blocked: [],
    settings: { sound: Boolean(opts.sound) },
    alsoSeen: opts.alsoSeen ?? {}
  };
}
