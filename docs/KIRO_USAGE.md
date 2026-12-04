# How Kiro was used

This extension was built with Kiro in four layers: steering files that set the rules, a spec that turned them into tasks, a custom agent that did the work task by task, and hooks that run the checks. This file says what each layer did in this repository and where it fell short. Commit hashes are from `git log`.

In numbers: 12 requirements with 95 acceptance criteria, 22 named properties, 33 tasks and 77 sub-tasks (28 tasks and 73 sub-tasks ticked), about 86 commits, 795 tests, of which 11 files are property-based (fast-check, 100 to 500 runs each).

## The custom agent

The work was done by `.kiro/agents/builder.json`, a custom agent named `builder`.

**Why it was needed.** The default global agent had no file tools. It could talk about the project but could not create or edit a file, run `npm test` and read the result, or make a commit. A builder that cannot write files cannot work through a task list, so a workspace agent was the first thing added.

**What it contains.** The prompt is three sentences: follow `.kiro/steering/*` and the spec, work task by task from `tasks.md`, tick each checkbox when its tests pass, keep commits small, write everything in English. It has `"tools": ["@builtin"]` (file read and write, shell, search) and allows them all, so it never stops to ask. The model is set in the file too. It deliberately has no MCP servers and no network tools of its own.

**What that gave.** The agent works through the same loop every time: read the task, write the tests with the code, run the suite, tick the box, commit with a Conventional Commit message. The history shows it: one task or sub-task per commit, and the tick is in the commit that makes its tests pass (for example `ffefbe9`, task 23.1: the audio module, its fake `AudioContext` and the tick in one commit).

## Steering

`.kiro/steering/` holds three files, all `inclusion: always`, so every session starts with them:

- `product.md`: who it is for, what it does, the vocabulary (tracker, company, eye, overlay, specimen label, "close an eye", never "kill"), the tone ("a museum label, not a horror game"), and the privacy promise as a hard rule.
- `design.md`: the visual language to the pixel. The palette with hex values, the eye anatomy layer by layer, motion timings, typography, the specimen label, the counter bar states, the audio recipe, accessibility rules, and an "Avoid" list (pumpkins, bats, drips, emoji, bouncing easing).
- `tech.md`: the stack, the repository layout, the hard constraints (observe only, no `default_popup`, closed shadow root, a pure `src/core/`), the budgets and the testing rules.

What worked: the steering made decisions once. The agent never had to ask whether to use a framework, whether `webRequestBlocking` was allowed, or what the iris of an analytics tracker looks like. The constraints also became tests. "No `fetch(`, `innerHTML` or remote URL in `src/`" is `test/unit/privacy.test.js`; "least privilege" is `scripts/lint-manifest.mjs`.

What did not: the steering is also where a wrong number does the most harm, because everything downstream trusts it. The first design steering set the dim at `brightness(0.55)`, a value chosen on paper. In a browser it left the page too bright. That only showed up when the overlay first ran (see the polish pass).

## The spec

`.kiro/specs/the-walls-have-eyes/` has the usual three files:

- `requirements.md`: R1 to R12, each criterion written as "WHEN ... THE system SHALL ...", so a test can be written straight from it.
- `design.md`: modules, message shapes, the data schema, and section 8, 22 properties P1 to P22 ("for any host and any subdomain of it, `etld1` agrees", "layouts never overlap and never touch the bar").
- `tasks.md`: 33 tasks in phases, each with `_Requirements:_` and `_Properties:_` lines, so each commit can be traced back.

The spec was changed whenever it turned out to be wrong, and the change is its own `docs(spec)` commit before the code that depends on it:

- `99bb7c7`: a flat list of public-suffix rules measured 126 KB against a 100 KB budget. The spec now groups rules by last label (about 65 KB).
- `63fef86`: the two data snapshots are inlined into the service worker (the extension cannot `fetch` its own files), about 150 KB together, so the "150 KB of JavaScript" budget could never hold as written. The spec now says the data is counted on its own. The product owner confirmed this later, and `scripts/check-size.mjs` measures it: code 61 KB of 150 KB, data reported separately.
- `033456c`: the `getTabData` reply shape and the message validation rules were missing from the design. The overlay and popup needed display names, company groups and the blocked list, so the spec defines them before the router is written.
- `af9e4f8` and `9dc4e75`: two properties were corrected. P3 after a counterexample (below), and P18 so that it matches the all-closed counter text, which by design has no company number.
- Late decision: the session category is shown to people as "session recording", with the sentence "records where you move, click and type, like a replay of your visit". The internal id stays `replay`. Spec and steering changed first (`2d2b04c`).

## Property-based tests and what they caught

The core modules (`src/core/`) are pure and take a seeded random generator, so properties are cheap to state. Each property in the design has a test in `test/property/` with at least 200 runs. The rule in `tech.md` is: when a property fails, write the shrunk counterexample as a unit test first, then fix.

Real catches:

- **P3, the public suffix exception (`af9e4f8`, `88079eb`).** The property said any host and any subdomain of it are the same site. fast-check shrank a failure to `kobe.jp` and `a.kobe.jp`. The Public Suffix List has a wildcard rule `*.kobe.jp`, which makes `a.kobe.jp` a public suffix, so it really is a different site from `kobe.jp`. The code was right and the property was wrong. The property now says "provided neither is a public suffix", and the counterexample is a unit test in `test/unit/domain.test.js`.
- **P9, the history cap (`5397202`).** The history keeps at most 500 companies. The first version never dropped a company named in the current visit, so a single visit that named more companies than the cap left the history over the cap. fast-check found it with six owners and a cap of five. The fix inserts owners in reverse so the busiest one is newest, then trims from the oldest, with the counterexample as a unit test.
- **Pupil rounding (`2c8141b`).** Pupil offsets are rounded to a fixed step to avoid updating the DOM for tiny movements. A pupil resting at the edge of its ellipse could be rounded outward and end up outside it. This one was found while wiring the overlay, in a DOM test, not by fast-check. The fix truncates toward zero, and `test/unit/motion.test.js` keeps the case.
- **Audio gain.** The requirement is a master gain of at most 0.08, and the code clamps every value it schedules (`setMaster`, and again at the start of a fade-out). A test checks every scheduled value, including a breath and a fade-out. I cannot point to a failing run for this one: the repository has no commit that fixes an audio gain bug, so it is a guard that was in place from the first audio commit (`ffefbe9`), not a catch.

Found later, by the browser runs and not by the properties:

- The layout was slow at 61 eyes (first call up to 112 ms). A CPU profile showed `Math.hypot` in the overlap test. Replacing it made later calls 4 to 12 ms (`7506fd4`).
- An eye closed during a session kept its old accessible name until the next reload. `scripts/e2e-checks.py` read the attribute from the real page and showed it. Fix and unit test in `98d27f9`.

What the properties cannot see: how things look and feel. The unit, property and DOM tests were all green on the day the overlay first ran in a real browser, and it did not look right.

## Hooks

Three hooks in `.kiro/hooks/`:

- **Run tests when source or tests change.** On saving a file under `src/` or `test/`, run `npm test` and send the last 40 lines to the agent if it fails.
- **Lint `manifest.json`.** On saving the manifest, run `scripts/lint-manifest.mjs` (MV3, the exact permission set, no `default_popup`, no remote URLs).
- **Regenerate the dataset.** On saving `scripts/build-trackers.mjs`, ask the agent to rebuild the snapshots, check that a second run is byte-identical, check both stay under 100 KB, check `ATTRIBUTION.md` still names the licenses, and run the tests. This is an agent action, because it has to read the result and decide.

To be honest about their effect: the builder ran as a non-interactive session, and the repository cannot show whether a hook fired on a given save. What it does show is that `npm test` and `npm run lint:manifest` were run before the commits that changed those files, and that the privacy and manifest checks exist as tests, so they run with every `npm test` whether or not a hook is attached.

## The polish pass, driven by real screenshots

Every test passed, and the first real run of the build in Chromium (`docs/screenshots/before-first-real-run.png`, `before-02-open.png`, on a news front page) still looked wrong, in ways no test would have caught:

- The room was not dark. The page behind the overlay was dimmed to `brightness(0.55)`, so headlines and site chrome stayed sharp and the eyes did not stand out.
- The eyes were near copies of each other: one almond shape, hard black lid bands that read as outlines, and no variation. They were spread evenly over the whole page, middle included, like stickers on a poster.
- Every pupil followed the pointer with the same lerp of 0.12, so the whole crowd turned in unison, and nothing reacted to the pointer coming close.

The fix started with the steering, not the code (`d21a3e8`): a darker room (`brightness(0.22)`, saturation 0.4, a heavy vignette, a layer that covers fixed headers too), eyes drawn without outlines and lit by gradients, a tilt and an almond shape seeded by each tracker id, a lerp per eye between 0.06 and 0.14, nearness that constricts the pupil within 2r of the pointer, a flinch before the label, a close-all wave ordered by distance from the bar, and groups along the edges with a calm middle. Then the task list got a polish phase (task 32) and the agent worked through it: darker room (`2d4e174`), seeded traits with property tests (`32f5b70`), lit individual eyes (`693f377`), flinch and wave (`842a9bf`), clustered layout (`3d1a4be`), and a last fix so labels stay above the bar and the bloom fades with the lids (`2e2becc`). `docs/screenshots/before-*.png` and `after-*.png` are the same ten steps (page, opening, open, looking, near, poke, label, close-all) before and after. `after-02-open.png` and `after-07-label.png` are what the product owner approved.

`scripts/e2e-screenshot.py` is what made that loop possible. It loads `dist/` into Chromium, opens a page, and takes the screenshots, finding the eyes through the closed shadow root with the DevTools protocol. It later grew a fixture mode with an exact number of trackers, which gave the 12, 37 and 61-eye screenshots, the open-time and frame-rate measurements, the network audit and, with `scripts/e2e-checks.py`, 46 headless checks of keyboard use, reduced motion, blocking and resize.

## The haunt redesign: feedback, spec change, implementation

After the polish pass the product owner looked at the screenshots again and said it was "not scary enough, and 153 open eyes at once triggers trypophobia" (the huffpost page reported between 104 and 138 trackers in the runs for this change, and 153 for the product owner; the overlay draws the 60 largest plus an "others" eye, and the counter keeps the true number). Every eye was wide open all the time, so the page read as wallpaper. The diagnosis in the request was the design brief: fear comes from being noticed, not from quantity.

The loop was the same as before, with the spec first:

1. **Steering and spec.** A new "Haunting" section in `.kiro/steering/design.md` set every number (shut eyes with a lash line, wake beyond 260 px, snap shut inside 220 px with hysteresis, 28% awake at most, wake together after 2 s of stillness, prying a shut eye open with a bloodshot tint). Requirement R12 and design section 3.5 followed, with properties P19 to P22, and tasks.md got task 33 with nine sub-tasks. Task 32 was already taken by the polish pass, so the new work is task 33, not 32. The request said "closed", but "closed eye" already means a blocked tracker in the vocabulary, so the steering says asleep and awake and keeps "closed" for blocked eyes.
2. **Pure core first.** `src/core/gaze.js` holds the numbers and the decisions (zone with hysteresis, density cap, which eyes keep watching, the prying curve), with unit and property tests, before any DOM code changed.
3. **Rendering, then motion.** A sleeping eye is a seam with a few hanging lashes and its other layers switched off (`display="none"`), so it is also cheaper to paint. The motion loop stayed one `requestAnimationFrame` with no per-eye timers: wake, rest and attention are timestamps against the loop clock, and a test spies on `setTimeout` to prove it.
4. **Tests found things the first pass missed.** A 90 s simulated run showed 12 open eyes against a cap of 11: a closing eye and a newly waking eye overlapped for a moment, so the cap now counts a closing eye until it is mostly shut. Several of my own tests also failed because a "moving" cursor kept sending the same coordinates, which the loop correctly treats as no movement (browsers repeat the last position after a layout change), so stillness began and woke the room. The helper that jiggles the cursor by a pixel came from that.
5. **A real browser caught one more.** The first run of the new `haunt` step in `scripts/e2e-screenshot.py` on huffpost showed the pried eye and its label in a room where every other eye was open again: the cursor rests while you read a label, which counted as stillness. The fix (reading a label, or poking an eye, is not stillness) went into the steering, the spec and a unit test first, then the code, and the screenshots were retaken.

The result is in `docs/screenshots/haunt-*.png` and `haunt-sequence.webm`: the eyes around the cursor are shut, the ones at the edge watch, a still cursor wakes the room, and a click pries open a shut eye. The frame rate also went up a little in the same software renderer (11 fps against 5 to 9 with 61 eyes), because most eyes are now idle and not redrawn.

## What Kiro did not do for this project

- It did not replace looking. The screenshots were read by the agent and then by the product owner, and the frame rate, the sound and the real toolbar click are still open (`docs/QA.md`, "Still pending").
- It did not prevent a wrong spec. Three budget and shape problems (suffix list, data budget, reply format) were found by building, and the spec was corrected after the fact.
- The agent stays only as good as the numbers in the steering. The "calm middle" is a score penalty, not a hard rule, and with 60 eyes about one in seven sits in it. That is written under "Known limits" in the README.
