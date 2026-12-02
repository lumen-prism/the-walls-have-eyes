# QA

Manual checks for The Walls Have Eyes. Automated tests cover the pure core, the
background logic, and the DOM behaviour in jsdom. Everything here needs a real
Chrome (127 or newer).

## Pending manual checks

These were not run because the builder session had no browser. Each entry names
the task that asked for it. Tick an item and note the result when you run it.

- [ ] **Task 1.3. Load unpacked.** Run `npm run build`, open `chrome://extensions`,
  enable Developer mode, choose "Load unpacked" and select `dist/`. Expect: no
  manifest errors, no warnings under "Errors", a toolbar icon titled "Who is
  watching this page?".

- [ ] **Task 14.2. Request classification in a real browser.** Load `dist/`, browse a
  news site with ads, then open `chrome://extensions`, click "service worker" under
  the extension and run, in its console:
  `chrome.storage.session.get(null).then(console.log)`.
  Expect one `tab:<id>` entry per open tab, with `top`, `site`, `incognito` and a
  `counts` object whose keys are tracker domains from the dataset.
  Then answer the open question from design section 9: **does
  `webRequest.onBeforeRequest` fire for requests that a declarativeNetRequest rule
  blocks?** Close a tracker (task 22), reload the page, and look at `counts` again.
  If the closed tracker's count stays above 0, record "yes" here and nothing else
  changes (R1.8 holds). If it drops to 0 or disappears, record "no" and implement
  the fallback in design section 9: remember closed trackers seen on this site in
  the history record and show them as closed.
  - Result: _not run_

- [ ] **Task 17.2. Popup fallback on a page that cannot be injected.** Open
  `chrome://extensions` and click the toolbar icon. Expect the dark popup to open at
  once with "No known trackers contacted this page." (or the list, on a page that
  has any). Then navigate the same tab to an ordinary page such as
  `https://example.com` and click the icon again. Expect the overlay, not the popup:
  this confirms Chrome clears the tab-scoped popup on navigation (design section 6,
  step 2). If the popup still opens, add a `tabs.onUpdated`-free fix: clear it from
  the click handler with `action.setPopup({ tabId, popup: '' })` before injecting.
  Also check what happens when `openPopup()` is refused (the "!" badge path): the
  badge should show on the icon and the next click should open the popup.
  - Result: _not run_

- [ ] **Task 19.3. Visual check against the design steering.** Build, load unpacked,
  and open the overlay on pages with about 12, 37 and 61 trackers (a public test
  page, or a local HTML file that loads many listed tracker domains). At a
  1440 x 900 window, take a screenshot of each and save them as
  `docs/screenshots/eyes-12.png`, `eyes-37.png` and `eyes-61.png`. Check:
  - Palette, small caps counter, serif type, no emoji, no glow that looks like a game HUD.
  - Iris colors and pupil shapes match the table in `.kiro/steering/design.md`
    (rust spokes, gold rings, violet slit with cross-hatch, verdigris oval, ash small).
  - The almond shape, halo, hairlines, limbal ring and the specular highlight read well
    at both the smallest (18 px) and the largest (90 px) radius.
  - Eyes cluster toward the edges and leave the center calmer; none touch the bar.
  - The vignette, desaturation and film grain are present and the grain is static.
  - The "others" eye (more than 60 trackers) shows a faint second lid line.
  - Closed eyes are a thin seam at half opacity.
  - Result: _not run_

- [ ] **Task 22.3. Closing an eye on a real site.** On a page with trackers, open the
  overlay, click an eye, press "Close this eye". Expect the lids to squeeze shut, a
  faint wisp of dust, the counter to drop by one. Reload the page, open the overlay
  again: the eye must still be a closed seam (see also the open question in 14.2).
  In DevTools, Network tab, filter on the tracker's domain: its requests must show as
  "blocked" (status "(blocked:other)" or "net::ERR_BLOCKED_BY_CLIENT"). Open the
  extension's settings page ("Manage"), press "Open again" for that tracker, reload:
  its requests go through again. Then press "Close them all": eyes close one after
  another about 120 ms apart, the room darkens a further step and reads "All N eyes
  are closed."
  - Also check: closing a tracker never blocks navigating to the tracker's own site
    (open `https://doubleclick.net/` directly: it must load).
  - Result: _not run_

## Performance (task 26)

Measured with `scripts/e2e-screenshot.py --trackers N --steps measure` (headless Chrome
for Testing 147, 2 CPU cores, software rendering, no GPU, 1440 x 900, pointer sweeping
across the page). The fixture page requests N tracker domains from the dataset and every
name except 127.0.0.1 fails to resolve, so the counts are exact and nothing leaves the
machine. Baseline: the same page without the overlay measured 60 fps, but the page is
static, so that baseline only says the timer works.

**Layout** (pure core, `layoutEyes`, 61 eyes, 1440 x 900, bar reserved): before the
change the first call took up to 112 ms and the next calls 22 to 85 ms. The hot loop used
`Math.hypot`, which is slow in V8. With `Math.sqrt` and a squared-distance overlap test:
the next calls took 4 to 12 ms (a cold first call in a fresh process: 40 to 60 ms). The jsdom
benchmark asserts a median under 50 ms and fewer than 40 SVG nodes per eye (24 to 27
today).

**Open time** (6 runs, 60 and 61 eyes). Time from the toolbar-click path (inject the
script, send `toggle`) to the host element in the page: 17 to 47 ms. Time to the first
frame after the host: 29, 54, 200, 225, 253 and 321 ms.
- Result: the host and the dim layer are in the page well inside 150 ms. The first frame
  is over 150 ms in 4 of 6 runs here, and the cost is software painting of the first
  frame (see below), not JavaScript. Needs a check on real hardware (task 26.3).

**Frame rate** (overlay open, pointer moving, 61 eyes): 5 to 9 fps. At 37 eyes 10 fps,
at 12 eyes 15 to 18 fps.
- Result: **not met in this environment** (budget: near 60 fps). A trace of 63 frames shows
  7.3 s of raster work, 0.18 s of JavaScript and 0.3 s of paint recording, so the
  frame time is Skia painting on the CPU, not our code.
- What was tried, with 2 runs each (fps with 61 eyes; at 12 eyes in brackets):
  full overlay 5 to 9 (15 to 18); without `backdrop-filter` 9 (39); without vignette 8 (19);
  without grain 9 (11); without bloom, lid hatch, clip path or `non-scaling-stroke` one at a
  time 5 to 9 (15 to 19); all of them removed together 12 (40); eyes hidden 60 (n/a).
  Own compositor layers for the vignette and grain, or `will-change: transform` on the
  pupils, changed nothing.
- Reading: at few eyes the full-screen `backdrop-filter` is half of the frame, because
  software compositing runs it again on every frame the eyes change. At 61 eyes the
  raster of the eyes themselves dominates. Both are cheap on a GPU, but this was not
  measured. `backdrop-filter` is required by the tech steering, so it was not removed.
- Pending: run `scripts/e2e-screenshot.py --trackers 70 --steps measure` or the DevTools
  Performance panel on a machine with a GPU and write the numbers here.

## Privacy and security audit (task 27)

Run on the final build, headless Chrome for Testing 147.

- [x] `npm run lint:manifest`: ok. The manifest has exactly `webRequest`,
  `declarativeNetRequest`, `storage`, `scripting`, `host_permissions: ["<all_urls>"]`, no
  `default_popup`, no `content_security_policy` override, no `web_accessible_resources`.
- [x] `test/unit/privacy.test.js` (sources) and `test/unit/build-audit.test.js` (the
  minified bundles built in memory, the HTML pages and the manifest): pass.
- [x] `grep` of `dist/` for URLs and remote references. Two URLs, both in the data inlined
  into `background/service-worker.js`: the `source.url` fields of the two snapshots
  (`https://staticcdn.duckduckgo.com/trackerblocking/v6/current/extension-tds.json` and
  `https://publicsuffix.org/list/public_suffix_list.dat`). They are attribution
  metadata; no code reads them. No `fetch`, `XMLHttpRequest`, `WebSocket`, `sendBeacon`,
  `EventSource`, `importScripts`, `eval`, `new Function`, `innerHTML` or dynamic `import()`.
  The HTML pages load only `popup.css` and `popup.js` from the extension.
- [x] Network use of the extension, checked with Chromium's net-log
  (`python3 scripts/e2e-screenshot.py --trackers 20 --minimal --steps audit`). The run opens
  the overlay on a page with 20 trackers, pokes an eye, presses "Close this eye", then
  "Close them all" (the counter reads "All 20 eyes are closed."), then opens the popup and
  settings pages in tabs, toggles sound, presses "Open again", "Forget everything we
  remember" and "Yes, forget", and sits idle for 3 s. Result: 328 requests, all started by
  the page (the tracker domains it asked for, which fail at name resolution by design) and
  **0 requests started by the extension**. Four other requests came from the browser
  itself (initiator "not an origin": `clients2.google.com/time`, `accounts.google.com`,
  `android.clients.google.com/checkin`, `www.google.com/async/folae`); they are Chromium's
  own background traffic, which the flags `--disable-background-networking` and
  `--disable-sync` did not remove. This does not replace one look at the Network tab of the
  service worker DevTools on a normal Chrome profile; that is optional and still open.
