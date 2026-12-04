# The Walls Have Eyes

A Chrome extension that makes the trackers on a web page visible. Click the toolbar icon and the page dims into a dark room. There is one eye for every third-party tracker that has contacted the tab. They start asleep. Big eyes made many requests, small eyes made few. Click an eye to read, in plain words, who it belongs to and what it does. Close the ones you do not want.

![The overlay on a news site: eyes of different sizes and colors gathered along the edges of a dimmed page, a counter bar at the bottom.](docs/screenshots/after-02-open.png)

Made for Kiroween 2026, category "Costume Contest". The spooky design carries the function: the trackers were always there, now you can see them.

Nothing leaves your browser. There is no server, no analytics and no telemetry. See [Privacy](#privacy).

## Install

You need Chrome 127 or newer and Node 20 or newer.

```
npm install
npm run build
```

Then open `chrome://extensions`, switch on "Developer mode", choose "Load unpacked" and select the `dist/` folder.

## How to use

1. Open any web page and click the icon in the toolbar. The page dims and the eyes open, one after another.
2. Move the pointer. The eyes around it stay shut. The ones at the edge of your vision slowly open and watch you, and a quarter of the room at most is awake at a time. Hold still for two seconds and every eye opens and turns to you. Move again and the nearby ones snap shut. Pupils follow the pointer and eyes blink at random, out of step with each other.
3. Click an eye (or focus it with Tab and press Enter). A shut eye is pried open, reluctantly and bloodshot, and a specimen label opens: the company, the domains involved, what the tracker does in plain words, how many requests it made on this page, and which other sites you visited where the same company was watching.
4. "Close this eye" blocks that tracker's domain from then on. "Close them all" shuts every eye in a wave, and the room goes darker and quiet.
5. "Sound: off" switches on a low ambient hum with a soft breath for an eye that wakes at the edge, and one creak when the whole room opens. It is off by default.
6. "Manage" opens the settings page, where you can open eyes again and erase the history. Escape closes the label first, then the overlay. "Done" closes the overlay.

The counter reads, for example, `37 eyes on this page · 12 companies`. An eye is one tracker (one third-party domain from the bundled list). A company can own several eyes.

On pages where an extension cannot draw (`chrome://` pages, the Chrome Web Store), the icon opens a dark popup that lists the companies watching instead.

The overlay shows the trackers that had contacted the tab when you opened it. Close it and open it again to refresh.

### Closing an eye can break a page

A closed tracker is blocked on every site, until you open it again. Most pages work without their trackers. Now and then one does not: a video that will not start, a login that waits for something. If that happens, open "Manage" and press "Open again" next to the company, then reload the page. Closing never blocks the tracker's own website: you can still visit it.

## What the colors and shapes mean

| Kind | Iris | Pupil | What it does, in the words of the label |
|---|---|---|---|
| advertising | rust | round | builds an advertising profile of you |
| analytics | tarnished gold | round | counts and studies visitors to this site |
| session recording | violet | vertical slit | records where you move, click and type, like a replay of your visit |
| social | verdigris | horizontal oval | connects this page to a social network |
| other | ash | small, round | its purpose is not listed |

Color is never the only signal: the pupil and the iris pattern differ too, and the label always names the kind in words. The label says what the list records about a tracker, not what its owner intends. When the list does not say, the label says so.

Pages with more than 60 trackers show 60 eyes and one extra ash-colored eye, with a faint second lid line, for all the rest.

## Permissions

Each permission is there for one reason.

| Permission | Why |
|---|---|
| `webRequest` | To observe which hosts a tab contacts, so each tracker can be counted. The extension only observes. It never declares `webRequestBlocking` and never changes a request. |
| `declarativeNetRequest` | To block a tracker, only when you press "Close this eye" or "Close them all". The rules are dynamic, apply to third-party requests only, and never block the page you are visiting or the tracker's own website. |
| `storage` | To keep per-tab counts while the service worker sleeps (`storage.session`), and to keep the closed trackers, your settings and the local visit history (`storage.local`). |
| `scripting` | To draw the overlay into the page when you click the icon. There is no content script running on pages that you did not ask about. |
| host access `<all_urls>` | `webRequest` needs host access to see requests from any site you browse, from the moment a page starts loading, which `activeTab` would not allow. The same access lets the overlay be injected into any ordinary page. |

Not requested: `tabs`, `activeTab`, `webNavigation`, `history`, `cookies`, `webRequestBlocking`. The manifest has no `default_popup` and keeps Chrome's default content security policy. `npm run lint:manifest` checks all of this.

## Privacy

- The extension makes no network requests of its own. There is no analytics, no telemetry, no remote code, no remote font or image. A headless run that opened the overlay, closed eyes, and used the popup and settings pages recorded no request started by the extension (details in [docs/QA.md](docs/QA.md)).
- The only thing remembered is a list that powers "Also watching you at": for each company, up to 20 site names (the registrable domain, such as `example.com`), for up to 500 companies. No full addresses, paths, titles or query strings. It lives in `chrome.storage.local` on your machine.
- Nothing is recorded for incognito tabs.
- "Forget everything we remember" on the settings page erases that list. It does not touch your closed trackers or settings.
- The overlay lives in a closed shadow root. Scripts of the page cannot read it, and the extension only accepts messages from itself.
- Everything that comes from the list or from host names is inserted as text, never as markup. The source contains no `eval`, `innerHTML` or remote URL, and an automated test fails if one appears.

## What this is not

- Not a complete ad blocker. It blocks only the trackers you close, one domain at a time.
- Not a request log. For every request of a page, use the Network panel of DevTools.
- Not a list editor and not a subscription to filter lists. For that, use [uBlock Origin](https://github.com/gorhill/uBlock).
- Not a verdict. A tracker on the list is not a proof of bad intent, and a tracker that is not on the list is not a proof of good intent.

## Data

The list of trackers is a trimmed copy of DuckDuckGo's Tracker Radar blocklist: 1001 tracker domains owned by 761 companies. The suffix list used to tell third parties from first parties is a trimmed copy of the Public Suffix List. Both are generated by `scripts/build-trackers.mjs`, never edited by hand, and kept in `src/data/`.

- Tracker data: DuckDuckGo Tracker Blocklist, **CC BY-NC-SA 4.0**. This license is **non-commercial**, so this extension is free, has no ads and is not for sale, and anyone who wants to use the data commercially needs their own license.
- Suffix data: Public Suffix List, **MPL-2.0**.
- Changes made, the sources and the build identifiers are in [src/data/ATTRIBUTION.md](src/data/ATTRIBUTION.md). This project is not affiliated with or endorsed by DuckDuckGo. This is not legal advice.

Of the 1001 trackers, 567 carry no purpose in the list, so their label says "Its purpose is not listed."

## Known limits

- **Only listed trackers get an eye.** A tracker that is not on the bundled list is invisible here. First-party tracking (a site watching you with its own code) is out of scope.
- **The eyes do not update while the overlay is open.** Reopen it to refresh.
- **The frame rate with many eyes has not been confirmed on a GPU.** In headless Chromium with software rendering, 61 eyes ran at 5 to 9 frames per second. The cost is painting, not JavaScript. A person with a GPU still has to check this ([docs/QA.md](docs/QA.md), task 26.3).
- **With around 60 eyes the middle of the page is no longer calm.** About one eye in seven sits in the central area that is kept free when there are fewer.
- **Checked by a script, not yet by a person:** how the pointer and keyboard feel, how the sound sounds, the real toolbar click on `chrome://` pages, and incognito with "Allow in Incognito" switched on. The list of what was run and what is still open is in [docs/QA.md](docs/QA.md).
- **Chrome only**, version 127 or newer. Pages in Chrome's PDF viewer open the overlay, but a PDF contacts no trackers, so it shows the empty state.
- Extensions do not run in incognito windows unless you allow it. When you do, nothing is added to the history there.

## Development

```
npm test                 # unit, property and DOM tests (Vitest, fast-check, jsdom)
npm run build            # bundle into dist/
npm run lint:manifest    # MV3 and least-privilege checks
npm run check:size       # bundled code under 150 KB, each data file under 100 KB
npm run build:data       # regenerate src/data/*.snapshot.json (needs network)
npm run icons            # redraw icons/ (zlib only)
```

The bundled code is about 61 KB. The two data files add about 133 KB to the service worker bundle and are reported separately.

Browser checks run headless against a local page with an exact number of trackers (nothing but 127.0.0.1 resolves):

```
python3 scripts/e2e-checks.py
python3 scripts/e2e-screenshot.py --trackers 37 --prefix eyes-37 --minimal --steps ''
```

They need Python Playwright and a Chromium that accepts `--load-extension`.

The project was built with Kiro, from steering files and a spec. See [docs/KIRO_USAGE.md](docs/KIRO_USAGE.md). The demo script is in [docs/DEMO.md](docs/DEMO.md).

## License

The code is MIT, see [LICENSE](LICENSE). The tracker and suffix data in `src/data/` keep their own licenses (CC BY-NC-SA 4.0 and MPL-2.0), described above. See [src/data/ATTRIBUTION.md](src/data/ATTRIBUTION.md).
