# Implementation plan: The Walls Have Eyes

Rules for the builder:
- Work top to bottom. One task or sub-task per commit, Conventional Commits.
- Write the tests in the same task as the code. Tick the checkbox in the commit that makes its tests pass (`npm test` green, plus any command named in the task).
- `_Requirements:_` lists the criteria from `requirements.md` the task satisfies. `_Properties:_` lists ids from section 8 of `design.md`.
- Do not add permissions, dependencies or features that are not in the spec. Change the spec first.

## Phase A. Foundation

- [ ] 1. Scaffold the project
  - [x] 1.1 Create `package.json` (scripts `test`, `build`, `build:data`, `icons`, `lint:manifest`, `package`; dev dependencies esbuild, vitest, fast-check, jsdom; `"type": "module"`), `.gitignore` (`node_modules`, `dist`, `*.zip`), `LICENSE` (MIT, year 2026), `vitest.config.js`, and a placeholder test so `npm test` runs green.
  - [x] 1.2 Create `scripts/build.mjs` (esbuild: bundle `src/background/service-worker.js`, `src/content/overlay.js`, `src/popup/popup.js` to `dist/` as IIFE or ESM as needed; copy manifest, HTML, icons and data), and `manifest.json` (MV3, minimum Chrome 127, permissions exactly as in R9.5, `background.service_worker`, no `default_popup`, `options_page`, no static content scripts).
  - [ ] 1.3 `npm run build` produces a `dist/` that loads unpacked without manifest errors (manual check, noted in the commit message).
  - _Requirements: R9.5, R10.7, R11.1, R11.2, R11.3_

- [x] 2. Manifest lint and privacy guard
  - [x] 2.1 `scripts/lint-manifest.mjs` fails on: wrong `manifest_version`, any forbidden permission or `default_popup` (R9.5), missing required permission, relaxed `content_security_policy`, remote URLs in the manifest. Unit-test it with good and bad manifest fixtures.
  - [x] 2.2 `test/unit/privacy.test.js` scans `src/**/*.js` and fails on the patterns in R9.6 (strip comments first; allow `https://` only in `src/data/*.md` and JSON). Test the scanner itself on sample strings.
  - _Requirements: R9.1, R9.5, R9.6_

- [x] 3. Dataset build script
  - [x] 3.1 `scripts/build-trackers.mjs` with exported `transform(tds)` and `transformPsl(text)`, CLI flags `--tds` and `--psl`, default download of the two public sources, deterministic output (sorted keys, no timestamps).
  - [x] 3.2 Fixtures `test/fixtures/tds.mini.json` (about 20 trackers covering every category rule, multi-category entries, entries with no category, fingerprinting 0 to 3) and `test/fixtures/psl.mini.dat`. Unit tests: category precedence, replay rule (score 3 without ad or analytics), unknown category goes to other, owners indexed, output sorted, running `transform` twice gives identical bytes, no `Date` strings in output.
  - [x] 3.3 Run `npm run build:data` once with network access and commit `src/data/trackers.snapshot.json` and `src/data/psl.snapshot.json`. Add `test/unit/snapshots.test.js`: both parse, versions are 1, sizes are under 100 KB, every tracker owner index is valid, every category is one of the five, snapshot metadata names the license.
  - [x] 3.4 Write `src/data/ATTRIBUTION.md` (sources, URLs, licenses CC BY-NC-SA 4.0 and MPL-2.0, changes made, non-commercial note, no DuckDuckGo marks). A test asserts the file mentions "DuckDuckGo", "CC BY-NC-SA 4.0", "Public Suffix List" and "MPL-2.0".
  - _Requirements: R10.1 to R10.7_

## Phase B. Pure core (each module: unit tests and property tests)

- [x] 4. `core/prng.js`
  - [x] 4.1 `mulberry32`, `hashString`. Unit tests with fixed expected values. Property: outputs in `[0, 1)`, same seed gives the same sequence, `hashString` is deterministic.
  - _Requirements: R3.6_

- [x] 5. `core/domain.js`
  - [x] 5.1 `normalizeHost`, `buildPsl`, `etld1`, `isThirdParty`. Unit tests: `a.b.example.co.uk`, `example.com`, wildcard and exception rules (`*.ck`, `!www.ck`), IPv4, IPv6, `localhost`, trailing dot, uppercase, empty string.
  - [x] 5.2 Property tests P1, P2, P3 using generated labels and the fixture PSL.
  - _Requirements: R1.1_ _Properties: P1, P2, P3_

- [x] 6. `core/match.js`
  - [x] 6.1 `buildIndex`, `lookup`. Unit tests: exact match, subdomain, deep subdomain, longest suffix wins (`fonts.googleapis.com` over `googleapis.com`), unlisted host, host that merely ends with a listed name (`notgoogle-analytics.com` must not match).
  - [x] 6.2 Property tests P4, P5, P6.
  - _Requirements: R1.2, R1.3_ _Properties: P4, P5, P6_

- [x] 7. `core/aggregate.js`
  - [x] 7.1 `emptyTab`, `recordRequest`, `summarize`. Unit tests: grouping by company, counts, sort order and tie break, closed set handling, counter numbers.
  - [x] 7.2 Property tests P7, P8.
  - [x] 7.3 `recordVisit`, `alsoSeenAt`. Unit tests: newest first, caps, current site excluded, no duplicates. Property test P9.
  - _Requirements: R1.8, R2.1 to R2.4, R5.2, R9.2_ _Properties: P7, P8, P9_

- [x] 8. `core/describe.js`
  - [x] 8.1 `CATEGORIES` (label, plain-words sentence, iris color, pupil shape, striation), `formatCounter`. Unit tests: every category has all fields and the sentences from R2.5; counter strings for 0, 1, many, some closed, all closed. Property P18.
  - _Requirements: R2.5, R2.6_ _Properties: P18_

- [x] 9. `core/layout.js`
  - [x] 9.1 `radiusFor`. Unit tests at 0, 1, 300, 10000 and strictly increasing up to 300.
  - [x] 9.2 `layoutEyes`. Unit tests: 1 eye, 10 eyes, 60 and 61 eyes at 320 x 240 with a reserved bar (this pins the feasibility claim in design 3.2), identical counts, empty input, resize gives a valid new layout.
  - [x] 9.3 Property tests P10, P11, P12, P13 over generated counts (0 to 5000), 1 to 61 eyes, viewports from 320 x 240 to 2560 x 1440, random reserved rectangles inside the viewport.
  - _Requirements: R3.4, R3.5, R3.6_ _Properties: P10, P11, P12, P13_

- [x] 10. `core/scene.js`
  - [x] 10.1 `buildScene`. Unit tests: under, at and over 60 trackers; others eye members and count; closed state of the others eye; siblings list.
  - [x] 10.2 Property test P14.
  - _Requirements: R3.7, R5.6_ _Properties: P14_

- [x] 11. `core/eye-math.js`
  - [x] 11.1 `pupilOffset`, `nextBlinkDelay`, `easeOutCubic`, `lerp`. Unit tests with fixed vectors. Property tests P15, P16.
  - _Requirements: R4.1, R4.2_ _Properties: P15, P16_

- [x] 12. `core/blocking-rules.js`
  - [x] 12.1 `allocateRuleIds`, `buildRule`. Unit tests: new domains, existing domains keep ids, repeat call is a no-op, rule shape matches design 3.3 (third-party only, no `main_frame`). Property test P17.
  - _Requirements: R6.1, R6.2, R6.4_ _Properties: P17_

## Phase C. Background

- [x] 13. Chrome fakes and tab store
  - [x] 13.1 `test/fixtures/fake-chrome.js`: in-memory `storage.session`, `storage.local`, `declarativeNetRequest` (with the option to reject), `tabs`, `action`, `scripting`, `runtime.onMessage` hub.
  - [x] 13.2 `background/tab-store.js` (read, write-behind cache, flush, delete) with tests: counts survive a simulated worker restart, flush after 250 ms, delete on tab removal.
  - _Requirements: R1.5, R1.7_

- [x] 14. Request classification
  - [x] 14.1 `background/service-worker.js` registers `webRequest.onBeforeRequest` synchronously, serializes per tab, applies design 3.1. Tests with the fake: main-frame reset, first-party ignored, unlisted host ignored, subdomain attributed to listed domain, request without prior state derives the top host from the tab URL, `tabId -1` ignored, blocked-tracker attempts still counted.
  - [x] 14.2 Manual check (note results in the commit message): load the build, browse a news site, inspect `chrome.storage.session` in the service worker console. Also answer the open question in design section 9: does `onBeforeRequest` fire for DNR-blocked requests? Record the answer in `docs/QA.md` and adapt R1.8 handling if needed. Done headlessly on the fixture page (`python3 scripts/e2e-checks.py blocking`): yes, it fires, R1.8 holds.
  - _Requirements: R1.1 to R1.8_

- [x] 15. Blocking
  - [x] 15.1 `background/blocking.js` (`block`, `unblock`, `listBlocked`, `reconcile`) with tests against the fake DNR: success path, rejection leaves storage unchanged, reconcile adds missing rules and removes orphans, repeat block is idempotent.
  - _Requirements: R6.1, R6.2, R6.4 to R6.7_

- [x] 16. History and messages
  - [x] 16.1 `background/history.js` with tests: written on flush, never for incognito tabs, caps respected, `forget` empties it.
  - [x] 16.2 Message router (`getTabData`, `block`, `unblock`, `setSetting`, `forgetHistory`, `openOptions`) with shape validation and sender check. Tests: malformed messages rejected, foreign sender rejected, `getTabData` returns the shape in design section 5.
  - _Requirements: R5.2, R9.2 to R9.4, R9.7_

- [ ] 17. Toolbar click and fallback
  - [x] 17.1 `action.onClicked` handler: send `toggle`, inject and retry on no receiver, on injection failure set the tab popup and call `openPopup`. Tests with the fake for all three paths.
  - [ ] 17.2 Manual check: on `chrome://extensions` the popup path works; after navigating away the tab popup is cleared (design 6, step 2). Note the result in `docs/QA.md`.
  - _Requirements: R3.1, R8.1_

## Phase D. Overlay

- [x] 18. Overlay shell
  - [x] 18.1 `content/overlay.js` and `overlay.css.js`: single-init guard, `toggle` handling, host element with closed shadow root, dim layer (backdrop-filter, vignette, static grain), Escape and "Done", clean removal. jsdom tests: one host element added, `shadowRoot` is null from outside, removal leaves the DOM as before, a second `toggle` closes it, empty scene shows the "No known trackers" text.
  - _Requirements: R3.1, R3.2, R3.8, R3.9, R3.11, R9.8_

- [x] 19. Eye rendering
  - [x] 19.1 `content/eyes.js` static rendering: SVG anatomy layers for each category (iris color, striation, pupil shape), openness value drives the lids, accessible name and `role="button"`, `tabindex`. jsdom tests: one group per eye, correct category attributes, aria-label text, hostile strings stay text.
  - [x] 19.2 Wire `getTabData`, `summarize`, `buildScene`, `layoutEyes` (seeded with the site) and relayout on resize. Test with a fake `runtime.sendMessage`.
  - [x] 19.3 Manual check (`scripts/e2e-screenshot.py --trackers N --minimal`) against `.kiro/steering/design.md`: take a screenshot at 1440 x 900 with 12, 37 and 61 eyes and add them to `docs/screenshots/`.
  - _Requirements: R3.3 to R3.7, R11.7_

- [x] 20. Motion
  - [x] 20.1 Single `requestAnimationFrame` loop with per-eye state; staggered opening; ease-out. Pause on `document.hidden`. Unit-test the state machine with a fake clock and fake rAF (open, blink, close, pause).
  - [x] 20.2 Pupil tracking with lerp and clamping, idle drift after 3 s, randomized blink timing from a seeded PRNG, hover and focus widening. Tests: pupil stays inside its ellipse for synthetic pointer events, no two eyes share a blink time in a 20-eye run.
  - [x] 20.3 `prefers-reduced-motion` branch. Tests with a mocked `matchMedia`: all eyes open at once, no blink events, no drift.
  - _Requirements: R4.1 to R4.7_

- [x] 21. Specimen label
  - [x] 21.1 `content/label.js`: content order from `.kiro/steering/design.md`, positioned inside the viewport, closes on Escape, second click and other eye. Tests: hostile company and domain strings render as text, history empty state, "+N more", others-eye company list, label never leaves the viewport for eyes at all four corners.
  - _Requirements: R5.1 to R5.6, R9.6_

- [x] 22. Closing eyes and the bar
  - [x] 22.1 `content/bar.js`: counter with `aria-live`, states from design steering, "Close them all", "Manage", "Done". Reserve the bar rectangle for `layoutEyes`. Tests for each counter state and for the reserved rectangle.
  - [x] 22.2 "Close this eye": send `block`, animate shut on success, show "This eye could not be closed." on failure. "Close them all": a wave by distance from the bar, then the darker step. Tests with a fake clock and a fake message channel, including a rejected block.
  - [x] 22.3 Manual check (done headlessly on the fixture page, `scripts/e2e-checks.py blocking`; a look at DevTools Network on a real site stays in `docs/QA.md` as optional): close an eye, reload, the tracker's requests are blocked (check DevTools Network), "Open again" restores them.
  - _Requirements: R2.6, R6.1, R6.3, R6.6, R6.8, R6.9_

- [x] 23. Ambient sound
  - [x] 23.1 `content/audio.js`: hum, LFO, low-pass, breath bursts with pan, master gain at most 0.08, fade out and dispose. Tests with a fake `AudioContext` that records nodes: gain cap, nothing starts while off, `dispose` stops and disconnects every node, a suspended context does not throw.
  - [x] 23.2 Sound toggle in the bar, persisted through `setSetting`, started inside the click gesture, a breath per opening eye, fade on close. Tests for default-off and persistence.
  - _Requirements: R7.1 to R7.6_

## Phase E. Popup and settings

- [x] 24. Popup and options pages
  - [x] 24.1 `popup.html`, `options.html`, `popup.js` and shared CSS following the design steering: company list with iris dots, empty state, closed trackers with "Open again". jsdom tests: list order, hostile strings as text, unblock sends the right message.
  - [x] 24.2 Options mode: sound toggle, "Forget everything we remember" (with a confirm step), breakage note, dataset credit and license line. Tests for each control.
  - _Requirements: R6.7, R6.10, R7.2, R8.1 to R8.7, R9.4_

## Phase F. Polish and verification

- [x] 25. Icons and store assets
  - [x] 25.1 `scripts/make-icons.mjs` draws 16, 32, 48 and 128 px eye icons as PNG using only Node's `zlib` (no image dependency). Test: output files exist with the PNG signature and expected sizes. Add them to the manifest.
  - _Requirements: R11.3_

- [ ] 26. Performance pass
  - [x] 26.1 Add a jsdom benchmark test that builds the scene for 61 eyes and asserts layout completes under 50 ms and the SVG has under 40 nodes per eye (`test/unit/performance.test.js`). Measure in Chrome with `scripts/e2e-screenshot.py --trackers N --steps measure`: overlay visible within 150 ms with 60 trackers and the frame rate near 60 fps; record numbers in `docs/QA.md`. Fix hot spots if over budget. Done for layout (the hot loop is 5 to 10 times faster); the frame rate in headless software rendering is recorded as not met, see 26.3.
  - [x] 26.2 Bundle size check (`scripts/check-size.mjs`, `npm run check:size`, `test/unit/bundle-size.test.js`): bundled code under 150 KB. Code means the bundled JavaScript minus the inlined data snapshots (design 2.5); the snapshots are reported separately and each stays under 100 KB.
  - [ ] 26.3 Confirm the frame rate (idle overlay with 61 eyes near 60 fps) and the 150 ms open time in Chrome with a GPU. Headless Chromium paints in software and measured 7 to 9 fps; see `docs/QA.md`. Needs a human on real hardware. If it is still under budget there, the first options are a cheaper dim than the full-screen backdrop-filter during pointer movement and fewer per-eye layers (this needs a steering change first).
  - _Requirements: R3.10, R4.5, R4.7, R11.4_

- [x] 27. Privacy and security audit
  - [x] 27.1 Run `npm run lint:manifest` and the privacy test against the final build. Grep `dist/` for URLs and remote references. Confirm in the browser that the extension makes no network requests of its own (Chromium net-log through `scripts/e2e-screenshot.py --steps audit`; the DevTools Network tab of the service worker is an optional second look). `test/unit/build-audit.test.js` repeats the dist checks. Record the result in `docs/QA.md`.
  - _Requirements: R9.1 to R9.8_

- [x] 28. Accessibility and manual QA
  - [x] 28.1 Write `docs/QA.md` (checklist: visuals, motion, hover, keyboard-only use, reduced motion, sound, popup fallback, blocking, 61 eyes, resize, incognito, dark and light pages, pages with strict CSP, framesets and PDFs). Execute it and fix issues found; unresolved items go into the README "Known limits". Executed headlessly with `scripts/e2e-checks.py` (46 checks pass); the items that need a person (keyboard feel, sound by ear, real toolbar click, incognito, GPU frame rate) are listed as pending in `docs/QA.md`.
  - _Requirements: R11.5, R11.7_

## Phase G. Documentation and delivery

- [x] 29. README
  - [x] 29.1 Write `README.md`: what it is with a screenshot, install (build and load unpacked), how to use, permission-by-permission justification, privacy statement, dataset attribution and the non-commercial note, "what this is not", known limits, license (MIT code plus data licenses).
  - _Requirements: R9.5, R10.6, R11.5_

- [x] 30. Kiro usage and demo
  - [x] 30.1 Write `docs/KIRO_USAGE.md`: how steering, the spec, hooks, the custom agent and property-based tests were used, with real examples from the commit history (for instance a property failure that found a bug).
  - [x] 30.2 Write `docs/DEMO.md`: a 2 to 3 minute video script covering the problem, opening the overlay on a real news site, hovering and clicking an eye, closing one, close-all, the popup fallback, the Kiro workflow, and the privacy promise.
  - _Requirements: R11.5_

- [ ] 31. Package and release
  - [ ] 31.1 `scripts/package.mjs` zips `dist/` to `the-walls-have-eyes-<version>.zip` (git-ignored). Run the full suite (`npm test`, `npm run lint:manifest`, `npm run build`), load the final build unpacked, run the QA checklist once more.
  - [ ] 31.2 Tag `v1.0.0`. Submit before **Dec 4 2026, 2:00 PM PT**; leave a day of margin for the video.
  - _Requirements: R11.2, R11.3, R11.4, R11.6_

## Phase F. Polish pass (first real-browser run)

- [ ] 32. Polish pass
  - [x] 32.1 Steering updated first (`.kiro/steering/design.md`).
  - [x] 32.2 A dark room: backdrop dim at brightness 0.22 and saturation 0.4, heavy vignette, full viewport.
  - [x] 32.3 `core/traits.js` with property tests: tilt in [-12, 12], seeded and deterministic, shapes differ between ids.
  - [x] 32.4 Eye rendering: no outline, gradients, veins, fibres, lashes, soft lids, bloom, tilt, per-eye shape.
  - [x] 32.5 Pupils: iris and pupil travel 0.32r by 0.18r in the tilted frame, per-eye lag, nearness within 2r. Tests for the bounds.
  - [x] 32.6 Poke flinch before the label, squeeze on close, close-all wave (`waveDelays` with tests).
  - [x] 32.7 Clustered layout with a calm middle. Property tests keep P10 and P11 and add the calm-middle property.
  - [x] 32.8 Before and after screenshots in `docs/screenshots/`.

## Phase H. Haunt (feedback on the first screenshots)

Feedback: "not scary enough, and 153 open eyes at once triggers trypophobia". Every eye was wide open all the time, so the page read as wallpaper. Fear comes from being noticed, not from quantity. The steering (`.kiro/steering/design.md`, "Haunting") and requirement R12 were changed first. Task 32 already belongs to the polish pass, so this work is task 33.

- [ ] 33. Haunt: the room sleeps and watches from the edge
  - [x] 33.1 Spec first: steering ("Haunting", reduced motion, drift, audio, vocabulary), requirement R12, design 3.5 and properties P19 to P22, and this task list.
  - [x] 33.2 `core/gaze.js`: constants, `gazeZone` (with hysteresis), `awakeCap`, `pryOpenness`, `keepers`, `easeOutCubicInverse`, and the per-eye seeded gaze timing. JSDoc on every export. Unit tests and property tests P19 to P22.
  - [x] 33.3 `content/eyes.js`: the sleeping state (seam with a few lashes, nothing else), `display` off for the hidden layers, the bloodshot layer (`blood` state), and a blocked eye staying a bare seam. jsdom tests: lashes on a sleeping eye and not on a closed one, node count per eye still under 40, hostile strings still text, accessible name never says closed for a sleeping eye.
  - [x] 33.4 `content/motion.js`: gaze policy in the one loop. Asleep start, peripheral waking with seeded delay and speed, snap shut inside 220 px, hysteresis, density cap 28% and rotation by attention span and rest, stillness after 2 s with seeded jitter, the exit from stillness, pointer events with unchanged coordinates ignored, pupils aimed while asleep, drift only while the cursor is unknown, blinks only when awake. Tests with the fake clock: the density cap over a long run, nearby eyes shut after a move, everything awake after stillness, no per-eye timers (one pending frame), pause freezes it.
  - [x] 33.5 Prying and holding: `poke` on a sleeping eye pries it open in 700 ms (twitchy, bloodshot), calls back, holds the eye until `release`; keyboard focus parts a sleeping eye to 60%; closing from the label still works. Reduced motion: half open at 50%, no animation, the label at once. Tests for each, including the overlay wiring and a close-all with sleeping eyes.
  - [x] 33.6 Sound: `audio.creak()` for the stillness moment, breaths only for peripheral wakes and at most one per 1.2 s, nothing when sound is off or motion is reduced. Tests with the fake AudioContext, gain cap kept.
  - [x] 33.7 Re-run the existing suites (`npm test`, `npm run build`, `npm run lint:manifest`, `npm run check:size`) and fix what the new behaviour changes. Update `docs/QA.md` with the haunt checks.
  - [x] 33.8 Real-browser run through `scripts/e2e-screenshot.py` on the huffpost page: `docs/screenshots/haunt-*.png` for the mouse moving in the middle, after 2.5 s of stillness and a pried-open eye with its label, plus a frame sequence of the mouse moving and stopping.
  - [ ] 33.9 `docs/KIRO_USAGE.md`: a short section on this redesign (feedback, spec change, implementation).
  - _Requirements: R4.4, R4.6, R7.4, R12.1 to R12.12_
  - _Properties: P19 to P22_
