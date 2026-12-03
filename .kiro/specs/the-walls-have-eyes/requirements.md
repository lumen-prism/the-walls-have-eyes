# Requirements: The Walls Have Eyes

Acceptance criteria use EARS syntax (WHEN / WHILE / WHERE / IF-THEN, "the system SHALL").
Terms follow `.kiro/steering/product.md`: a **tracker** is one dataset-listed third-party domain and gets one **eye**. A **company** is the owner of one or more trackers. A tracker is **closed** when the user has blocked it.

"The system" means the extension as a whole. "The service worker", "the overlay", "the popup" name the specific part.

## R1. Detect trackers on the current tab

**User story:** As a person browsing, I want the extension to notice which third parties my browser contacts on the page I am viewing, so that I can see who is watching.

1. WHEN a request is made by a tab to a host whose eTLD+1 differs from the eTLD+1 of that tab's top-level page, THE service worker SHALL treat it as third-party.
2. WHEN a third-party request host equals a dataset domain or is a subdomain of one, THE service worker SHALL attribute the request to the dataset entry with the longest matching suffix, and so to its owning company and category.
3. THE service worker SHALL NOT create an eye for a host that is not in the dataset, or for a first-party host.
4. WHEN the tab starts a new top-level navigation (main frame request), THE service worker SHALL discard that tab's previous tracker data and start a new record for the new page.
5. WHEN a tab is closed, THE service worker SHALL delete its stored data.
6. THE service worker SHALL only observe requests through `chrome.webRequest` and SHALL NOT block, redirect or modify any request through it.
7. WHEN the service worker has been suspended and restarted, THE system SHALL still report the tab's trackers collected before the suspension.
8. WHERE a request to a closed tracker is still attempted by the page, THE service worker SHALL keep counting it so the eye can be shown as closed rather than disappearing.

## R2. Aggregate and describe

**User story:** As a person, I want trackers grouped and explained in plain words, so that I understand who they are and what they do.

1. THE system SHALL count requests per tracker domain and group trackers by owning company.
2. THE aggregate for a tab SHALL NOT depend on the order in which requests arrive.
3. THE total of per-tracker request counts SHALL equal the number of matched third-party requests recorded.
4. THE system SHALL list trackers sorted by request count descending, ties broken by domain name ascending.
5. THE system SHALL map each category to one plain-words sentence from this table (the internal id `replay` is kept, its visible label is "session recording"): advertising "builds an advertising profile of you"; analytics "counts and studies visitors to this site"; replay "records where you move, click and type, like a replay of your visit"; social "connects this page to a social network"; other "its purpose is not listed".
6. THE system SHALL format the counter as `N eyes on this page · M companies` and use the singular forms, "some closed", "all closed" and "nothing found" variants defined in `.kiro/steering/design.md`.

## R3. Open the overlay

**User story:** As a person, I want to click the toolbar icon and see the page fill with eyes, so that the invisible becomes visible.

1. WHEN the user clicks the toolbar icon on a page where scripts can be injected, THE system SHALL show the overlay inside a closed Shadow DOM, with all styles inside that shadow root.
2. WHILE the overlay is open, THE page SHALL appear dimmed and slightly desaturated with a vignette, and THE overlay SHALL NOT change the page's layout, scroll position, styles or DOM other than adding its single host element.
3. WHEN the overlay opens, THE system SHALL show one eye per tracker, with the iris color and pupil shape of the tracker's category.
4. THE eye radius SHALL be a non-decreasing function of the tracker's request count, using the curve in `.kiro/steering/design.md`.
5. THE eyes SHALL NOT overlap (including their hover envelopes), SHALL lie fully inside the viewport, and SHALL stay outside the counter bar's rectangle.
6. WHEN the viewport is resized, THE overlay SHALL lay out the eyes again, deterministically for the same inputs.
7. WHERE more than 60 trackers were seen, THE overlay SHALL show the 60 with the highest counts plus one "others" eye that represents the remainder, and THE counter SHALL still report the true number of trackers and companies.
8. WHEN the user presses Escape (with no label open), clicks "Done", or clicks the toolbar icon again, THE overlay SHALL close, remove its host element, stop its animation loop and sound, and leave the page as it was.
9. WHEN no known tracker contacted the page, THE overlay SHALL show the dimmed room with the message "No known trackers contacted this page." and no eyes.
10. THE overlay SHALL be visible within 150 ms of the click on a page with 60 trackers.
11. IF the page changes to a new document while the overlay is open, THEN THE overlay SHALL be gone (it belongs to the old document) and the next click SHALL open it with the new page's data.

## R4. Eyes feel alive

**User story:** As a person, I want the eyes to look back at me, so that being watched feels real.

1. WHILE the overlay is open and the cursor moves, THE pupils SHALL move toward the cursor, clamped to the ellipse allowed by `.kiro/steering/design.md` so a pupil never leaves its eye.
2. THE eyes SHALL blink at randomized intervals between 3 and 9 seconds, with independent per-eye timing, so that they are not synchronized.
3. WHEN the pointer hovers over an eye, or the eye has keyboard focus, THE eye SHALL widen by about 12% and its pupil SHALL dilate.
4. WHEN the overlay opens, THE eyes SHALL start asleep and SHALL wake gradually with randomized start delays up to 2.5 seconds, as set out in R12.
5. WHILE `document.hidden` is true, THE overlay SHALL pause its animation loop.
6. WHERE `prefers-reduced-motion: reduce` is set, THE overlay SHALL show every eye that is not closed half open from the first frame, after a short fade, and SHALL NOT blink, drift, snap shut, wake or spawn dust.
7. THE animation SHALL use a single `requestAnimationFrame` loop for all eyes.

## R5. Specimen label

**User story:** As a person, I want to click an eye and read who it is and what it does, so that I can decide whether to close it.

1. WHEN the user clicks an eye or presses Enter or Space on a focused eye, THE overlay SHALL show a specimen label next to it containing: company name, category in words with its plain-words sentence, the tracker's domain and its sibling domains seen on this page, and the request count on this page.
2. THE label SHALL list up to 5 other sites (by eTLD+1) where the same company was seen on earlier visits, followed by "+N more" if there are more, taken only from local history.
3. IF there is no such history, THEN THE label SHALL say "Not seen on any other site you have visited since you installed this."
4. THE overlay SHALL render every company name, domain and site string as text and SHALL NOT interpret any of it as markup.
5. THE label SHALL stay inside the viewport and SHALL close on Escape, on a second click on its eye, or when another eye is clicked.
6. WHEN the user clicks the "others" eye, THE label SHALL list the companies in the remainder, with a "Close this eye" action covering all of them.

## R6. Close eyes

**User story:** As a person, I want to close the eyes I do not want, so that they stop watching me.

1. WHEN the user chooses "Close this eye", THE system SHALL add a declarativeNetRequest dynamic rule that blocks requests to that tracker domain (and its subdomains), and THE overlay SHALL animate the eye shut.
2. THE blocking rule SHALL apply only to third-party requests and SHALL NOT block main frame navigation, so that the user can still visit the tracker's own website.
3. WHEN the user chooses "Close them all", THE overlay SHALL close every open eye in a wave that ripples outward from the counter bar (each eye shuts after a delay that grows with its distance from the bar), THE system SHALL block all those trackers, and THEN THE room SHALL darken a further step and the sound SHALL fade out.
4. THE system SHALL keep each rule's id stable for its domain: blocking the same domain twice SHALL NOT create a second rule, and different domains SHALL NOT share an id.
5. THE system SHALL persist blocked trackers across browser restarts, and SHALL NOT lose or duplicate rules when the service worker restarts.
6. IF adding a rule fails (for example a rule limit), THEN THE overlay SHALL leave the eye open and tell the user "This eye could not be closed." and the existing rules SHALL remain unchanged.
7. WHEN the user chooses "Open again" for a company or tracker in the popup or settings page, THE system SHALL remove its rules.
8. WHILE a tracker is closed, THE overlay SHALL show its eye as a closed seam, and THE label SHALL say "This eye is closed."
9. WHEN an eye is closed or reopened, THE counter SHALL update to the matching state text.
10. THE system SHALL tell the user, in the README and settings page, that closing a tracker can occasionally break a site, and that it can be reopened.

## R7. Ambient sound

**User story:** As a person who wants the full atmosphere, I want an optional low sound, so that the room feels present.

1. THE sound SHALL be off by default.
2. WHEN the user turns sound on in the overlay bar, THE system SHALL persist that choice in `chrome.storage.local` and start the sound in that same gesture.
3. THE sound SHALL be generated only with WebAudio (oscillators and a noise buffer made at runtime). THE extension SHALL include no audio files.
4. WHILE sound is on, THE system SHALL play a low hum and, when an eye wakes on its own, a short faint breath-like noise burst (at most one per 1.2 s), and at the moment of stillness (R12.4) one soft creak instead of a burst per eye, with master gain not above 0.08.
5. WHEN the overlay closes or the last eye closes, THE sound SHALL fade out within 1.5 seconds and all audio nodes SHALL be released.
6. IF the AudioContext cannot start or is suspended, THEN THE overlay SHALL stay silent without errors and retry on the next user gesture.

## R8. Popup fallback and settings

**User story:** As a person on a page where the overlay cannot run, I still want to see who is watching, and manage what I closed.

1. IF the overlay cannot be injected into the active tab (for example chrome:// pages or the Chrome Web Store), THEN THE service worker SHALL attach the popup to that tab and open it.
2. THE popup SHALL show a dark card listing the companies watching the tab with category in words, tracker count and request count, sorted by request count descending.
3. IF the popup is opened on a page with no known trackers, THEN it SHALL say "No known trackers contacted this page."
4. THE popup and settings page SHALL list closed trackers grouped by company, with an "Open again" control for each.
5. THE settings page SHALL have a sound toggle and a "Forget everything we remember" control that deletes the visit history only.
6. THE settings page SHALL show the dataset credit line and the license of the dataset.
7. THE popup SHALL render strings as text and follow `.kiro/steering/design.md`.

## R9. Privacy and security

**User story:** As a privacy-minded person, I want certainty that this tool does not watch me itself.

1. THE extension SHALL make no network requests of its own, and SHALL include no analytics, telemetry, remote code, remote fonts or remote images.
2. THE system SHALL store visit history only in `chrome.storage.local` as a map from company to a list of site eTLD+1 values, capped at 20 sites per company and 500 companies, and SHALL NOT store full URLs, paths, titles or query strings.
3. THE system SHALL NOT record history for incognito tabs.
4. WHEN the user chooses "Forget everything we remember", THE system SHALL delete all history.
5. THE manifest SHALL request only: permissions `webRequest`, `declarativeNetRequest`, `storage`, `scripting`; host permission `<all_urls>`; and SHALL NOT declare `webRequestBlocking`, `tabs`, `activeTab`, `webNavigation`, `history`, `cookies` or `default_popup`. Each permission SHALL be justified in the README.
6. THE source SHALL NOT contain `eval`, `new Function`, `innerHTML`, `fetch(`, `XMLHttpRequest`, `WebSocket`, `sendBeacon`, or an `http(s)://` URL outside comments, enforced by an automated test.
7. THE content script and service worker SHALL accept messages only from the extension itself (`sender.id` equals the extension id), and SHALL validate message shapes.
8. THE page's own scripts SHALL have no way to read the overlay's DOM or to send messages that the service worker will accept.

## R10. Dataset

**User story:** As a maintainer and a judge, I want to know where the data comes from and that I may use it.

1. THE system SHALL bundle `src/data/trackers.snapshot.json`, generated only by `scripts/build-trackers.mjs` from the DuckDuckGo Tracker Blocklist (`tds.json`) as built from Tracker Radar.
2. THE snapshot SHALL contain for each tracker domain: owner, category (one of the five defined here) and fingerprinting score, and the upstream build identifier, and SHALL NOT contain per-run timestamps.
3. WHEN the build script runs twice on the same upstream file, THE output SHALL be byte-identical.
4. THE build script SHALL map upstream categories to the five categories by this precedence: replay, social, analytics, advertising, other. Replay is "Session Replay" or fingerprinting score 3 with no advertising or analytics category. Social is any category starting with "Social". Analytics is "Analytics", "Third-Party Analytics Marketing" or "Audience Measurement". Advertising is "Advertising", "Action Pixels", "Ad Motivated Tracking" or "Ad Fraud". Everything else is other.
5. THE system SHALL bundle `src/data/psl.snapshot.json`, a trimmed copy of the ICANN section of the Public Suffix List, generated by the same script.
6. THE repository SHALL contain `src/data/ATTRIBUTION.md` naming DuckDuckGo and the Public Suffix List, their licenses (CC BY-NC-SA 4.0, MPL-2.0), the source URLs and what was changed, and the README SHALL repeat this and state that the code is MIT while the data keeps its own license, and that the data license is non-commercial.
7. THE repository SHALL contain an MIT `LICENSE` file at its root.

## R11. Quality and delivery

1. THE `src/core` modules SHALL have unit tests and property-based tests (fast-check) covering the properties listed in `design.md`.
2. WHEN `npm test` runs, all tests SHALL pass without network access.
3. THE `npm run build` command SHALL produce a `dist/` folder that loads in Chrome via "Load unpacked" with no manifest errors.
4. THE total bundled JavaScript SHALL be under 150 KB, and each data snapshot under 100 KB. The two snapshots are inlined into the service worker bundle so no file has to be fetched at run time; their bytes are counted against their own 100 KB budgets and not against the 150 KB of code.
5. THE repository SHALL include a README with install steps, permission justifications, privacy statement, attribution, and a "what this is not" note; `docs/QA.md` with a manual checklist; `docs/DEMO.md` with the demo video script; and `docs/KIRO_USAGE.md` describing how specs, steering, hooks and property-based tests were used.
6. EVERY file in the repository SHALL be written in English.
7. THE overlay SHALL meet the accessibility rules in `.kiro/steering/design.md` (focusable eyes with labels, live counter, keyboard-only operation, contrast).

## R12. The room sleeps and watches from the edge

**User story:** As a person, I want the eyes to notice me and pretend they were not looking, so that being watched feels unsettling without a wall of open eyes.

Terms: an eye is **asleep** when its lids are shut and **awake** when they are open. A sleeping eye is not a **closed** eye: only a blocked tracker is closed. Numbers are in `.kiro/steering/design.md` ("Haunting").

1. WHEN the overlay opens, THE system SHALL draw every eye that is not closed asleep, as a thin curved lash line with a few short lashes and without sclera, iris, veins or bloom. A closed eye SHALL stay a bare seam without lashes.
2. WHILE the cursor is more than 260 px from an asleep eye's edge and fewer than 28% of the eyes (at least one) are awake, THE eye SHALL wake after its own seeded delay and open slowly at its own seeded speed, and its pupil SHALL follow the cursor.
3. WHEN the cursor comes within 220 px of an awake eye's edge, THE eye SHALL snap shut in about 140 ms. Between 220 and 260 px THE eye SHALL keep its state.
4. WHEN the cursor has not moved for 2 seconds, THE system SHALL wake every eye that is not closed together (each with at most 300 ms of seeded jitter), SHALL turn them to the cursor, and, WHERE sound is on, SHALL play one soft creak.
5. WHEN the cursor moves again after the stillness, THE eyes within 220 px SHALL snap shut at once, THE eyes beyond the density limit SHALL close slowly within 2.5 s (the ones farthest from the cursor keep watching), and the peripheral rules SHALL apply again.
6. OUTSIDE the stillness moment, THE number of awake eyes SHALL NOT exceed 28% of the eyes (at least one), measured once the transitions of R12.5 are over. An awake eye SHALL fall asleep again after its own attention span and rest before it may wake again.
7. WHEN the user clicks or presses Enter on an asleep eye, THE eye SHALL be pried open reluctantly (twitchy, not fully, bloodshot) and THE specimen label SHALL open when the prying ends. WHILE the label is open THE eye SHALL stay open and the nearby-cursor rule SHALL NOT shut it.
8. THE system SHALL keep every eye reachable by keyboard, asleep or awake, with the same accessible name, and focusing an asleep eye SHALL part it so the focus ring surrounds an eye. A sleeping eye SHALL NOT be described as closed in its accessible name.
9. WHERE `prefers-reduced-motion: reduce` is set, THE eyes SHALL be half open and static, with no waking, snapping, stillness opening, flinch or prying, and THE label SHALL open at once.
10. THE behaviour SHALL run in the one existing `requestAnimationFrame` loop with no per-eye timers, SHALL animate only transforms, opacity and lid paths, and SHALL cost less per frame than eyes that are all open (sleeping eyes draw almost nothing).
11. WHILE an eye is held open by its label, THE stillness of R12.4 SHALL NOT start, and its 2 s SHALL count from the moment the label closes.
12. WHILE the cursor position is unknown, THE system SHALL use the idle drift; WHILE it is known, THE eyes SHALL NOT drift and SHALL keep looking at it.
