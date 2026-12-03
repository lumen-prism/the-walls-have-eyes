---
inclusion: always
---

# Product: The Walls Have Eyes

A Chrome extension (Manifest V3) that makes invisible third-party web trackers visible, as eyes that open on the walls of the page you are reading.

Kiroween 2026 entry, category "Costume Contest": a haunting but polished interface whose spooky design carries the app's function.

## Who it is for

- **Everyday people** who suspect they are being followed online but cannot see by whom. This is the primary user. Nothing in the UI may require knowing what a "pixel" or "fingerprint" is.
- **Privacy-curious people** who want a quick, understandable answer to "who is watching me on this page?" and a one-click way to stop it.
- **Not for** people who need full request logs, filter-list authoring or a complete ad blocker. Point them to DevTools or uBlock Origin. Say so in the README.

## What it does

1. The user clicks the toolbar icon on any page. The page dims into a vignette and one eye opens per third-party tracker that has contacted this tab.
2. Eye size reflects request count. Iris color and pupil shape reflect the kind of tracker: advertising, analytics, session recording (including fingerprinting), social, other. The internal id of the session category stays `replay`.
3. The room sleeps: eyes start with their lids shut. Eyes near the cursor stay shut, eyes at the edge of your vision slowly open and stare at the cursor, and if the cursor stops for about two seconds every eye opens and looks at it. Pupils follow the cursor, eyes blink at random, out of sync, and hovering an eye makes it widen.
4. Clicking an eye (usually a shut one: it is pried open, reluctantly and bloodshot) opens a "specimen label": company, domains, what it does in plain words, requests on this page, and other sites where the same company watched the user (kept locally).
5. "Close this eye" blocks that tracker domain from then on. "Close them all" shuts every eye in turn and the room goes dark and quiet.
6. A counter reads like "37 eyes on this page · 12 companies".
7. Optional ambient sound made with WebAudio. Off by default.
8. Where the overlay cannot run (chrome:// pages, the Web Store), a dark popup lists the companies watching.

## Vocabulary (use these terms everywhere: code, UI, docs)

- **Tracker**: one third-party domain listed in the bundled dataset. Each tracker is one **eye**.
- **Company**: the owner of one or more trackers (for example Google LLC). The counter reports eyes and companies separately.
- **Overlay**: the dimmed scene with the eyes. **Specimen label**: the card opened by clicking an eye.
- **Close an eye**: block that tracker domain. Do not say "kill", "destroy" or "ban".
- **Asleep** and **awake**: whether an eye's lids are shut or open right now. Every eye starts asleep. This is only how the eye looks. Only a blocked eye is **closed**, and the UI never calls a sleeping eye closed.

## Tone

- Quiet, literate, a little sad. The voice of a museum label, not a horror game.
- Plain words: "records where you move, click and type, like a replay of your visit", never "behavioral telemetry".
- Honest and exact. Counts are real counts. Never exaggerate danger, never shame the user, never claim a tracker is malicious. The dataset says what a tracker does, not what it intends.
- When the dataset does not say what a tracker does, say so: "Its purpose is not listed."
- Eerie but beautiful: dreamcore, gothic etching. No jump scares, no gore, no pumpkins, bats, cartoon ghosts or blood.

## Privacy promise (a feature, and a hard rule)

Nothing leaves the browser. No analytics, no telemetry, no server, no remote code, no remote fonts or images. The visit history that powers "also watched you at" lives in `chrome.storage.local`, is never recorded in incognito, and can be erased from the settings page.

## Out of scope

Cookie-banner handling, account sync, other browsers, full request logging, filter-list subscriptions, first-party trackers, live updates of eyes while the overlay is open (reopen to refresh), and any monetization.
