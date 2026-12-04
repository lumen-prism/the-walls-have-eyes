#!/usr/bin/env python3
"""Real-browser check of the overlay (task 19.3).

Loads dist/ as an unpacked extension in Chromium, opens a site, lets trackers load, opens the
overlay and takes screenshots: the room, the cursor looking around, a cursor near an eye, a
poke, the label and the close-all wave.

Needs Python Playwright and a Chromium that accepts --load-extension (branded Chrome refuses it).
Run `npm run build` first.

  python3 scripts/e2e-screenshot.py --url https://www.huffpost.com/ --prefix after

Exact scenes (tasks 19.3, 26.1, 28.1). With --trackers N the script serves a small local news-like
page that requests N distinct tracker domains from the bundled dataset (a mix of the five
categories, uneven request counts) and blocks all name resolution except 127.0.0.1, so nothing
leaves the machine and the counts are exact: N trackers give N eyes, or 60 eyes plus the
"others" eye from 61 trackers on.

  python3 scripts/e2e-screenshot.py --trackers 37 --prefix eyes-37 --minimal --steps ''
  python3 scripts/e2e-screenshot.py --trackers 70 --prefix perf --steps measure

The `audit` step (task 27) records Chromium's net-log while the extension is used (open the overlay,
close an eye, close all, open the popup and settings pages, toggle sound, forget history) and then
lists every request that did not come from the page itself. The extension must make none:

  python3 scripts/e2e-screenshot.py --trackers 20 --minimal --steps poke,label,closeall,audit

The `haunt` step (task 33.8) shows the sleeping room. It moves the mouse around the middle of the page,
then holds it still, then moves again, then clicks a shut eye, and saves `<prefix>-01-moving.png`,
`<prefix>-02-still.png`, `<prefix>-03-pried-label.png` (and a frame from the prying). With `--video PATH`
the whole run is recorded to a .webm. Headless software rendering is slow, so the waits are generous:

  python3 scripts/e2e-screenshot.py --prefix haunt --steps haunt --video docs/screenshots/haunt-sequence.webm

The `measure` step prints the time from the toolbar-click path to the first frame with the
overlay in the page, and the frame rate with the overlay open, next to a baseline without it.
Headless Chromium paints in software, so the frame rates are a pessimistic bound.

Screenshots go to docs/screenshots/<prefix>-<step>.png. The browser profile is a temporary
directory that is removed at the end. Nothing is sent anywhere by the extension; the page
itself is the only thing that uses the network.
"""
import argparse
import asyncio
import functools
import http.server
import json
import math
import os
import re
import shutil
import tempfile
import threading

from playwright.async_api import async_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DEFAULT_CHROMIUM = os.path.expanduser('~/.cache/ms-playwright/chromium-1217/chrome-linux64/chrome')


def parse_args():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('--url', default='https://www.huffpost.com/')
    p.add_argument('--prefix', default='shot', help='file name prefix')
    p.add_argument('--out', default=os.path.join(ROOT, 'docs', 'screenshots'))
    p.add_argument('--dist', default=os.path.join(ROOT, 'dist'))
    p.add_argument('--chromium', default=DEFAULT_CHROMIUM)
    p.add_argument('--width', type=int, default=1440)
    p.add_argument('--height', type=int, default=900)
    p.add_argument('--settle', type=int, default=9000, help='ms to let the page load its trackers')
    p.add_argument('--steps', default='open,look,near,poke,label,closeall',
                   help='comma list of: open look near poke label closeall measure audit haunt')
    p.add_argument('--video', default='', help='with the haunt step: save a recording of the run to this .webm path')
    p.add_argument('--trackers', type=int, default=0,
                   help='serve a local page with exactly this many tracker domains instead of --url (offline)')
    p.add_argument('--minimal', action='store_true',
                   help='skip the page and opening shots and save the open scene as <prefix>.png')
    return p.parse_args()


CATEGORY_PATTERN = ['advertising', 'advertising', 'analytics', 'replay', 'advertising', 'analytics', 'social', 'other',
                    'advertising', 'analytics', 'replay', 'social']


def pick_trackers(n):
    """n distinct listed domains with a mix of categories, chosen deterministically from the snapshot."""
    with open(os.path.join(ROOT, 'src', 'data', 'trackers.snapshot.json'), encoding='utf-8') as f:
        trackers = json.load(f)['trackers']
    by_category = {}
    for domain in sorted(trackers):
        by_category.setdefault(trackers[domain][1], []).append(domain)
    cursors = {c: 0 for c in by_category}
    chosen = []
    i = 0
    while len(chosen) < n:
        category = CATEGORY_PATTERN[i % len(CATEGORY_PATTERN)]
        i += 1
        pool = by_category[category]
        # A stride spreads the picks over the sorted list, so they come from many owners.
        domain = pool[(cursors[category] * 13 + 3) % len(pool)]
        cursors[category] += 1
        if domain not in chosen:
            chosen.append(domain)
    return chosen


def fixture_page(domains, theme='light'):
    """A news-like page whose images request the given tracker domains, a different number of times each."""
    images = []
    for i, domain in enumerate(domains):
        count = max(1, int(70 / (i + 1) ** 0.85)) + (i * 5) % 4
        images.extend(f'<img src="https://{domain}/p{k}.gif" width="1" height="1" alt="">' for k in range(count))
    paragraphs = ''.join(
        '<p>The council met on Tuesday evening to discuss the new tram line. Residents spoke for and against, '
        'and the vote was put off until the spring. A final report is expected before the end of the year.</p>'
        for _ in range(14))
    ground, ink, bar = ('#14131a', '#d8d4cc', '#1c1b24') if theme == 'dark' else ('#f4f1ea', '#222', '#fff')
    return f"""<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Local news fixture</title>
<link rel="stylesheet" href="/page.css">
</head><body style="background:{ground};color:{ink}"><header style="background:{bar}">The Evening Ledger</header><main><h1>Tram line vote put off until spring</h1>{paragraphs}</main>
{''.join(images)}</body></html>"""


FIXTURE_CSS = """body{margin:0;font:18px/1.55 Georgia,serif}
header{position:sticky;top:0;border-bottom:1px solid #ccc;padding:14px 24px;font-weight:bold}
main{max-width:680px;margin:0 auto;padding:24px}h1{font-size:34px;line-height:1.15}img{position:absolute;left:-9px}"""

MINI_PDF = b"""%PDF-1.1
1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj
2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj
3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 200]>>endobj
trailer<</Root 1 0 R>>
%%EOF
"""


def serve_fixture(domains, csp=None, theme='light', layout='page'):
    """Serves the fixture on 127.0.0.1 in a thread. Returns (server, url, temp_dir).

    csp:    a Content-Security-Policy header to send with every file (for the strict-CSP check).
    theme:  'light' or 'dark' page colors.
    layout: 'page' (one article), 'frameset' (two frames, trackers in both) or 'pdf' (a tiny PDF).
    """
    directory = tempfile.mkdtemp(prefix='twhe-fixture-')
    write = lambda name, text, mode='w': open(os.path.join(directory, name), mode, **({} if 'b' in mode else {'encoding': 'utf-8'})).write(text)
    write('page.css', FIXTURE_CSS)
    entry = 'index.html'
    if layout == 'frameset':
        half = len(domains) // 2
        write('a.html', fixture_page(domains[:half], theme))
        write('b.html', fixture_page(domains[half:], theme))
        write('index.html', '<!doctype html><html><head><title>Frames</title></head>'
                            '<frameset cols="50%,50%"><frame src="a.html"><frame src="b.html"></frameset></html>')
    elif layout == 'pdf':
        write('doc.pdf', MINI_PDF, 'wb')
        entry = 'doc.pdf'
    else:
        write('index.html', fixture_page(domains, theme))

    class Handler(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a, **k):
            pass

        def end_headers(self):
            if csp:
                self.send_header('Content-Security-Policy', csp)
            super().end_headers()

    server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Handler, directory=directory))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server, f'http://127.0.0.1:{server.server_address[1]}/{"" if entry == "index.html" else entry}', directory


async def counter_text(cdp):
    """The text of the aria-live counter in the bar."""
    flat = await cdp.send('DOM.getFlattenedDocument', {'depth': -1, 'pierce': True})
    texts = {}
    for n in flat['nodes']:
        if n.get('nodeType') == 3:
            texts[n['parentId']] = texts.get(n['parentId'], '') + n.get('nodeValue', '')
    for node in flat['nodes']:
        attrs = dict(zip(node.get('attributes', [])[::2], node.get('attributes', [])[1::2]))
        if attrs.get('aria-live') == 'polite':
            return texts.get(node['nodeId'], '').strip()
    return None


FRAME_SAMPLER = """(ms) => new Promise((resolve) => {
  const stamps = [];
  const stop = performance.now() + ms;
  const tick = (t) => { stamps.push(t); if (t < stop) requestAnimationFrame(tick); else resolve(stamps); };
  requestAnimationFrame(tick);
})"""


def frame_stats(stamps):
    gaps = sorted(b - a for a, b in zip(stamps, stamps[1:]))
    if not gaps:
        return {}
    total = stamps[-1] - stamps[0]
    return {'fps': round(1000 * len(gaps) / total, 1), 'median_ms': round(gaps[len(gaps) // 2], 1),
            'p95_ms': round(gaps[int(len(gaps) * 0.95)], 1), 'worst_ms': round(gaps[-1], 1), 'frames': len(gaps)}


async def sample_frames(page, args, ms=4000):
    """Frame statistics over `ms` while the pointer sweeps across the viewport."""
    sampler = asyncio.ensure_future(page.evaluate(FRAME_SAMPLER, ms))
    t = 0
    while not sampler.done():
        t += 1
        await page.mouse.move(args.width / 2 + 420 * math.cos(t / 9), args.height / 2 + 300 * math.sin(t / 9))
        await asyncio.sleep(0.03)
    return frame_stats(await sampler)


async def eye_boxes(cdp):
    """Centers and sizes of every eye, found through the closed shadow root with CDP pierce."""
    flat = await cdp.send('DOM.getFlattenedDocument', {'depth': -1, 'pierce': True})
    boxes = []
    for node in flat['nodes']:
        attrs = dict(zip(node.get('attributes', [])[::2], node.get('attributes', [])[1::2]))
        if node.get('localName') == 'g' and attrs.get('class', '').split()[:1] == ['eye']:
            try:
                model = await cdp.send('DOM.getBoxModel', {'backendNodeId': node['backendNodeId']})
            except Exception:
                continue
            q = model['model']['border']
            xs, ys = q[0::2], q[1::2]
            boxes.append({'cx': (min(xs) + max(xs)) / 2, 'cy': (min(ys) + max(ys)) / 2, 'w': max(xs) - min(xs),
                          'id': attrs.get('data-id', '')})
    return boxes


async def button_center(cdp, text):
    flat = await cdp.send('DOM.getFlattenedDocument', {'depth': -1, 'pierce': True})
    texts = {}
    for n in flat['nodes']:
        if n.get('nodeType') == 3:
            texts[n['parentId']] = texts.get(n['parentId'], '') + n.get('nodeValue', '')
    for node in flat['nodes']:
        if node.get('localName') != 'button':
            continue
        label = texts.get(node['nodeId'], '')
        if label.strip() == text:
            model = await cdp.send('DOM.getBoxModel', {'backendNodeId': node['backendNodeId']})
            q = model['model']['border']
            return (min(q[0::2]) + max(q[0::2])) / 2, (min(q[1::2]) + max(q[1::2])) / 2
    return None


def audit_netlog(path, page_origin):
    """Classifies every URL request in a Chromium net-log. Returns (page, extension_pages, other)."""
    with open(path, encoding='utf-8') as f:
        log = json.load(f)
    start = log['constants']['logEventTypes']['URL_REQUEST_START_JOB']
    page, internal, other = [], [], []
    for event in log['events']:
        if event.get('type') != start:
            continue
        params = event.get('params') or {}
        url = params.get('url', '')
        if not url:
            continue
        initiator = params.get('initiator', '')
        row = {'url': url, 'initiator': initiator}
        if url.startswith('chrome-extension://'):
            internal.append(row)  # the extension loading its own files
        elif initiator.startswith(page_origin) or url.startswith(page_origin):
            page.append(row)
        else:
            other.append(row)
    return page, internal, other


async def click_text_in_overlay(cdp, page, text):
    """Clicks a button inside the closed shadow root, found through CDP."""
    center = await button_center(cdp, text)
    if not center:
        return False
    await page.mouse.click(*center)
    return True


async def click_open_again(page):
    """Presses the first "Open again: <domain>" button on the settings page."""
    try:
        await page.get_by_role('button', name=re.compile(r'^Open again')).first.click(timeout=3000)
        return True
    except Exception:
        return False


async def click_text(page, text, timeout=3000):
    try:
        await page.get_by_role('button', name=text, exact=True).first.click(timeout=timeout)
        return True
    except Exception:
        return False


async def wander(page, cx, cy, ms, radius=70):
    """Moves the mouse in a small circle around (cx, cy) for about `ms`, so it never rests."""
    t = 0
    end = asyncio.get_event_loop().time() + ms / 1000
    while asyncio.get_event_loop().time() < end:
        t += 1
        await page.mouse.move(cx + radius * math.cos(t / 5), cy + radius * math.sin(t / 5))
        await asyncio.sleep(0.04)


async def track_loop_clock(page):
    """Mirrors the overlay's loop clock in the page: every frame adds its length, at most 100 ms (like motion.js)."""
    await page.evaluate("""() => {
        window.__loop = 0;
        let last = null;
        const f = (ts) => { if (last !== null) window.__loop += Math.min(Math.max(ts - last, 0), 100); last = ts; requestAnimationFrame(f); };
        requestAnimationFrame(f);
    }""")


async def loop_wait(page, ms, wander_at=None):
    """Waits until the overlay's loop clock has advanced by `ms` (headless software rendering can run it slower than the wall
    clock, and the haunt timings are in loop time). With `wander_at=(cx, cy)` the mouse keeps moving meanwhile."""
    start = await page.evaluate('window.__loop')
    t = 0
    deadline = asyncio.get_event_loop().time() + 120
    while await page.evaluate('window.__loop') - start < ms and asyncio.get_event_loop().time() < deadline:
        if wander_at:
            t += 1
            await page.mouse.move(wander_at[0] + 70 * math.cos(t / 5), wander_at[1] + 70 * math.sin(t / 5))
        await asyncio.sleep(0.04)


async def run_haunt(page, cdp, boxes, args, shot_path):
    """Task 33.8: the sleeping room. Eyes near the cursor are shut, the ones at the edge watch, a still cursor wakes them all."""
    cx, cy = args.width / 2, args.height / 2 - 40
    await track_loop_clock(page)
    print('haunt: moving the mouse in the middle of the page')
    # Leaving the earlier stillness takes up to 2.5 s of loop time, so wait on the loop clock, not the wall clock.
    await loop_wait(page, 6000, wander_at=(cx, cy))
    await page.screenshot(path=shot_path('01-moving'))
    print('haunt: holding the mouse still')
    # Stillness starts after 2 s of loop time and the lids part over up to 0.8 s, so wait on the loop clock.
    await loop_wait(page, 3500)
    await page.screenshot(path=shot_path('02-still-2.5s'))
    await loop_wait(page, 3500)
    await page.screenshot(path=shot_path('02-still-6s'))
    print('haunt: moving again')
    await wander(page, cx - 200, cy + 60, 3500)
    await page.screenshot(path=shot_path('03-moving-again'))
    # A mid-sized eye away from the bar, to be pried open.
    candidates = [b for b in boxes if 90 < b['w'] < 170 and b['cy'] < args.height - 200 and abs(b['cx'] - cx) > 300]
    target = max(candidates, key=lambda b: b['w']) if candidates else (boxes[0] if boxes else None)
    if target:
        await page.mouse.move(target['cx'], target['cy'], steps=10)
        await page.wait_for_timeout(1200)
        await page.screenshot(path=shot_path('04-shut-under-cursor'))
        await page.mouse.down()
        await page.mouse.up()
        await page.wait_for_timeout(450)
        await page.screenshot(path=shot_path('05-prying'))
        await page.wait_for_timeout(2500)
        await page.screenshot(path=shot_path('06-pried-label'))
        await page.wait_for_timeout(1500)
        await page.keyboard.press('Escape')
        await page.wait_for_timeout(2500)
        await page.screenshot(path=shot_path('07-after-label'))


async def main():
    args = parse_args()
    steps = set(filter(None, args.steps.split(',')))
    os.makedirs(args.out, exist_ok=True)
    profile = tempfile.mkdtemp(prefix='twhe-profile-')
    shot_path = lambda name: os.path.join(args.out, f'{args.prefix}-{name}.png')
    browser_args = [f'--disable-extensions-except={args.dist}', f'--load-extension={args.dist}']
    netlog = None
    if 'audit' in steps:
        netlog = os.path.join(tempfile.mkdtemp(prefix='twhe-netlog-'), 'net.json')
        # Keep the browser's own background traffic out of the log where a flag can do it.
        browser_args += [f'--log-net-log={netlog}', '--disable-background-networking', '--disable-sync',
                         '--disable-component-update', '--no-default-browser-check']
    server = fixture_dir = video_dir = None
    url = args.url
    if args.trackers:
        domains = pick_trackers(args.trackers)
        server, url, fixture_dir = serve_fixture(domains)
        # Nothing but the local fixture can be reached: the tracker requests fail at name resolution,
        # which is enough for the extension to count them.
        browser_args.append('--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1')
        args.settle = min(args.settle, 3000)
        print(f'fixture page with {len(domains)} tracker domains at {url}')
    try:
        async with async_playwright() as p:
            video_options = {}
            if args.video:
                video_dir = tempfile.mkdtemp(prefix='twhe-video-')
                video_options = {'record_video_dir': video_dir,
                                 'record_video_size': {'width': args.width * 2 // 3, 'height': args.height * 2 // 3}}
            ctx = await p.chromium.launch_persistent_context(
                profile, executable_path=args.chromium, headless=True,
                args=browser_args, viewport={'width': args.width, 'height': args.height}, **video_options)
            sw = ctx.service_workers[0] if ctx.service_workers else await ctx.wait_for_event('serviceworker')
            page = await ctx.new_page()
            await page.goto(url, wait_until='domcontentloaded', timeout=60000)
            await page.wait_for_timeout(args.settle)
            quiet = args.minimal or 'haunt' in steps
            if not quiet:
                await page.screenshot(path=shot_path('00-page'))

            baseline = await sample_frames(page, args) if 'measure' in steps else None

            # Watch for the host element and the first frame after it, on the page's own clock (epoch ms).
            await page.evaluate("""() => {
                window.__twhe = { added: null, frame: null };
                new MutationObserver((records, observer) => {
                    for (const r of records) for (const n of r.addedNodes) {
                        if (n.nodeType === 1 && !window.__twhe.added) {
                            window.__twhe.added = Date.now();
                            requestAnimationFrame(() => requestAnimationFrame(() => { window.__twhe.frame = Date.now(); }));
                            observer.disconnect();
                        }
                    }
                }).observe(document.documentElement, { childList: true, subtree: true });
            }""")
            started = await sw.evaluate("""async () => {
                const tabs = await chrome.tabs.query({});
                const tab = tabs.find((t) => t.url && t.url.startsWith('http'));
                const t0 = Date.now();
                // The same path as the toolbar click: inject, then ask the overlay to toggle.
                await chrome.scripting.executeScript({target: {tabId: tab.id}, files: ['content/overlay.js']});
                await chrome.tabs.sendMessage(tab.id, {type: 'toggle'});
                return {tabId: tab.id, t0, t1: Date.now()};
            }""")
            print('overlay opened in tab', started['tabId'])
            cdp = await ctx.new_cdp_session(page)
            await cdp.send('DOM.enable')
            seen = await page.evaluate("() => new Promise((r) => { const w = () => window.__twhe.frame ? r(window.__twhe) : setTimeout(w, 5); w(); })")

            await page.mouse.move(args.width / 2, args.height / 2)
            if not quiet:
                await page.wait_for_timeout(700)
                await page.screenshot(path=shot_path('01-opening'))
                await page.wait_for_timeout(3800)
            else:
                await page.wait_for_timeout(4500)
            if 'open' in steps or args.minimal:
                await page.screenshot(path=args.out + os.sep + (f'{args.prefix}.png' if args.minimal else f'{args.prefix}-02-open.png'))
            boxes = await eye_boxes(cdp)
            print('eyes in the scene:', len(boxes))
            print('counter:', await counter_text(cdp))

            if 'haunt' in steps:
                await run_haunt(page, cdp, boxes, args, shot_path)

            if 'measure' in steps:
                with_overlay = await sample_frames(page, args)
                print('measure', json.dumps({
                    'eyes': len(boxes),
                    'click_path_ms': {'injected_and_toggled': started['t1'] - started['t0'],
                                      'host_in_page': seen['added'] - started['t0'],
                                      'first_frame_after_host': seen['frame'] - started['t0']},
                    'frames_without_overlay': baseline,
                    'frames_with_overlay': with_overlay}))

            if 'look' in steps:
                await page.mouse.move(180, 140, steps=12)
                await page.wait_for_timeout(1500)
                await page.screenshot(path=shot_path('03-look-topleft'))
                await page.mouse.move(args.width - 160, args.height - 160, steps=12)
                await page.wait_for_timeout(1500)
                await page.screenshot(path=shot_path('04-look-bottomright'))

            # A mid-sized eye away from the bar, for the near / poke / label steps.
            candidates = [b for b in boxes if b['w'] > 60 and b['cy'] < args.height - 160 and 120 < b['cx'] < args.width - 400]
            target = max(candidates, key=lambda b: b['w']) if candidates else (boxes[0] if boxes else None)

            if target and 'near' in steps:
                # Cursor about 1.6 eye radii away: the pupil constricts and the eye widens a little.
                await page.mouse.move(target['cx'] + target['w'] * 0.9, target['cy'] - target['w'] * 0.5, steps=15)
                await page.wait_for_timeout(900)
                await page.screenshot(path=shot_path('05-near'))

            if target and 'poke' in steps:
                await page.mouse.move(target['cx'], target['cy'], steps=8)
                await page.wait_for_timeout(300)
                await page.mouse.down()
                await page.mouse.up()
                await page.wait_for_timeout(110)
                await page.screenshot(path=shot_path('06-poke-flinch'))
            if target and 'label' in steps:
                await page.wait_for_timeout(900)
                await page.screenshot(path=shot_path('07-label'))
                await page.keyboard.press('Escape')
                await page.wait_for_timeout(400)

            if 'closeall' in steps:
                await page.mouse.move(args.width / 2, args.height / 2)
                center = await button_center(cdp, 'Close them all')
                if center:
                    await page.mouse.click(*center)
                    await page.wait_for_timeout(1500)
                    await page.screenshot(path=shot_path('08-closeall-wave'))
                    await page.wait_for_timeout(9000)
                    await page.screenshot(path=shot_path('09-closeall-done'))
                else:
                    print('could not find the Close them all button')

            if 'audit' in steps:
                # Poke an eye, close it from its label, close all, then use the extension pages.
                if target:
                    await page.mouse.move(target['cx'], target['cy'], steps=8)
                    await page.wait_for_timeout(300)
                    await page.mouse.click(target['cx'], target['cy'])
                    await page.wait_for_timeout(1200)
                closed_one = await click_text_in_overlay(cdp, page, 'Close this eye')
                await page.wait_for_timeout(900)
                closed_all = await click_text_in_overlay(cdp, page, 'Close them all')
                await page.wait_for_timeout(5000)
                print('closed one eye from its label:', closed_one, '| pressed Close them all:', closed_all)
                print('counter:', await counter_text(cdp))
                ext = sw.url.split('/')[2]
                for name in ('popup/popup.html', 'popup/options.html'):
                    extra = await ctx.new_page()
                    await extra.goto(f'chrome-extension://{ext}/{name}')
                    await extra.wait_for_timeout(600)
                    if name.endswith('options.html'):
                        await click_text(extra, 'Sound: off')
                        await click_open_again(extra)
                        await click_text(extra, 'Forget everything we remember')
                        await click_text(extra, 'Yes, forget')
                    await extra.wait_for_timeout(600)
                    print(name, '->', ' | '.join((await extra.inner_text('body')).split('\n')[:6])[:150])
                    await extra.close()
                await page.wait_for_timeout(3000)

            video_path = await page.video.path() if args.video else None
            await ctx.close()
            if video_path:
                os.makedirs(os.path.dirname(os.path.abspath(args.video)), exist_ok=True)
                shutil.copyfile(video_path, args.video)
                print('video:', args.video, round(os.path.getsize(args.video) / 1024), 'KB')
        if netlog:
            origin = url.rstrip('/')
            page_rows, internal, other = audit_netlog(netlog, origin)
            from_extension = [r for r in other if r['initiator'].startswith('chrome-extension://')]
            hosts = sorted({r['url'].split('/')[2] for r in page_rows if '://' in r['url']})
            print(f'audit: {len(page_rows)} requests from the page ({len(hosts)} hosts), '
                  f'{len(other)} from neither the page nor the extension')
            for r in sorted({(r['url'].split('?')[0][:100], r['initiator']) for r in other}):
                print('  other request (not from the page):', r[0], 'initiator:', r[1] or '(none)')
            print(f'audit: requests started by the extension to the network: {len(from_extension)}')
            for r in from_extension:
                print('  EXTENSION REQUEST:', r['url'])
    finally:
        if netlog:
            shutil.rmtree(os.path.dirname(netlog), ignore_errors=True)
        shutil.rmtree(profile, ignore_errors=True)
        if server:
            server.shutdown()
        if fixture_dir:
            shutil.rmtree(fixture_dir, ignore_errors=True)
        if video_dir:
            shutil.rmtree(video_dir, ignore_errors=True)
    print('screenshots in', args.out)


if __name__ == '__main__':
    asyncio.run(main())
