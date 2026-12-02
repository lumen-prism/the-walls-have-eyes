import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { init, groupBlocked, BREAKAGE_NOTE, CREDIT_LINE } from '../../src/popup/popup.js';
import { makeTabData, tick } from '../fixtures/dom.js';
import { CATEGORIES } from '../../src/core/describe.js';

const html = (name) => readFileSync(new URL(`../../src/popup/${name}.html`, import.meta.url), 'utf8');
const hostile = '<img src=x onerror=alert(1)><script>alert(2)</script>';

let dom;
let doc;
let sent;
let replies;
let chrome;

function setup(page, data, { search = '' } = {}) {
  dom = new JSDOM(html(page), { url: `https://example.invalid/${page}.html${search}` });
  doc = dom.window.document;
  sent = [];
  replies = { getTabData: () => data, unblock: () => ({ results: {} }), setSetting: () => ({ ok: true }), forgetHistory: () => ({ ok: true }) };
  let optionsOpened = 0;
  chrome = {
    runtime: {
      id: 'x',
      async sendMessage(m) {
        sent.push(m);
        const r = replies[m.type];
        return typeof r === 'function' ? r(m) : r;
      },
      openOptionsPage: () => { optionsOpened += 1; },
      get optionsOpened() { return optionsOpened; }
    }
  };
  return init({ document: doc, chrome, search });
}
const q = (sel) => doc.querySelector(sel);
const qa = (sel) => [...doc.querySelectorAll(sel)];
const reply = (over = {}) => ({ ...makeTabData(0), blocked: [], settings: { sound: false }, ...over });

const blockedList = [
  { domain: 'ads.example', owner: 'Adco Inc.', displayName: 'Adco', category: 'advertising' },
  { domain: 'cdn.adco.example', owner: 'Adco Inc.', displayName: 'Adco', category: 'advertising' },
  { domain: 'stats.example', owner: 'Statly', displayName: 'Statly', category: 'analytics' }
];

describe('the popup page', () => {
  it('lists companies in the order given (requests, highest first) with a dot, a name and category in words', async () => {
    await setup('popup', makeTabData(12));
    const rows = qa('.company');
    expect(rows).toHaveLength(5);
    expect(rows.map((r) => r.querySelector('.name').textContent)).toEqual(['Owner 0', 'Owner 1', 'Owner 2', 'Owner 3', 'Owner 4']);
    const first = rows[0];
    expect(first.querySelector('.category').textContent).toBe('advertising');
    expect(first.querySelector('.meta').textContent).toBe('advertising \u00b7 3 domains');
    expect(first.querySelector('.count').textContent).toMatch(/^\d+ requests$/);
    const dot = first.querySelector('.dot');
    expect(dot.getAttribute('data-category')).toBe('advertising');
    expect(dot.style.getPropertyValue('--iris')).toBe(CATEGORIES.advertising.iris);
    expect(dot.getAttribute('aria-hidden')).toBe('true');
  });

  it('shows the counter text and the count of companies', async () => {
    await setup('popup', makeTabData(12));
    expect(q('.counter').textContent).toBe('12 eyes on this page \u00b7 5 companies');
    expect(q('.counter').getAttribute('aria-live')).toBe('polite');
  });

  it('uses singular forms', async () => {
    await setup('popup', makeTabData(1, { owners: 1 }));
    expect(q('.meta').textContent).toBe('advertising \u00b7 1 domain');
    expect(q('.counter').textContent).toBe('1 eye on this page \u00b7 1 company');
    expect(q('.count').textContent).toBe('2 requests');
  });

  it('says so when no known tracker contacted the page', async () => {
    await setup('popup', reply());
    expect(q('.empty').textContent).toBe('No known trackers contacted this page.');
    expect(q('.counter')).toBeNull();
    expect(qa('.company')).toHaveLength(0);
  });

  it('shows an empty state when the service worker does not answer', async () => {
    await setup('popup', undefined);
    expect(q('.empty').textContent).toBe('No known trackers contacted this page.');
  });

  it('asks for the tab named in the URL, or for no tab', async () => {
    await setup('popup', reply(), { search: '?mode=popup&tabId=42' });
    expect(sent[0]).toEqual({ type: 'getTabData', tabId: 42 });
    await setup('popup', reply(), { search: '?mode=popup' });
    expect(sent[0]).toEqual({ type: 'getTabData' });
    await setup('popup', reply(), { search: '?tabId=abc' });
    expect(sent[0]).toEqual({ type: 'getTabData' });
  });

  it('opens the settings page', async () => {
    await setup('popup', reply());
    q('.settings').click();
    expect(chrome.runtime.optionsOpened).toBe(1);
  });

  it('follows the visual language: dark page, serif type, no web fonts, no emoji', () => {
    const css = readFileSync(new URL('../../src/popup/popup.css', import.meta.url), 'utf8');
    expect(css).toContain('#0e0c14');
    expect(css).toContain('#d9d2c3');
    expect(css).toContain('Iowan Old Style');
    expect(css).toContain('ui-monospace');
    expect(css).not.toMatch(/@font-face|@import|url\(/);
    expect(html('popup') + css).not.toMatch(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u);
    expect(html('popup')).not.toMatch(/\son[a-z]+=|<script>[^<]/i);
  });
});

describe('hostile strings', () => {
  it('stay text in the company list and the closed list', async () => {
    const data = makeTabData(3);
    data.companies[0].displayName = hostile;
    data.blocked = [{ domain: hostile, owner: hostile, displayName: hostile, category: 'other' }];
    await setup('popup', data);
    expect(q('.company .name').textContent).toBe(hostile);
    expect(q('.closed-group .name').textContent).toBe(hostile);
    expect(q('.domain-name').textContent).toBe(hostile);
    expect(qa('img, script:not([src])')).toHaveLength(0);
    expect(doc.body.innerHTML).not.toContain('<img');
  });
});

describe('closed trackers', () => {
  it('are grouped by company with an "Open again" control for each tracker', async () => {
    await setup('popup', reply({ blocked: blockedList }));
    const groups = qa('.closed-group');
    expect(groups.map((g) => g.querySelector('.name').textContent)).toEqual(['Adco', 'Statly']);
    expect(groups[0].querySelectorAll('.domain')).toHaveLength(2);
    expect(groups[0].querySelectorAll('.open-again')).toHaveLength(2);
    expect(qa('.open-again').every((b) => b.textContent === 'Open again')).toBe(true);
    expect(groups[0].querySelector('.open-company').textContent).toBe('Open all again');
    expect(groups[1].querySelector('.open-company')).toBeNull();
  });

  it('shows an empty line when nothing is closed, and the breakage note', async () => {
    await setup('popup', reply());
    expect(q('.closed .empty').textContent).toBe('No eyes are closed.');
    expect(q('.breakage').textContent).toBe(BREAKAGE_NOTE);
  });

  it('sends the right unblock message for one tracker, then draws again', async () => {
    await setup('popup', reply({ blocked: blockedList }));
    replies.getTabData = () => reply({ blocked: blockedList.slice(1) });
    qa('.open-again')[0].click();
    await tick();
    expect(sent.filter((m) => m.type === 'unblock')).toEqual([{ type: 'unblock', domains: ['ads.example'] }]);
    expect(sent.filter((m) => m.type === 'getTabData')).toHaveLength(2);
    expect(qa('.domain-name').map((n) => n.textContent)).toEqual(['cdn.adco.example', 'stats.example']);
  });

  it('opens every tracker of a company with one control', async () => {
    await setup('popup', reply({ blocked: blockedList }));
    q('.open-company').click();
    await tick();
    expect(sent.find((m) => m.type === 'unblock')).toEqual({ type: 'unblock', domains: ['ads.example', 'cdn.adco.example'] });
  });

  it('groups by company, sorted by display name', () => {
    const g = groupBlocked([...blockedList].reverse());
    expect(g.map((x) => [x.displayName, x.domains.length])).toEqual([['Adco', 2], ['Statly', 1]]);
  });
});

describe('the settings page', () => {
  it('has no company list, but the closed trackers and the breakage note', async () => {
    await setup('options', reply({ blocked: blockedList }));
    expect(q('h1').textContent).toBe('The Walls Have Eyes: settings');
    expect(qa('.company')).toHaveLength(0);
    expect(qa('.closed-group')).toHaveLength(2);
    expect(q('.breakage').textContent).toBe(BREAKAGE_NOTE);
    expect(sent[0]).toEqual({ type: 'getTabData' });
  });

  it('says that closing a tracker can occasionally break a site, and that it can be opened again', () => {
    expect(BREAKAGE_NOTE).toMatch(/break a site/);
    expect(BREAKAGE_NOTE).toMatch(/open the eye again/);
  });

  it('shows the dataset credit line with both licenses', async () => {
    await setup('options', reply());
    const credit = q('.credit').textContent;
    expect(credit).toBe(CREDIT_LINE);
    for (const word of ['DuckDuckGo', 'CC BY-NC-SA 4.0', 'non-commercial', 'Public Suffix List', 'MPL-2.0']) expect(credit).toContain(word);
  });

  it('opens Open again from the settings page too', async () => {
    await setup('options', reply({ blocked: blockedList }));
    qa('.open-again')[2].click();
    await tick();
    expect(sent.find((m) => m.type === 'unblock')).toEqual({ type: 'unblock', domains: ['stats.example'] });
  });
});

describe('the sound toggle', () => {
  it('shows "Sound: off" by default and sends the opposite value when pressed', async () => {
    await setup('options', reply());
    expect(q('.sound').textContent).toBe('Sound: off');
    expect(q('.sound').getAttribute('aria-pressed')).toBe('false');
    replies.getTabData = () => reply({ settings: { sound: true } });
    q('.sound').click();
    await tick();
    expect(sent.find((m) => m.type === 'setSetting')).toEqual({ type: 'setSetting', key: 'sound', value: true });
    expect(q('.sound').textContent).toBe('Sound: on');
    expect(q('.sound').getAttribute('aria-pressed')).toBe('true');
  });

  it('turns sound off again from "on"', async () => {
    await setup('options', reply({ settings: { sound: true } }));
    expect(q('.sound').textContent).toBe('Sound: on');
    q('.sound').click();
    await tick();
    expect(sent.find((m) => m.type === 'setSetting')).toEqual({ type: 'setSetting', key: 'sound', value: false });
  });
});

describe('forgetting', () => {
  it('asks for confirmation first and sends nothing until it is given', async () => {
    await setup('options', reply());
    expect(q('.confirm').hidden).toBe(true);
    q('button.forget').click();
    expect(q('.confirm').hidden).toBe(false);
    expect(q('.confirm .note').textContent).toMatch(/does not change closed eyes or settings/);
    await tick();
    expect(sent.some((m) => m.type === 'forgetHistory')).toBe(false);
  });

  it('can be cancelled', async () => {
    await setup('options', reply());
    q('button.forget').click();
    q('.forget-no').click();
    expect(q('.confirm').hidden).toBe(true);
    expect(q('button.forget').hidden).toBe(false);
    expect(sent.some((m) => m.type === 'forgetHistory')).toBe(false);
  });

  it('forgets history only, then says so', async () => {
    await setup('options', reply());
    q('button.forget').click();
    q('.forget-yes').click();
    await tick();
    expect(sent.filter((m) => m.type === 'forgetHistory')).toEqual([{ type: 'forgetHistory' }]);
    expect(sent.some((m) => m.type === 'unblock' || m.type === 'setSetting')).toBe(false);
    expect(q('.forget .status').textContent).toBe('Everything we remembered has been forgotten.');
    expect(q('.confirm').hidden).toBe(true);
  });

  it('says so when forgetting failed', async () => {
    await setup('options', reply());
    replies.forgetHistory = () => ({ ok: false });
    q('button.forget').click();
    q('.forget-yes').click();
    await tick();
    expect(q('.forget .status').textContent).toBe('Could not forget. Please try again.');
  });

  it('survives a failing message channel', async () => {
    await setup('options', reply());
    chrome.runtime.sendMessage = async () => { throw new Error('gone'); };
    q('button.forget').click();
    q('.forget-yes').click();
    await tick();
    expect(q('.forget .status').textContent).toBe('Could not forget. Please try again.');
  });

  it('is a button with a plain name, with focus moving to Cancel for safety', async () => {
    await setup('options', reply());
    q('button.forget').click();
    expect(doc.activeElement).toBe(q('.forget-no'));
  });
});
