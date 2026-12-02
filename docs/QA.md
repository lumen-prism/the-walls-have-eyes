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
