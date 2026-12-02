# Demo video script

Length: 2:30. Voice-over and screen capture only. No music, no sound effects. The only other sound is the extension's own hum, and only if you choose to use it (see "Sound" below).

Tone of the voice: quiet, unhurried, a little sad. A museum guide, not a trailer. About 115 words a minute, slower than a news read. Never say "spy", "creepy" or "danger", and never say a tracker is malicious: the list says what a tracker does, not what it intends.

## Before recording

- Chrome 127 or newer, a clean profile with only this extension, `dist/` loaded unpacked (`npm run build`).
- Window 1440 x 900, bookmarks bar hidden, no other tabs visible, pointer visible, no notifications.
- Pick a real news front page with many trackers (the test screenshots used huffpost.com). Load it once, scroll a little, and wait 10 s so the trackers have contacted the tab.
- On the day, read the numbers off the counter and put them in the lines marked `[N]`, `[C]` and `[company]`. They change from day to day, so they are not fixed in this script.
- Keep "Sound: off" unless you use the optional sound shot.
- Clear the closed list first (settings page, "Open again") so the close shots start clean.
- Do a dry run of segments 3 to 6 and choose an eye that sits clear of the bar and has a company name people know.

## Script

Times are cumulative. The word count is the length of the voice-over in the segment.

| # | Time | Shot | Voice-over |
|---|---|---|---|
| 1 | 0:00 to 0:14 (29 words) | A normal news page in daylight. Slow scroll, a headline, an ad, a video. The pointer rests on a link. | "You are reading the news. You feel alone with the page. You are not. Pages like this often call out to dozens of other companies. You cannot see them." |
| 2 | 0:14 to 0:32 (34 words) | Click the toolbar icon. The page dims into a dark room, the vignette closes in, then the eyes open one after another, the large ones last. Hold on the full scene for two seconds. The counter reads `[N] eyes on this page · [C] companies`. | "This is The Walls Have Eyes. One click, and the page goes dark. Every company that has contacted this page opens an eye. [N] eyes, from [C] companies, on a page about the news." |
| 3 | 0:32 to 0:55 (45 words) | Move the pointer slowly across the room. The pupils follow, a beat apart. A blink here and there, never together. Close-up on a large rust eye and a small violet slit eye. Pointer hovers on one: it widens. | "A big eye made many requests. A small one made a few. The colour tells you what it does: rust for advertising, gold for analytics, violet for companies that record what you do on the page, green for social networks. The pupils follow your pointer." |
| 4 | 0:55 to 1:20 (46 words) | Click the large eye. It flinches, then the specimen label fades in beside it. Slow push-in on the label: company, kind in small caps, the plain sentence in italic, the domain, "Requests on this page", "Also watching you at" with a few site names. | "Click one, and it tells you who it is. [company]. Its kind. What it does, in plain words. The domain it uses, and how often it called on this page. And the other sites where the same company was watching you, remembered only on this computer." |
| 5 | 1:20 to 1:40 (37 words) | Press "Close this eye". The lids squeeze shut, a faint wisp of dust, the eye settles to a thin seam. The counter drops by one. Cut to a reload of the page with DevTools Network open and the tracker's requests marked blocked. | "Close this eye, and it stays closed. The browser stops those requests, on this page and every other. If a site ever misbehaves, you can open the eye again from the settings. It only takes a click." |
| 6 | 1:40 to 1:55 (30 words) | Press "Close them all". The eyes shut in a wave from the bar outward. The room darkens one more step. The counter reads `All [N] eyes are closed.` Hold for three quiet seconds. | "Or close them all. The eyes shut, one after another, and the room goes quiet. All [N] eyes are closed. The page is still there, and it is yours again." |
| 7 | 1:55 to 2:05 (16 words) | Open `chrome://extensions`, click the icon. The dark popup opens with the list of companies, or "No known trackers contacted this page." | "Where an extension may not draw, as here, the same list opens as a quiet popup." |
| 8 | 2:05 to 2:20 (31 words) | Split between the repository: `.kiro/steering/`, the spec with `tasks.md` ticked, a green test run, then `docs/screenshots/before-02-open.png` next to `after-02-open.png`. | "Built with Kiro: steering files, a spec, and property tests that found real bugs. The first browser run showed the room was too bright, so we went back and darkened it." |
| 9 | 2:20 to 2:30 (19 words) | The settings page: "Forget everything we remember", then the dataset credit line. End card on the closed room: title, "Nothing leaves your browser." | "Nothing leaves your browser. No server, no analytics, no account. Tracker data from DuckDuckGo's Tracker Radar. Code under MIT." |

Total voice-over: 287 words in 150 seconds (about 115 words a minute), which leaves room for the pauses the shots need.

## Shot notes

1. **Opening.** Record the dimming in one take. The 900 ms fade and the staggered eyes are the shot. Do not speed it up. Start the voice line "This is The Walls Have Eyes" as the first eye opens.
2. **Pupils and blinking.** Use a slow, even pointer path. Hold still for 3 s once, so the idle drift shows. Cut away before any blink looks synchronized by chance.
3. **The label.** Zoom in post, not in the browser, so the 15 px text stays sharp. Leave the label up long enough to read the first two lines.
4. **Closing one eye.** Show the Network tab filtered to the closed tracker's domain, with `net::ERR_BLOCKED_BY_CLIENT` visible, for two seconds. Do not show unrelated requests.
5. **Close all.** The wave takes up to 3.6 s. Keep the whole wave and the darkening, then three seconds of the closed room before the next cut.
6. **Popup.** If `openPopup()` is refused, the badge shows and the next click opens the popup. Record the click that works.
7. **Kiro.** Keep this segment on real files and real output. Show the test count that `npm test` prints on the day, not a number from this script.
8. **Closing frame.** The closed room, the counter text, nothing moving.

## Sound

The only audio is the voice-over. The extension has its own ambient hum (off by default). It is part of the product, not music, so it may be used for one shot: switch "Sound: on" before segment 6 and let the hum run under the close-all wave and its fade-out. Do this only after the by-ear check in `docs/QA.md` ("Sound by ear") has passed, and keep the voice-over level above it.

## Do not show or say

- Do not show personal tabs, accounts or the history of the browser.
- Do not claim a company is doing something wrong. Say what the list says it does.
- Do not say "blocks all tracking". It closes the trackers you choose, one domain at a time, and only the trackers on the list.
- Do not show or promise a frame rate. The frame rate with many eyes has not been confirmed on a GPU (see `docs/QA.md`, task 26.3). Record on a machine with a GPU, and check that the scene runs smoothly before the final take.

## Submission

Upload the video before the submission deadline, **Dec 4 2026, 2:00 PM PT**, and leave a day of margin for the upload and for any retake.
