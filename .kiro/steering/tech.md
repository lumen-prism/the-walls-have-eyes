---
inclusion: always
---

# Tech

## Stack

- Chrome extension, Manifest V3, plain JavaScript (ES modules). No UI framework. Minimum Chrome 127 (`action.openPopup()` is needed for the popup fallback).
- Dev tooling only: Node 20+, esbuild (bundling), Vitest (tests), fast-check (property-based tests), jsdom (DOM tests). Zero runtime dependencies.
- Code style: 2-space indent, semicolons, single quotes, JSDoc on every exported function in `src/core/`.
- Git: one task (or sub-task) per commit, Conventional Commits (`feat:`, `test:`, `docs:`, `chore:`). Tick the task checkbox in the same commit that makes its tests pass.

## Repository layout

```
manifest.json
package.json
LICENSE                     MIT (code)
README.md
src/
  core/                     PURE logic. No chrome.*, no DOM, no Date.now(), no Math.random()
    domain.js               normalizeHost, etld1, isThirdParty
    match.js                buildIndex, lookup
    aggregate.js            emptyTab, recordRequest, summarize, recordVisit
    describe.js             category -> plain words + color key, formatCounter
    layout.js               radiusFor, layoutEyes (seeded)
    eye-math.js             pupilOffset, nextBlinkDelay, easing, waveDelays
    traits.js               eyeTraits: seeded tilt, almond shape, veins, fibres, lashes
    scene.js                buildScene (60-eye cap + "others" eye)
    blocking-rules.js       allocateRuleIds, buildRule
    prng.js                 seeded PRNG (mulberry32), hashString
  background/
    service-worker.js       wiring: webRequest, action click, messages
    tab-store.js            per-tab state in chrome.storage.session
    blocking.js             declarativeNetRequest sync, blocked map
    history.js              local-only visit history
  content/
    overlay.js              entry: closed Shadow DOM host, lifecycle
    eyes.js                 SVG eye rendering and animation (one rAF loop)
    label.js                specimen label card
    bar.js                  counter bar, sound toggle, close-all, done
    audio.js                WebAudio ambience
    overlay.css.js          CSS as a JS string (injected into the shadow root)
  popup/
    popup.html, options.html, popup.js    fallback list + settings (one script, two pages)
  data/
    trackers.snapshot.json  GENERATED. Never hand-edit
    psl.snapshot.json       GENERATED. Trimmed public suffix list
    ATTRIBUTION.md          dataset credits and licenses
scripts/
  build.mjs                 esbuild bundle + copy to dist/
  check-size.mjs            code-only bundle budget, data reported separately
  build-trackers.mjs        regenerates both snapshots
  make-icons.mjs            draws PNG icons with zlib only
  lint-manifest.mjs         MV3 + least-privilege checks
  package.mjs               zips dist/ for the Web Store
test/
  unit/  property/  fixtures/
docs/                       DEMO.md (video script), KIRO_USAGE.md
dist/                       build output, git-ignored, this is what "Load unpacked" loads
.kiro/                      steering, specs, hooks
```

## npm scripts (keep these names, hooks and docs rely on them)

- `npm test`: `vitest run` (single run, never watch mode).
- `npm run build`: esbuild bundles to `dist/` and copies manifest, popup and icons.
- `npm run build:data`: `node scripts/build-trackers.mjs`.
- `npm run icons`, `npm run lint:manifest`, `npm run check:size`, `npm run package`.

## Hard constraints

- **Observe only.** `chrome.webRequest` listeners observe. Never declare `webRequestBlocking`. Blocking happens only through `chrome.declarativeNetRequest` dynamic rules created by an explicit user action.
- **Permissions** (each justified in the README): `webRequest`, `declarativeNetRequest`, `storage`, `scripting`; `host_permissions: ["<all_urls>"]`, needed so webRequest can observe and the overlay can be injected. No `tabs`, `activeTab`, `webNavigation`, `history`, `cookies`. Adding a permission requires a spec change first.
- **No `default_popup`.** `action.onClicked` fires only when no popup is set. The popup is attached per tab (`action.setPopup({ tabId, popup })`) only on pages where injection is impossible.
- **Service worker is ephemeral.** Hold no state in module variables that cannot be rebuilt. Per-tab state lives in `chrome.storage.session`. Long-lived data (history, blocked map, settings) lives in `chrome.storage.local`. Register all listeners synchronously at top level.
- **Overlay isolation.** One host element, `attachShadow({ mode: 'closed' })`, all CSS inside the shadow root, `position: fixed`. The overlay must not change page layout, scroll position or page styles. Dimming uses `backdrop-filter` on a fixed layer, not a filter on `<body>`.
- **Rendering.** SVG eyes, one shared `requestAnimationFrame` loop, transforms and attribute updates only for eyes whose state changed. Pause when `document.hidden`. Honor `prefers-reduced-motion`.
- **Pure core.** Everything in `src/core/` takes inputs and returns outputs. Randomness comes from a seeded PRNG passed in. Time is passed in. Every core module has unit tests and property tests.
- **Domain logic.** Third-party means different eTLD+1. eTLD+1 uses the bundled, trimmed public suffix list. Dataset lookup walks host labels from most to least specific, so subdomains match and the longest listed suffix wins. Hosts not in the dataset never produce eyes.
- **Dataset.** The snapshot is trimmed and sorted and produced only by `scripts/build-trackers.mjs`, deterministically (no timestamps), so regeneration from the same upstream build is byte-identical. See the spec design for schema and licenses.
- **Security.** No `eval`, `new Function`, inline event handlers, `innerHTML` with dynamic data, remote code, or remote assets. All strings from the dataset or from hostnames are inserted with `textContent` or `setAttribute`. Keep the default extension CSP.
- **Privacy guard.** `test/unit/privacy.test.js` scans `src/` and fails on `fetch(`, `XMLHttpRequest`, `WebSocket`, `sendBeacon`, `eval(`, `new Function`, `innerHTML`, and any `http(s)://` URL outside comments. Do not weaken it to make code pass.
- **Budgets.** Overlay visible within 150 ms of the click on a page with 60 trackers. Bundled code under 150 KB. The 150 KB counts code only: the two data snapshots are inlined into the service worker bundle, so the check subtracts the bytes esbuild reports for `src/data/*.json` and reports the data separately. `trackers.snapshot.json` under 100 KB, `psl.snapshot.json` under 100 KB, each on its own. Idle overlay stays near 60 fps with 61 eyes.

## Testing rules

- Test file naming: `test/unit/<module>.test.js`, `test/property/<module>.property.test.js`.
- Property tests use fast-check with at least 200 runs. When a property fails, add the shrunk counterexample as a unit test before fixing.
- Chrome APIs are faked with small in-memory objects in `test/fixtures/`. No network in tests. Never mock the pure core.
- Visual and animation work gets a manual QA checklist in `docs/QA.md` in addition to tests.

## Licensing

Code: MIT (`LICENSE`). The tracker snapshot is derived from DuckDuckGo's data under CC BY-NC-SA 4.0, and the suffix snapshot from the Public Suffix List under MPL-2.0. Both keep their own licenses and ship with `src/data/ATTRIBUTION.md`. This is not legal advice. See the spec design for consequences.
