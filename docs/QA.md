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
