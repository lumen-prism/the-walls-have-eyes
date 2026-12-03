# Design: The Walls Have Eyes

Implements `requirements.md`. Visual rules live in `.kiro/steering/design.md`, stack rules in `.kiro/steering/tech.md`. This document decides architecture, data and algorithms.

## 1. Architecture

```
 page request ──► chrome.webRequest.onBeforeRequest (observe only)
                         │
                  service-worker.js ── core/domain + core/match ──► tab-store (storage.session)
                         │                                              │
 toolbar click           │                                              │ debounced flush (250 ms)
   action.onClicked ─────┤                                              ▼
                         │                                       history.js (storage.local)
        tabs.sendMessage({type:'toggle'})
          │ no receiver?  executeScript(overlay.js), send again
          │ injection fails? action.setPopup(tab) + action.openPopup()
          ▼
 content/overlay.js (isolated world, closed Shadow DOM)
   runtime.sendMessage('getTabData') ◄── service worker answers from tab-store + blocked + settings + history
   the reply is already the core/aggregate.summarize result → core/scene.buildScene → core/layout.layoutEyes
   eyes.js (SVG + one rAF loop) · label.js · bar.js · audio.js
          │ 'block' / 'unblock' / 'setSetting' / 'openOptions' messages
          ▼
 background/blocking.js ── declarativeNetRequest.updateDynamicRules; blocked map in storage.local

 popup.html / options.html ◄── same messages, same core code, no overlay
```

The service worker owns every `chrome.*` privilege and all persistent state. The overlay is a view: it asks for data, draws it, and sends user intents back.

## 2. Components

### 2.1 `src/core` (pure; unit + property tested)

| Module | Exports | Notes |
|---|---|---|
| `prng.js` | `mulberry32(seed) -> () => [0,1)`, `hashString(s) -> uint32` | FNV-1a for the hash. Used for layout and for randomized motion timing. |
| `domain.js` | `normalizeHost(s)`, `buildPsl(snapshot)`, `etld1(host, psl)`, `isThirdParty(reqHost, topHost, psl)` | Lowercase, strip trailing dot. IP literals and single-label hosts (`localhost`) are their own site. Follows PSL algorithm: longest matching rule, `*.` wildcards, `!` exceptions, default rule `*`. |
| `match.js` | `buildIndex(snapshot)`, `lookup(host, index)` | Walk labels from most to least specific, return the first (so longest) listed domain. Returns `{ domain, owner, category, fingerprinting }` or `null`. |
| `aggregate.js` | `emptyTab(top)`, `recordRequest(tab, domain)`, `summarize(tab, index, closedSet)`, `recordVisit(history, owners, site, caps)`, `alsoSeenAt(history, owner, currentSite, limit)` | Immutable updates. `summarize` returns trackers sorted by count desc then domain asc, companies, and the counter numbers. |
| `describe.js` | `CATEGORIES`, `plainWords(category)`, `categoryLabel(category)`, `formatCounter(summary)` | Texts from `requirements.md` R2.5 and `.kiro/steering/design.md`. |
| `scene.js` | `buildScene(summary, maxEyes = 60)` | Picks the top 60 trackers and builds one "others" eye from the rest, with the member list and summed count. |
| `layout.js` | `radiusFor(count)`, `layoutEyes(items, viewport, reserved, seed)` | See 3.2. |
| `eye-math.js` | `pupilOffset(target, center, r)`, `nextBlinkDelay(rand)`, `easeOutCubic(t)`, `lerp(a, b, t)` | `pupilOffset` clamps to the ellipse `(x/0.32r)^2 + (y/0.18r)^2 <= 1` along the eye's own tilted axes. `traits.js` (`eyeTraits`) derives tilt, almond shape, follow speed and vein/fibre/lash paths from the tracker id; `eye-math.js` also has `waveDelays` for the close-all wave. `nextBlinkDelay` returns 3000 to 9000 ms. |
| `blocking-rules.js` | `allocateRuleIds(blockedMap, nextId, domains)`, `buildRule(domain, id)` | See 3.3. |

### 2.2 `src/background`

- `service-worker.js`: top-level synchronous listener registration for `webRequest.onBeforeRequest`, `tabs.onRemoved`, `action.onClicked`, `runtime.onMessage`, `runtime.onInstalled`, `runtime.onStartup`. Events for one tab are processed through a per-tab promise chain, so a cold-started worker cannot reorder a main-frame reset and the requests after it.
- `tab-store.js`: reads and writes `tab:<tabId>` in `chrome.storage.session`, keeps a small write-behind cache flushed after 250 ms of quiet (and on `getTabData`). The cache holds nothing that is not also in storage within 250 ms, so a suspension loses at most that window.
- `blocking.js`: `block(domains)`, `unblock(domains)`, `listBlocked()`, `reconcile()`. Reconcile on install and startup makes dynamic rules match the blocked map (adds missing, removes orphans).
- `history.js`: calls `recordVisit` on flush and persists to `chrome.storage.local`; `forget()`; `alsoSeenFor(owners, site)`.

### 2.3 `src/content`

- `overlay.js`: guard so it initializes once per document (flag in the isolated world), then `onMessage('toggle')` opens or closes. Creates the host `<div>` (a single element appended to `document.documentElement`, `all: initial`, fixed, max z-index), attaches the closed shadow root, injects CSS from `overlay.css.js`, and builds the layers: dim layer (backdrop-filter, vignette, grain), eye layer (one `<svg>`), label layer, bar.
- `eyes.js`: builds one `<g>` per eye from the anatomy in the visual steering (including the sleeping lash line and the bloodshot layer), and updates only attributes of eyes whose state changed. `motion.js` owns the single rAF loop and the per-eye state machine (see 3.5).
- `label.js`: builds the specimen label with `textContent` only and positions it inside the viewport.
- `bar.js`: counter (aria-live), "Close them all", sound toggle, "Manage", "Done".
- `audio.js`: `createAmbience()` returns `{ start, breath(pan), fadeOut, dispose }`. Built from an oscillator pair, a gain LFO, a low-pass filter and a noise `AudioBuffer` created at runtime.

### 2.4 `src/popup`

`popup.html` and `options.html` load one `popup.js`. Popup mode (`?mode=popup` from `popup.html`) lists the active tab's companies and closed trackers. Options mode adds the sound toggle, "Forget everything we remember", the privacy and breakage notes, and the dataset credit.

### 2.5 Data loading and bundle budget

The service worker imports both snapshots as JSON modules and esbuild inlines them into `background/service-worker.js`. The extension cannot read its own files without `fetch(`, which the privacy guard forbids, so inlining is the only way to load them. The budget check (task 26.2) therefore measures bundled code as the total size of `dist/**/*.js` minus the bytes esbuild reports for `src/data/*.json`, and checks each snapshot against its own 100 KB limit.

## 3. Key algorithms

### 3.1 Classifying a request (service worker)

1. Ignore `tabId < 0` and non-`http(s)` URLs.
2. `main_frame` request: reset `tab:<id>` to `emptyTab(topHost)` and store `incognito` (from `tabs.get`, which exposes this flag without the `tabs` permission).
3. Other request: if no state exists (extension installed after the tab loaded, or the session cleared), derive `topHost` from `tabs.get(tabId).url` (readable through the host permission).
4. If `isThirdParty(reqHost, topHost)`, then `lookup(reqHost)`. On a hit, `recordRequest(tab, hit.domain)`.

### 3.2 Layout

`radiusFor(n) = RMIN + (RMAX - RMIN) * ln(1 + min(n, NCAP)) / ln(1 + NCAP)` with `RMIN = 18`, `RMAX = 90`, `NCAP = 300`. Strictly increasing up to `NCAP`, constant above.

`layoutEyes(items, viewport, reserved, seed)`:

1. Base radius of each item is `radiusFor(count)`. All radii are multiplied by one global `scale <= 1`, so order is preserved.
2. Footprint radius `e = 1.12 * r + 6`. This includes the hover widening and a gap, so two eyes never touch even when one widens.
3. Free area is the viewport inset by 8 px minus the `reserved` rectangle (the bar). Each footprint circle must lie fully inside the free area.
4. Place items largest first. For each item, sample candidate centers with a seeded PRNG, biased toward the edges and gaps (candidates are scored by distance to the nearest edge and by clearance, and the best valid one wins). If sampling finds none, scan a coarse grid. Valid means: inside the free area and at distance at least `e_i + e_j` from every placed eye.
5. If any item cannot be placed, multiply `scale` by 0.9 and start over. The loop ends because at a small enough scale the grid scan always succeeds for the supported minimum viewport (320 x 240) and at most 61 eyes. A unit test pins that claim.
6. Returns `{ eyes: [{ id, cx, cy, r }], scale }`. Same inputs and seed give identical output. The overlay seeds with `hashString(topSite)` so the same site looks the same every time.

### 3.3 Blocking rules

State in `chrome.storage.local`: `blocked: { [domain]: ruleId }` and `nextRuleId` (starts at 1, only increases).

`allocateRuleIds(blocked, nextId, domains)` returns a new map and `nextId`. Domains already in the map keep their id. New domains get consecutive ids from `nextId`. This replaces hashing, so collisions cannot occur and ids stay stable across restarts.

```js
buildRule(domain, id) => ({
  id, priority: 1,
  action: { type: 'block' },
  condition: {
    requestDomains: [domain],            // matches the domain and its subdomains
    domainType: 'thirdParty',            // first-party use of the site keeps working
    resourceTypes: ['sub_frame','stylesheet','script','image','font','object',
                    'xmlhttprequest','ping','csp_report','media','websocket','other']
  }                                      // main_frame is excluded on purpose
})
```

`block(domains)`: allocate ids, call `updateDynamicRules({ addRules })`, and only after it resolves write the new map to storage. If it rejects, nothing is written and the caller gets `ok: false` per domain. `unblock` mirrors this with `removeRuleIds`. Dynamic rules are limited to 30,000, far above what a user will block. Writing the map after the rules and reconciling on startup keeps the two consistent after a crash between the two steps.

### 3.4 Scene

`buildScene(summary, 60)`:

- If there are 60 trackers or fewer, one eye per tracker.
- Otherwise the 60 highest are kept and the rest become one `others` eye: `count` is the sum, `members` the domains, `category` `other`. Its `closed` state is true only if all members are closed.
- Eyes carry `id` (domain or `"others"`), `owner`, `category`, `count`, `closed`, `siblings` (other domains of the same company on this page).

### 3.5 Gaze policy (the room sleeps)

`src/core/gaze.js` holds the numbers and the pure decisions; `src/content/motion.js` applies them inside the one loop.

- Per eye (live, not blocked): `w` is lid progress in [0, 1] and openness is `easeOutCubic(w)`, so one number serves every direction and a change of direction never jumps. `want` is the target openness (0 asleep, 1 awake, or a partial value for focus, a held label and reduced motion), `wakeAt` and `sleepAt` and `restUntil` are loop-clock timestamps. There are no timers.
- `gazeZone(edgeDistance, previous)` returns `near` (below 220 px) or `far` (above 260 px), and between the two it returns `previous`, so the edge does not flicker. The edge distance is the distance from the cursor to the eye center minus its radius, and infinite while the cursor is unknown.
- `awakeCap(n)` is `max(1, floor(0.28 n))`. Each frame the loop counts eyes that want to be awake or have a wake scheduled. A far, rested, asleep eye may schedule a wake only while the count is below the cap. The scan starts at a rotating offset so low indices do not always win a slot.
- A wake is `wakeAt = now + delay`, with the delay from `openingTiming(sizeRank, rand, rand)` (up to 2.5 s, larger eyes later) and the lid duration fixed per eye (1.2 to 2.4 s). Attention span (6 to 14 s) and rest (4 to 10 s) come from the seeded generator when the eye wakes.
- Snapping shut: `want = 0` with a fall time of 140 ms (`w` decreases at 1/140 per ms). Drowsing: the same with 0.7 to 1.2 s, per eye.
- Stillness: when `now - pointerAt >= 2000`, once, every eye that is not blocked gets `want = 1`, `wakeAt = now + jitter (0 to 300 ms)` and a lid time of 0.5 to 0.8 s, and `sleepAt = Infinity`, and `onStillness` is called (the creak). A pointer move with new coordinates ends it: `keepers(distances, cap)` picks the `cap` farthest awake eyes; the others get a staggered `sleepAt` within 2.5 s. Eyes within the near zone snap shut at once. Pointer events with unchanged coordinates (the browser sends these after layout) are ignored, so they do not end stillness.
- While an eye is held (its label is open) stillness does not start, and `release` restarts the 2 s. A poke during stillness leaves stillness like a cursor move does.
- Look: pupils aim at the cursor even while asleep, so an eye opens already staring. Idle drift is used only while the cursor position is unknown.
- Blinks: only an awake eye (`w` above 0.95) blinks, openness is `base * blinkOpenness`. The blink log records blinks that happened.
- Prying: `poke` on an eye whose `w` is below 0.95 starts a prying of 700 ms: openness follows `pryOpenness(p)` (three tugs that slip back, never above 0.85, ends at 0.85), a shudder is added, and `blood` rises. The eye is then held (`want` 0.85, `blood` 1) until `release()`. `poke` on an awake eye keeps the 250 ms flinch. A blocked eye calls back at once. Reduced motion calls back at once.
- Reduced motion: no gaze policy. Every live eye is at openness 0.5.
- Rendering: a sleeping eye (`openness` 0 and not blocked) shows the seam and a static lash path. `inside`, the halo and the lids get `display="none"` while openness is 0, so a sleeping eye costs almost nothing to paint. The lash path fades out as openness passes 0.25 and with the blocked fade. `blood` changes the opacity of a red corner gradient and of the veins.

## 4. Data model

```ts
type Category = 'advertising' | 'analytics' | 'replay' | 'social' | 'other';

// src/data/trackers.snapshot.json  (generated, sorted keys, no timestamps)
type TrackerSnapshot = {
  version: 1;
  source: { name: 'DuckDuckGo Tracker Blocklist'; url: string; build: string; license: 'CC BY-NC-SA 4.0' };
  owners: { name: string; displayName: string }[];                 // index = owner id
  trackers: { [domain: string]: [ownerId: number, category: Category, fingerprinting: 0|1|2|3] };
};

// src/data/psl.snapshot.json  (generated)
type PslSnapshot = {
  version: 1;
  source: { name: 'Public Suffix List'; url: string; build: string; license: 'MPL-2.0' };
  // ICANN section, punycode, grouped by last label. Each entry is the rule without that label:
  // "co" under "uk" is co.uk, "*" under "ck" is *.ck, "!www" under "ck" is !www.ck.
  // A bare TLD rule is omitted: it equals the default rule "*", so nothing is lost.
  rules: { [tld: string]: string[] };
};

// chrome.storage.session
'tab:<id>': { top: string; site: string; incognito: boolean; counts: { [trackerDomain: string]: number } }

// chrome.storage.local
settings:   { sound: boolean }
blocked:    { [trackerDomain: string]: number }                    // value = DNR rule id
nextRuleId: number
history:    { [ownerName: string]: string[] }                      // site eTLD+1 values, newest first, max 20 per owner, max 500 owners
schema:     1
```

### Category mapping (build script)

Precedence: replay, social, analytics, advertising, other. Measured on the v6 extension TDS (1001 tracker entries, 761 owners): 175 replay or fingerprinting, 16 social, 166 analytics, 77 advertising, 567 other. 655 entries have no upstream category at all, which is why "other" is large and why its sentence is honest ("its purpose is not listed"). Known big names land where a person expects: `google-analytics.com` analytics, `doubleclick.net` advertising, and `facebook.com` social.

Replay means upstream "Session Replay", or fingerprinting score 3 with no advertising, analytics or "Ad ..." category. This is stricter than "score 2 or higher" because 532 of 1001 entries score 2 or 3, which would turn half the room violet.

Snapshot size: about 85 KB for trackers (one tracker per line) and about 65 KB for the suffix rules. A flat list of suffix rules measured 126 KB, so the rules are grouped by last label and bare TLD rules are dropped (they equal the default rule). Both fit the 100 KB budget.

## 5. Message protocol

All messages are validated by shape in the receiver. A message from another sender (`sender.id !== chrome.runtime.id`) gets no reply and no effect. A malformed message from the extension gets `{ ok: false, error: 'invalid-message' }`. `block` only accepts domains that are in the dataset.

| Message | From | Reply |
|---|---|---|
| `{ type: 'toggle' }` | service worker to overlay | none |
| `{ type: 'getTabData', tabId? }` | overlay or popup | The `summarize` result for the tab (`site`, `trackers`, `companies`, `eyeCount`, `openCount`, `companyCount`, `requestCount`; each tracker has `domain`, `owner`, `displayName`, `category`, `fingerprinting`, `count`, `closed`) plus `blocked: [{domain, owner, displayName, category}]` (every closed tracker, on this page or not), `settings: { sound }` and `alsoSeen: {[owner]: string[]}` (other sites, newest first, at most 20). A content script always gets its own tab (`sender.tab.id`); an extension page passes `tabId`, or none to get only `blocked` and `settings` (the settings page). |
| `{ type: 'block', domains: string[] }` | overlay or popup | `{ results: { [domain]: boolean } }` |
| `{ type: 'unblock', domains: string[] }` | popup or options | `{ results: { [domain]: boolean } }` |
| `{ type: 'setSetting', key: 'sound', value: boolean }` | overlay or options | `{ ok }` |
| `{ type: 'forgetHistory' }` | options | `{ ok }` |
| `{ type: 'openOptions' }` | overlay | `{ ok }` (content scripts cannot call `openOptionsPage`) |

## 6. Data flow: opening the overlay

1. Click on the icon. `action.onClicked` fires (no `default_popup` is set).
2. Service worker sends `toggle`. If there is no receiver, it runs `executeScript({ files: ['content/overlay.js'] })` and sends `toggle` again. If injection throws (chrome:// pages, Web Store, PDF viewer), it calls `action.setPopup({ tabId, popup: 'popup/popup.html?mode=popup&tabId=<id>' })` (the popup cannot tell which tab opened it, so the id is in the URL) then `action.openPopup()`. Chrome clears tab-scoped action state on navigation, so no cleanup code is needed (verified in task 17).
3. Overlay opens, shows the dim layer immediately, sends `getTabData`.
4. Service worker flushes the tab's cache, returns the data.
5. Overlay runs `buildScene` and `layoutEyes` on the reply (the service worker already ran `summarize`), builds SVG, starts the rAF loop. Every eye starts asleep and the gaze policy (3.5) wakes them.
6. Clicking "Close this eye" sends `block`. On success the eye animates shut and the counter updates. On failure the eye stays open and the bar shows an error line.

## 7. Dataset choice and license

**Chosen:** DuckDuckGo Tracker Blocklist (`web/v6/extension-tds.json`, derived from Tracker Radar).

Why:
- It maps domain to owning entity with a display name, which is exactly the "eye to company" step.
- It carries categories and a fingerprinting score, which drive iris color and pupil shape.
- It is maintained and public, with a stable URL (`https://staticcdn.duckduckgo.com/trackerblocking/v6/current/extension-tds.json`), and it is small enough to trim to under 100 KB.

Alternatives considered:
- Raw Tracker Radar domain files: richer but thousands of files and megabytes, too large to bundle.
- Disconnect's services list: coarser categories, no fingerprinting score, and its own license terms, which would need checking before use.

**License:** Creative Commons Attribution-NonCommercial-ShareAlike 4.0 (copyright DuckDuckGo, Inc.). Consequences, applied in this repository:
- Attribution: `src/data/ATTRIBUTION.md`, the README, and the settings page name DuckDuckGo, link the license, and state the changes made (trimmed, recategorized, owners indexed).
- NonCommercial: the extension is free, has no ads, and is not monetized. This is also stated in the README. Anyone wanting commercial use must license the data themselves.
- ShareAlike: the snapshot is adapted material and stays under CC BY-NC-SA 4.0. The code is MIT and does not embed the data in source files, so the two licenses stay separate.
- DuckDuckGo's logos and marks are not used.

**Suffix data:** Public Suffix List, MPL-2.0, ICANN section only, stored with its source link in `psl.snapshot.json` and credited in `ATTRIBUTION.md`.

This is a good-faith reading, not legal advice.

**Build script** (`scripts/build-trackers.mjs`): `node scripts/build-trackers.mjs [--tds file] [--psl file]`. Without flags it downloads both sources (this is the only network use in the repository and it never runs in the extension or in tests). It keeps only `domain`, `owner.name`, `owner.displayName`, `categories`, `fingerprinting`, maps categories, indexes owners, sorts everything, writes with two-space indent and a trailing newline, and records `_builtWith["tracker-radar"]` as `source.build`. Export `transform(tds)` so tests can run it on a fixture.

## 8. Testing strategy

Unit tests (examples, edge cases) and property tests (fast-check, at least 200 runs each) for every `src/core` module. Chrome APIs are replaced by in-memory fakes in `test/fixtures/`. DOM tests use jsdom.

| Id | Property | Module |
|---|---|---|
| P1 | `etld1(etld1(h)) === etld1(h)` | domain |
| P2 | `h === etld1(h)` or `h` ends with `"." + etld1(h)` | domain |
| P3 | `isThirdParty(a, b) === isThirdParty(b, a)`; any host and any subdomain of it are never third-party to each other, provided neither is a public suffix (a wildcard rule such as `*.kobe.jp` makes `a.kobe.jp` a public suffix, so it is a different site from `kobe.jp`) | domain |
| P4 | For every listed domain `d` and any extra leading labels `p`, `lookup(p + "." + d)` has the same owner as `lookup(d)`, unless a more specific listed domain exists | match |
| P5 | `lookup` returns the longest listed suffix of the host | match |
| P6 | `lookup` of a host that has no listed suffix is `null` | match |
| P7 | Aggregating the same multiset of requests in any order gives the same tab state | aggregate |
| P8 | Sum of counts equals number of recorded requests; `summarize` is sorted by count desc, domain asc; `openCount <= eyeCount` and companies <= eyes | aggregate |
| P9 | History keeps at most 20 sites per owner and 500 owners, no duplicates, newest first | aggregate |
| P10 | Layout: no two footprint circles overlap | layout |
| P11 | Layout: every footprint circle lies inside the viewport and outside the reserved rectangle | layout |
| P12 | Layout: counts `a <= b` imply `r(a) <= r(b)`; equal counts give equal radii | layout |
| P13 | Layout: same inputs and seed give identical output | layout |
| P14 | Scene: at most 61 eyes, the sum of eye counts equals the sum of tracker counts, the 60 shown are the 60 largest | scene |
| P15 | `pupilOffset` always lies inside the ellipse, for any target | eye-math |
| P16 | `nextBlinkDelay(rand)` is in `[3000, 9000]` for any `rand` in `[0, 1)` | eye-math |
| P17 | Rule allocation: ids are unique across any set of domains, existing domains keep their id, repeating a call changes nothing | blocking-rules |
| P18 | `formatCounter` always includes the true eye number, and the company number except in the all-closed text (which has none, per the design steering), and uses singular forms for 1 | describe |
| P19 | `gazeZone` is `near` below 220, `far` above 260 and keeps the previous zone in between, for any distance | gaze |
| P20 | `awakeCap(n)` is between 1 and n, never above 28% of n for n >= 4, and non-decreasing in n | gaze |
| P21 | `pryOpenness(p)` stays in [0, 0.85], starts at 0 and ends at 0.85, and has at least two backward slips | gaze |
| P22 | `keepers(distances, cap)` returns exactly `min(cap, n)` distinct indices and every kept eye is at least as far as every dropped one | gaze |

Other automated tests: build-script `transform` on a fixture (category precedence, sorting, determinism, no timestamps); service worker classification with fake `chrome`; blocking with a fake DNR API (including rejection); `privacy.test.js` source scan; manifest lint; jsdom tests that hostile strings (`<img onerror=...>`) become text in the label and popup, and that the shadow root is closed (`host.shadowRoot === null`).

Manual (`docs/QA.md`): real-browser checks for visuals, motion, sound, popup fallback on `chrome://extensions`, blocking on a real site, 60+ trackers, resize, reduced motion, and the 150 ms open budget.

## 9. Risks and open questions

- **webRequest and DNR-blocked requests.** If Chrome does not fire `onBeforeRequest` for requests that a DNR rule blocks, closed eyes would vanish on reload. Fallback: remember closed trackers seen on this site in the history record and show them as closed. Task 14.2 checks real behavior.
- **`action.openPopup()`** may refuse without a user gesture in some Chrome versions. Fallback: the tab-scoped popup is already set, so a second click opens it, and a badge text `!` tells the user.
- **Closed Shadow DOM and `backdrop-filter`** support is good, but a page that sets `transform` on `html` can break `position: fixed`. The host is appended to `documentElement` to reduce this. Documented as a known limit.
- **Blocking can break sites** (a closed CDN or login domain). Mitigated by `domainType: thirdParty`, no main-frame blocking, a plain warning, and the "Open again" control.
- **Layout feasibility with 61 eyes at 320 x 240** is checked by a unit test; if it fails, lower the footprint gap or `RMIN` rather than allow overlap.
- **Service worker suspension** can drop up to 250 ms of unflushed counts. Accepted, documented.
- **Dataset license** is non-commercial. A future commercial release would need a different dataset or a license from DuckDuckGo.
