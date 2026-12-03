# QA

Manual and browser checks for The Walls Have Eyes. Automated unit and property tests cover the
pure core, the background logic and the DOM behaviour in jsdom. This file covers what needs a
real Chrome.

Most of the checklist was run headlessly (Chrome for Testing 147, Linux, software rendering)
with two scripts. Anything that needs a person (how it feels, what it sounds like, the real
toolbar) is marked **pending**.

```
npm run build
python3 scripts/e2e-checks.py                    # 46 checks, about 8 minutes, screenshots to /tmp/twhe-qa-checks
python3 scripts/e2e-screenshot.py --trackers 37 --prefix eyes-37 --minimal --steps ''
python3 scripts/e2e-screenshot.py --trackers 70 --steps measure     # performance
python3 scripts/e2e-screenshot.py --trackers 20 --minimal --steps audit    # network audit
```

Both scripts serve a local fixture page on 127.0.0.1 that requests exactly N tracker domains
from the dataset. All other names fail to resolve, so counts are exact and nothing leaves the
machine. 70 trackers give 60 eyes plus the "others" eye (61 eyes).

## Checklist (task 28.1)

| Area | Headless result | Still pending (needs a human) |
|---|---|---|
| Visuals: 12, 37, 61 eyes | Screenshots `docs/screenshots/eyes-12.png`, `eyes-37.png`, `eyes-61.png` checked against the steering: palette, small caps counter, serif type, no emoji, category iris colors and pupil shapes, clustering at the edges, bar kept clear, vignette and grain. 12 eyes: 0 in the calm ellipse; 37: 1 (2%); 61: 9 (14%), see Findings. | Judge the look on a real display and a GPU. |
| Others eye (61 eyes) | Exactly one eye with the second lid line, ash, label lists the remaining 10 trackers by company. | |
| Motion | The room starts asleep (0 of 12 open at 450 ms); eyes blink on their own and not in unison (at most 3 of 12 first blinks in the same half second); pupils drift when the cursor is unknown and stare at it when it is known. See "Haunt" below. | How the crowd "feels": speed, lag, nearness. |
| Hover | Widens 12% (ratio 1.120). | |
| Keyboard only | Shift+Tab from "Done" passes Manage, Sound, Close them all and reaches the eyes; Enter opens that eye's label; Escape closes the label first, then the overlay; focus ring screenshot looks right. | Keyboard feel with a screen reader. |
| Reduced motion | All eyes half open at once (12 of 12 at 450 ms, identical lids), no blinking and no idle drift in 12 s; the normal-motion control blinks. | |
| Sound | The toggle reads "Sound: on", is saved in `chrome.storage.local` and survives a reload. | **Listen**: hum, breaths, fade out; nothing loud; starts only after a click. |
| Popup fallback | Injection into `chrome://extensions` is refused (`Cannot access a chrome:// URL`), which is the condition that triggers the popup path. | **Task 17.2**: click the real toolbar icon on `chrome://extensions`, then on `https://example.com`. |
| Blocking | See "Closing an eye" below: all steps pass. | Look at DevTools Network on a real site. |
| 61 eyes | Scene builds, layout is valid, others eye works. | Frame rate and 150 ms on a GPU (26.3). |
| Resize | 1440 x 900 to 900 x 600 to 500 x 420 and back: all 37 eyes stay inside the viewport, off the bar, none overlapping. | |
| Incognito | Covered by unit tests (history is never written for incognito tabs). | **Pending**: Chrome does not run extensions in incognito until "Allow in Incognito" is switched on; do that and confirm that nothing appears in the "also watching you at" lines afterwards. |
| Dark and light pages | Both open with 37 eyes (`theme-dark.png`, `theme-light.png`): the dim and vignette hold on both. | |
| Strict CSP page | `default-src 'none'; style-src 'self'; script-src 'none'`: the overlay opens, 12 eyes, styles applied (the bar sits at the bottom, 535 px wide). | |
| Framesets | Overlay opens on the top document; trackers from both frames are counted (20 eyes). | |
| PDFs | Injection into Chrome's built-in viewer works and the overlay opens over it. A PDF itself contacts no trackers, so it shows "No known trackers contacted this page." | |
| Specimen label | Order of content as in the steering; "session recording" with the new sentence; stays inside the viewport for eyes at all four corners. | |
| Closed state | Every eye settles to a seam at 50% opacity and is named "closed" for screen readers. | |

### Closing an eye (tasks 14.2 and 22.3), headless run on 20 trackers

- Before closing, requests to the tracker fail with `ERR_NAME_NOT_RESOLVED` (the fixture
  resolves nothing). "Close this eye" creates one dynamic rule: `requestDomains` the
  tracker, `domainType: thirdParty`, no `main_frame`.
- After a reload the requests to that tracker fail with `ERR_BLOCKED_BY_CLIENT`; all other
  trackers are unchanged.
- **Open question from design section 9: does `webRequest.onBeforeRequest` fire for requests
  that a declarativeNetRequest rule blocks? Yes.** After the blocked reload the tab's counts
  still held 39 requests for the closed tracker. R1.8 holds and no fallback is needed.
- Opening the tracker's own site in a tab is not blocked (the error stays
  `ERR_NAME_NOT_RESOLVED`, not `ERR_BLOCKED_BY_CLIENT`).
- The reopened overlay reads "19 of 20 eyes open" and draws that eye closed.
- "Open again" on the settings page removes the rule (0 rules left) and the requests go
  through again.
- "Close them all": the counter reads "All 20 eyes are closed." and a reload blocks all 20
  trackers.

## Haunt (task 33)

```
npm run build
python3 scripts/e2e-screenshot.py --prefix haunt --steps haunt --video docs/screenshots/haunt-sequence.webm
```

The step uses the real huffpost front page (network needed; the number of trackers differs from run to run, 104 to 138 in these runs, and the overlay draws 61 eyes). Screenshots in `docs/screenshots/`:
`haunt-01-moving.png` (cursor circling in the middle: lash lines in the middle, about a quarter of the eyes open around the edges),
`haunt-02-still-2.5s.png` and `haunt-02-still-6s.png` (cursor still: the room wakes together; the headless renderer is slow, so the loop clock runs behind the wall clock and the 2.5 s shot is mid-wake),
`haunt-05-prying.png` and `haunt-06-pried-label.png` (a shut eye pried open, bloodshot, with its label, while the rest of the room stays asleep),
`haunt-sequence.webm` (the whole run, 960 x 600, about 7 MB: moving, still, moving again, prying, label).

Checklist for a person on real hardware (headless run: pass for everything except feel):

| Check | Headless result | Pending |
|---|---|---|
| Eyes start shut as a lash line | `haunt-01-moving.png`: sleeping eyes are thin lash lines | Judge on a real display whether it reads "quiet, not a sticker sheet" |
| Eyes near the cursor shut, the ones at the edge watch | Same shot; unit tests keep every eye within 190 px of the cursor shut over 90 s | The feel of the snap (140 ms) |
| At most 28% awake outside stillness | Unit tests over 90 s (40 eyes: at most 11; 12 eyes: 3) and the screenshot (17 of 61 at most) | |
| Stillness opens all, one creak | `haunt-02-still-6s.png`; jsdom test counts exactly one creak | **Listen** to the creak with sound on |
| Click on a shut eye pries it open, bloodshot, then the label | `haunt-05-prying.png`, `haunt-06-pried-label.png` | The feel of the three tugs |
| Keyboard: Tab reaches every eye, focus parts a sleeping eye, Enter pries it open | jsdom test `haunt.test.js` | Keyboard feel with a screen reader |
| Reduced motion: eyes half open and static | jsdom tests and `scripts/e2e-checks.py` | |
| Frame rate with 61 eyes | 11 fps in the headless software renderer (5 to 9 before); first frame after the host 126 ms in one run | Still needs a GPU (task 26.3) |

## Findings

Fixed in this pass:
- **An eye closed during a session kept its old accessible name** ("... Press Enter for
  details.") until the next reload. `aria-label` and `data-closed` are now updated as soon as
  the eye is closed (test in `test/unit/closing.test.js`).
- **Layout was slow at 61 eyes** (first call up to 112 ms): see Performance.

Open, to carry into the README "Known limits" (task 29):
- **The calm middle fills up with many eyes.** At 61 eyes on 1440 x 900, 9 eyes (14%) sit
  inside the central ellipse. This is within the unit-test bound (under 25% in the worst of
  10 seeds, under 15% on average) and follows "avoided unless nothing else fits", but the
  middle of `eyes-61.png` is not calm. A hard exclusion with a smaller global scale would
  keep it calm; this needs a steering decision first.
- **Frame rate with many eyes is not verified on a GPU.** Headless software rendering gives
  5 to 9 fps with 61 eyes (task 26.3).
- **The first-frame time was over 150 ms in 4 of 6 headless runs** (same cause).
- **Two harness runs showed an empty counter on a 12-tracker page** (one in the sound check,
  one in the strict-CSP check, both in long multi-check runs) before the harness waited for
  the service worker to settle. They did not come back in about 40 later scene starts. The
  likely cause is the harness opening the page right after the worker started. If a real
  profile ever shows "No known trackers" on a page that has trackers, treat it as a bug in
  the first-requests path.
- **The blink check has a resolution of about 0.2 to 0.3 s** (the DevTools reads are that
  slow), so "not in unison" means no more than a third of the eyes within the same half
  second. The pure-core tests check the exact blink times.

## Still pending, needs a human

- [ ] **Task 1.3. Load unpacked.** `chrome://extensions`, Developer mode, "Load unpacked",
  select `dist/`. Expect no entries under "Errors" and a toolbar icon titled "Who is
  watching this page?". (Headless: the extension loads with `--load-extension` and its
  service worker runs, but the Errors panel was not looked at.)
- [ ] **Task 17.2. The real toolbar click.** On `chrome://extensions` click the icon: the
  dark popup opens at once. Navigate the same tab to `https://example.com` and click again:
  the overlay opens, not the popup (design section 6, step 2). If the popup still opens,
  clear it from the click handler with `action.setPopup({ tabId, popup: '' })` before
  injecting. Also check what happens when `openPopup()` is refused (the "!" badge path).
- [ ] **Sound by ear** (task 23): hum and breaths are soft, nothing sudden, nothing before
  the first click, fade out of about 1.5 s on "Done" and when the last eye shuts.
- [ ] **Keyboard feel and screen reader** (R11.7): the order, the labels read aloud, the
  focus ring.
- [ ] **Incognito**, see the table.
- [ ] **Frame rate and open time on a GPU** (task 26.3).
- [ ] **Network tab of the service worker** on a normal profile (optional second look at
  task 27).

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
