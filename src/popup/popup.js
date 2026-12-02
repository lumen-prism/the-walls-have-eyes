// The popup (fallback list on pages where the overlay cannot run) and the settings page.
// One script serves both: popup.html and options.html set `data-page` on <body>.
// Every string from the dataset is inserted with textContent, never as markup.

import { el } from '../content/dom.js';
import { categoryLabel, categoryInfo, formatCounter } from '../core/describe.js';

export const BREAKAGE_NOTE = 'Closing an eye can occasionally break a site. If something stops working, open the eye again here.';
export const CREDIT_LINE = 'Tracker data: DuckDuckGo Tracker Radar blocklist, CC BY-NC-SA 4.0, for non-commercial use. Suffix data: Public Suffix List, MPL-2.0. Both were trimmed and recategorized; see src/data/ATTRIBUTION.md.';
export const FORGET_WARNING = 'This erases the list of sites where each company was seen. It does not change closed eyes or settings.';

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/** The small drawn iris dot: category color and pupil shape. */
function dot(doc, category) {
  const info = categoryInfo(category);
  const node = el(doc, 'span', { class: 'dot', 'aria-hidden': 'true', 'data-category': category, 'data-pupil': info.pupil });
  node.style.setProperty('--iris', info.iris);
  return node;
}

function companyRow(doc, company) {
  const item = el(doc, 'li', { class: 'company' });
  item.append(
    dot(doc, company.category),
    el(doc, 'span', { class: 'name' }, company.displayName),
    el(doc, 'span', { class: 'count' }, plural(company.count, 'request', 'requests'))
  );
  const meta = el(doc, 'span', { class: 'meta' });
  meta.append(el(doc, 'span', { class: 'category' }, categoryLabel(company.category)), ` \u00b7 ${plural(company.domains.length, 'domain', 'domains')}`);
  item.append(meta);
  return item;
}

/** Groups the blocked list by company, keeping the order companies first appear in. */
export function groupBlocked(blocked) {
  const groups = new Map();
  for (const b of blocked) {
    if (!groups.has(b.owner)) groups.set(b.owner, { owner: b.owner, displayName: b.displayName, category: b.category, domains: [] });
    groups.get(b.owner).domains.push(b.domain);
  }
  return [...groups.values()].sort((a, b) => (a.displayName < b.displayName ? -1 : a.displayName > b.displayName ? 1 : 0));
}

function closedSection(doc, data, actions) {
  const section = el(doc, 'section', { class: 'closed' });
  section.append(el(doc, 'h2', {}, 'Closed eyes'));
  const groups = groupBlocked(data.blocked || []);
  if (groups.length === 0) {
    section.append(el(doc, 'p', { class: 'empty' }, 'No eyes are closed.'));
  } else {
    const list = el(doc, 'ul', { class: 'closed-list' });
    for (const g of groups) {
      const item = el(doc, 'li', { class: 'closed-group' });
      item.append(dot(doc, g.category), el(doc, 'span', { class: 'name' }, g.displayName));
      if (g.domains.length > 1) {
        const all = el(doc, 'button', { type: 'button', class: 'open-company' }, 'Open all again');
        all.addEventListener('click', () => actions.open(g.domains, all));
        item.append(all);
      } else {
        item.append(el(doc, 'span'));
      }
      const domains = el(doc, 'ul', { class: 'domains' });
      for (const d of g.domains) {
        const row = el(doc, 'li', { class: 'domain' });
        const again = el(doc, 'button', { type: 'button', class: 'open-again', 'aria-label': `Open again: ${d}` }, 'Open again');
        again.addEventListener('click', () => actions.open([d], again));
        row.append(el(doc, 'span', { class: 'domain-name' }, d), again);
        domains.append(row);
      }
      item.append(domains);
      list.append(item);
    }
    section.append(list);
  }
  section.append(el(doc, 'p', { class: 'note breakage' }, BREAKAGE_NOTE));
  return section;
}

function settingsSection(doc, data, actions) {
  const footer = el(doc, 'footer');
  const row = el(doc, 'div', { class: 'row' });
  const on = Boolean(data.settings && data.settings.sound);
  const sound = el(doc, 'button', { type: 'button', class: 'sound', 'aria-pressed': on ? 'true' : 'false' }, on ? 'Sound: on' : 'Sound: off');
  sound.addEventListener('click', () => actions.setSound(!on));
  row.append(sound, el(doc, 'span', { class: 'status' }, 'A low hum while the eyes are open. Off by default.'));
  footer.append(row);

  const forget = el(doc, 'div', { class: 'forget' });
  const ask = el(doc, 'button', { type: 'button', class: 'forget' }, 'Forget everything we remember');
  const confirm = el(doc, 'div', { class: 'confirm', hidden: true, role: 'group', 'aria-label': 'Confirm forgetting' });
  const yes = el(doc, 'button', { type: 'button', class: 'forget-yes' }, 'Yes, forget');
  const no = el(doc, 'button', { type: 'button', class: 'forget-no' }, 'Cancel');
  confirm.append(el(doc, 'p', { class: 'note' }, FORGET_WARNING), yes, ' ', no);
  const status = el(doc, 'p', { class: 'status', role: 'status' }, '');
  ask.addEventListener('click', () => {
    confirm.hidden = false;
    ask.hidden = true;
    no.focus();
  });
  no.addEventListener('click', () => {
    confirm.hidden = true;
    ask.hidden = false;
    ask.focus();
  });
  yes.addEventListener('click', async () => {
    yes.disabled = true;
    const ok = await actions.forget();
    yes.disabled = false;
    confirm.hidden = true;
    ask.hidden = false;
    status.textContent = ok ? 'Everything we remembered has been forgotten.' : 'Could not forget. Please try again.';
  });
  forget.append(ask, confirm, status);
  footer.append(forget);
  return footer;
}

/**
 * Draws a page.
 * @param {Document} doc
 * @param {'popup'|'options'} page
 * @param {object} data The getTabData reply.
 * @param {{open: Function, setSound: Function, forget: Function, openSettings: Function}} actions
 */
export function render(doc, page, data, actions) {
  const app = doc.getElementById('app');
  app.replaceChildren();
  const head = el(doc, 'header');
  head.append(el(doc, 'h1', {}, page === 'options' ? 'The Walls Have Eyes: settings' : 'The Walls Have Eyes'));
  app.append(head);

  if (page === 'popup') {
    const section = el(doc, 'section', { class: 'watching' });
    if (data.eyeCount > 0) {
      head.append(el(doc, 'p', { class: 'counter', 'aria-live': 'polite' }, formatCounter(data)));
      section.append(el(doc, 'h2', {}, 'Watching this page'));
      const list = el(doc, 'ul', { class: 'companies' });
      for (const c of data.companies) list.append(companyRow(doc, c));
      section.append(list);
    } else {
      section.append(el(doc, 'p', { class: 'empty' }, 'No known trackers contacted this page.'));
    }
    app.append(section);
  }

  app.append(closedSection(doc, data, actions));

  if (page === 'options') {
    app.append(settingsSection(doc, data, actions));
  } else {
    const footer = el(doc, 'footer');
    const settings = el(doc, 'button', { type: 'button', class: 'settings' }, 'Settings');
    settings.addEventListener('click', () => actions.openSettings());
    footer.append(settings);
    app.append(footer);
  }
  app.lastChild.append(el(doc, 'p', { class: 'credit' }, CREDIT_LINE));
}

/**
 * Starts the page: asks the service worker for data, draws it, and wires the controls.
 * @param {{document: Document, chrome: typeof chrome, search?: string}} deps
 * @returns {Promise<void>} Resolves after the first draw.
 */
export async function init({ document: doc, chrome, search = '' }) {
  const page = doc.body.dataset.page === 'options' ? 'options' : 'popup';
  const params = new URLSearchParams(search);
  const tabIdParam = Number(params.get('tabId'));
  const tabId = Number.isInteger(tabIdParam) && params.get('tabId') !== null && params.get('tabId') !== '' ? tabIdParam : undefined;

  const ask = async (message) => {
    try {
      return await chrome.runtime.sendMessage(message);
    } catch {
      return undefined;
    }
  };

  const actions = {
    async open(domains, button) {
      if (button) button.disabled = true;
      await ask({ type: 'unblock', domains });
      await refresh();
    },
    async setSound(value) {
      await ask({ type: 'setSetting', key: 'sound', value });
      await refresh();
    },
    async forget() {
      const reply = await ask({ type: 'forgetHistory' });
      return Boolean(reply && reply.ok);
    },
    openSettings() {
      chrome.runtime.openOptionsPage();
    }
  };

  async function refresh() {
    const message = page === 'popup' && tabId !== undefined ? { type: 'getTabData', tabId } : { type: 'getTabData' };
    const data = await ask(message);
    const safe = data && typeof data === 'object' ? data : { eyeCount: 0, companies: [], blocked: [], settings: { sound: false } };
    render(doc, page, safe, actions);
  }

  await refresh();
}

if (typeof document !== 'undefined' && typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.id) {
  init({ document, chrome, search: typeof location !== 'undefined' ? location.search : '' });
}
