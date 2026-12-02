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
