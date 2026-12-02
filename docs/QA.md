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
