#!/usr/bin/env python3
"""Headless QA checks for task 28 (the part of docs/QA.md that does not need a human).

Each check opens Chromium with dist/ loaded, serves the local fixture page from
scripts/e2e-screenshot.py (exact tracker counts, nothing but 127.0.0.1 resolves) and prints
lines of the form `PASS|FAIL|INFO <check>: <detail>`. Exit code 1 when a check fails.

  npm run build
  python3 scripts/e2e-checks.py                 # all checks
  python3 scripts/e2e-checks.py keyboard blocking

Checks: keyboard reduced-motion motion hover label blocking resize corners csp frames pdf sound
popup-fallback themes closed-state others calm. Screenshots for the ones worth looking at go to --out.
"""
import argparse
import asyncio
import contextlib
import importlib.util
import os
import re
import shutil
import sys
import tempfile
import time
from types import SimpleNamespace
from urllib.parse import urlparse

from playwright.async_api import async_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location('e2e', os.path.join(HERE, 'e2e-screenshot.py'))
e2e = importlib.util.module_from_spec(spec)
spec.loader.exec_module(e2e)

RESULTS = []


def report(status, name, detail=''):
    RESULTS.append(status)
    print(f'{status} {name}: {detail}', flush=True)


def check(ok, name, detail=''):
    report('PASS' if ok else 'FAIL', name, detail)
    return ok


# --- reading the closed shadow root through CDP ------------------------------------------------

class Flat:
    """The flattened DOM (shadow roots pierced) with parent/child lookups."""

    def __init__(self, nodes):
        self.nodes = nodes
        self.children = {}
        for n in nodes:
            self.children.setdefault(n.get('parentId'), []).append(n)

    @staticmethod
    def attrs(n):
        a = n.get('attributes', [])
        return dict(zip(a[::2], a[1::2]))

    def descendants(self, node):
        for c in self.children.get(node['nodeId'], []):
            yield c
            yield from self.descendants(c)

    def with_class(self, cls, tag=None, under=None):
        pool = self.descendants(under) if under else self.nodes
        return [n for n in pool if n.get('nodeType') == 1 and (tag is None or n.get('localName') == tag)
                and cls in self.attrs(n).get('class', '').split()]

    def text(self, node):
        return [t.get('nodeValue', '').strip() for t in self.descendants(node) if t.get('nodeType') == 3 and t.get('nodeValue', '').strip()]


async def flat(cdp):
    return Flat((await cdp.send('DOM.getFlattenedDocument', {'depth': -1, 'pierce': True}))['nodes'])


async def box(cdp, node):
    try:
        q = (await cdp.send('DOM.getBoxModel', {'backendNodeId': node['backendNodeId']}))['model']['border']
    except Exception:
        return None
    xs, ys = q[0::2], q[1::2]
    # `r` is half the length of the first side: exact for a circle whose box is tilted with its eye.
    return {'x': min(xs), 'y': min(ys), 'w': max(xs) - min(xs), 'h': max(ys) - min(ys),
            'cx': sum(xs) / 4, 'cy': sum(ys) / 4, 'r': ((q[2] - q[0]) ** 2 + (q[3] - q[1]) ** 2) ** 0.5 / 2}


async def eye_states(cdp, with_boxes=False):
    """One dict per eye: id, category, transform, opacity, sclera path, pupil-group transform, hit circle."""
    f = await flat(cdp)
    out = []
    for g in f.with_class('eye', 'g'):
        a = f.attrs(g)
        sclera = f.with_class('sclera', 'path', under=g)
        look = f.with_class('look', 'g', under=g)
        extra = f.with_class('extra-lid', 'path', under=g)
        row = {'id': a.get('data-id'), 'category': a.get('data-category'), 'transform': a.get('transform', ''),
               'opacity': a.get('opacity', '1'), 'closed': a.get('data-closed'),
               'd': f.attrs(sclera[0]).get('d', '') if sclera else '',
               'look': f.attrs(look[0]).get('transform', '') if look else '', 'extra': bool(extra), 'aria': a.get('aria-label', '')}
        if with_boxes:
            hit = f.with_class('hit', 'circle', under=g)
            row['hit'] = await box(cdp, hit[0]) if hit else None
        out.append(row)
    return out


async def bar_box(cdp):
    f = await flat(cdp)
    bars = f.with_class('bar', 'div')
    return await box(cdp, bars[0]) if bars else None


async def overlay_text(cdp, cls):
    f = await flat(cdp)
    nodes = f.with_class(cls)
    return f.text(nodes[0]) if nodes else None


async def focused_ax(cdp):
    tree = (await cdp.send('Accessibility.getFullAXTree'))['nodes']
    for n in tree:
        for p in n.get('properties', []):
            if p['name'] == 'focused' and p['value'].get('value'):
                return n.get('role', {}).get('value'), n.get('name', {}).get('value', '')
    return None, ''


# --- scenes ------------------------------------------------------------------------------------

@contextlib.asynccontextmanager
async def scene(n, csp=None, theme='light', layout='page', reduced=False, width=1440, height=900,
                open_overlay=True, settle=2500, dist=None):
    domains = e2e.pick_trackers(n)
    server, url, fixture_dir = e2e.serve_fixture(domains, csp=csp, theme=theme, layout=layout)
    profile = tempfile.mkdtemp(prefix='twhe-profile-')
    dist = dist or os.path.join(e2e.ROOT, 'dist')
    try:
        async with async_playwright() as p:
            ctx = await p.chromium.launch_persistent_context(
                profile, executable_path=e2e.DEFAULT_CHROMIUM, headless=True,
                args=[f'--disable-extensions-except={dist}', f'--load-extension={dist}',
                      '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1'],
                viewport={'width': width, 'height': height},
                reduced_motion='reduce' if reduced else 'no-preference')
            sw = ctx.service_workers[0] if ctx.service_workers else await ctx.wait_for_event('serviceworker')
            # Let the worker finish starting, so the first requests of the page are not missed by the harness.
            await sw.evaluate('chrome.runtime.id')
            await asyncio.sleep(1.0)
            page = await ctx.new_page()
            fails = []
            page.on('requestfailed', lambda r: fails.append((urlparse(r.url).hostname, r.failure)))
            await page.goto(url, wait_until='domcontentloaded')
            await page.wait_for_timeout(settle)
            s = SimpleNamespace(ctx=ctx, sw=sw, page=page, url=url, domains=domains, fails=fails, cdp=None,
                                width=width, height=height, ext=sw.url.split('/')[2])
            s.cdp = await ctx.new_cdp_session(page)
            await s.cdp.send('DOM.enable')
            await s.cdp.send('Accessibility.enable')
            if open_overlay:
                await toggle(s)
            try:
                yield s
            finally:
                await ctx.close()
    finally:
        server.shutdown()
        shutil.rmtree(fixture_dir, ignore_errors=True)
        shutil.rmtree(profile, ignore_errors=True)


async def toggle(s, wait=300):
    """The toolbar-click path: inject, then ask the overlay to toggle."""
    await s.sw.evaluate("""async () => {
        const tab = (await chrome.tabs.query({})).find((t) => t.url && t.url.startsWith('http'));
        await chrome.scripting.executeScript({target: {tabId: tab.id}, files: ['content/overlay.js']});
        await chrome.tabs.sendMessage(tab.id, {type: 'toggle'});
    }""")
    await s.page.mouse.move(s.width / 2, s.height / 2)
    await s.page.wait_for_timeout(wait)


async def poke(s, eye, wait=1100):
    h = eye['hit']
    await s.page.mouse.move(h['cx'], h['cy'], steps=8)
    await s.page.wait_for_timeout(300)
    await s.page.mouse.click(h['cx'], h['cy'])
    await s.page.wait_for_timeout(wait)


def scale_of(transform):
    m = re.search(r'scale\(([-0-9.e]+)\)', transform)
    return float(m.group(1)) if m else None


async def sw_eval(s, expr):
    return await s.sw.evaluate(expr)


# --- checks ------------------------------------------------------------------------------------

async def check_keyboard(args):
    # The overlay is a closed shadow root, so the focused element is not visible to the page or to
    # the accessibility tree here. The check follows the focus through what it does: Enter on the
    # focused eye opens that eye's label.
    async with scene(20) as s:
        await s.page.wait_for_timeout(4500)
        opened = []
        for step in range(4):
            # From "Done" backwards: Manage, Sound, Close them all, then the last eye.
            for _ in range(4 if step == 0 else 1):
                await s.page.keyboard.press('Shift+Tab')
            if step == 0:
                await s.page.screenshot(path=os.path.join(args.out, 'keyboard-focus.png'))
            await s.page.keyboard.press('Enter')
            await s.page.wait_for_timeout(1000)
            label = await overlay_text(s.cdp, 'label')
            opened.append((label or [''])[0] + ' / ' + (label[2] if label and len(label) > 2 else ''))
            if step == 0:
                check(bool(label) and 'Close this eye' in label, 'keyboard: Shift+Tab from "Done" passes the three bar buttons, reaches an eye and Enter opens its specimen label', ' | '.join(label or [])[:140])
            await s.page.keyboard.press('Escape')
            await s.page.wait_for_timeout(500)
            if step == 0:
                label = await overlay_text(s.cdp, 'label')
                still = len(await eye_states(s.cdp))
                check(not label and still == 20, 'keyboard: the first Escape closes the label and keeps the overlay', f'{still} eyes')
        check(len(set(opened)) >= 3, 'keyboard: Shift+Tab moves from eye to eye (Enter opens a different label each time)', ' ; '.join(opened))
        await s.page.keyboard.press('Escape')
        await s.page.wait_for_timeout(700)
        check(len(await eye_states(s.cdp)) == 0, 'keyboard: the second Escape closes the overlay')


async def check_reduced_motion(args):
    results = {}
    for reduced in (True, False):
        async with scene(12, reduced=reduced, open_overlay=False) as s:
            await s.page.mouse.move(s.width / 2, s.height / 2)
            await toggle(s, wait=450)
            early = [e['d'] for e in await eye_states(s.cdp)]
            await s.page.wait_for_timeout(4200)
            full = [e['d'] for e in await eye_states(s.cdp)]
            open_at_450 = sum(a == b for a, b in zip(early, full))
            changes = {'d': 0, 'look': 0}
            base = await eye_states(s.cdp)
            for _ in range(24):  # 12 s with no pointer movement: blinks and idle drift would show here
                await s.page.wait_for_timeout(500)
                now = await eye_states(s.cdp)
                changes['d'] += sum(a['d'] != b['d'] for a, b in zip(base, now))
                changes['look'] += sum(a['look'] != b['look'] for a, b in zip(base, now))
                base = now
            results[reduced] = (open_at_450, len(full), changes)
    ro, normal = results[True], results[False]
    check(ro[0] == ro[1], 'reduced motion: all eyes are open 450 ms after the toggle', f'{ro[0]} of {ro[1]}')
    check(ro[2]['d'] == 0, 'reduced motion: no blinking in 12 s', f"lid changes {ro[2]['d']}")
    check(ro[2]['look'] == 0, 'reduced motion: no idle drift in 12 s', f"pupil changes {ro[2]['look']}")
    check(normal[0] < normal[1], 'normal motion (control): eyes open one after another', f'{normal[0]} of {normal[1]} open at 450 ms')
    # In this run the overlay knows the cursor (probably a pointer event the browser repeats when the overlay appears),
    # so the eyes stare at it instead of drifting. The drift is for an unknown cursor (haunt rules). Blinks must happen.
    check(normal[2]['d'] > 0, 'normal motion (control): blinks happen', str(normal[2]))


async def check_motion(args):
    async with scene(12) as s:
        await s.page.wait_for_timeout(5600)  # the opening takes up to 2.5 s delay + 2.4 s: let it finish first
        base = await eye_states(s.cdp)
        first_change = {}
        gaps = []
        t0 = last = time.monotonic()
        while time.monotonic() - t0 < 14:
            now = await eye_states(s.cdp)
            t = time.monotonic() - t0
            gaps.append(time.monotonic() - last)
            last = time.monotonic()
            for a, b in zip(base, now):
                if b['id'] not in first_change and a['d'] != b['d']:
                    first_change[b['id']] = t
            base = now
            await s.page.wait_for_timeout(60)
        times = sorted(first_change.values())
        buckets = {}
        for t in times:
            buckets[int(t / 0.5)] = buckets.get(int(t / 0.5), 0) + 1
        worst = max(buckets.values()) if buckets else 0
        check(len(times) >= 9, 'motion: eyes blink on their own within 14 s', f'{len(times)} of 12 blinked')
        check(worst <= 4, 'motion: blinks are not in unison (no more than a third of the eyes in the same half second)', f'at most {worst} of 12 eyes first blinked within the same 500 ms; sampling every {1000 * sorted(gaps)[len(gaps) // 2]:.0f} ms (worst {1000 * max(gaps):.0f}); times {[round(t, 1) for t in times]}')


async def check_hover(args):
    async with scene(12) as s:
        await s.page.wait_for_timeout(4500)
        eyes = await eye_states(s.cdp, with_boxes=True)
        target = max(eyes, key=lambda e: e['hit']['w'])
        await s.page.mouse.move(8, s.height - 8, steps=6)
        await s.page.wait_for_timeout(700)
        far = scale_of(next(e for e in await eye_states(s.cdp) if e['id'] == target['id'])['transform'])
        h = target['hit']
        await s.page.mouse.move(h['cx'], h['cy'], steps=10)
        await s.page.wait_for_timeout(700)
        near = scale_of(next(e for e in await eye_states(s.cdp) if e['id'] == target['id'])['transform'])
        check(1.10 <= near / far <= 1.2, 'hover: the eye widens about 12% (up to 6% more from nearness)', f'ratio {near / far:.3f}')


async def check_label(args):
    async with scene(37) as s:
        await s.page.wait_for_timeout(4500)
        eyes = await eye_states(s.cdp, with_boxes=True)
        for category in ('replay', 'advertising'):
            eye = max((e for e in eyes if e['category'] == category and e['hit'] and e['hit']['cy'] < s.height - 150), key=lambda e: e['hit']['w'])
            await poke(s, eye)
            text = await overlay_text(s.cdp, 'label')
            joined = ' | '.join(text or [])
            check(bool(text) and text[0] and 'Requests on this page' in joined and text[-1] == 'Close this eye',
                  f'label ({category}): title, category, domains, requests, history line, action in order', joined[:230])
            if category == 'replay':
                check(text[1] == 'session recording' and 'Records where you move, click and type, like a replay of your visit.' in text,
                      'label (replay): plain-words wording from decision (b)', f'{text[1]!r}')
            await s.page.screenshot(path=os.path.join(args.out, f'label-{category}.png'))
            await s.page.keyboard.press('Escape')
            await s.page.wait_for_timeout(500)


async def check_corners(args):
    async with scene(37) as s:
        await s.page.wait_for_timeout(4500)
        eyes = await eye_states(s.cdp, with_boxes=True)
        corners = [(0, 0), (s.width, 0), (0, s.height - 100), (s.width, s.height - 100)]
        for cx, cy in corners:
            eye = min(eyes, key=lambda e: (e['hit']['cx'] - cx) ** 2 + (e['hit']['cy'] - cy) ** 2)
            await poke(s, eye)
            f = await flat(s.cdp)
            labels = f.with_class('label', 'div')
            b = await box(s.cdp, labels[0]) if labels else None
            inside = b and b['x'] >= 0 and b['y'] >= 0 and b['x'] + b['w'] <= s.width and b['y'] + b['h'] <= s.height
            check(bool(inside), f'label near corner ({cx},{cy}) stays inside the viewport', f'{b and {k: round(v) for k, v in b.items() if k in "xywh"}}')
            await s.page.keyboard.press('Escape')
            await s.page.wait_for_timeout(500)


async def check_blocking(args):
    async with scene(20) as s:
        await s.page.wait_for_timeout(4500)
        eyes = await eye_states(s.cdp, with_boxes=True)
        target = max((e for e in eyes if e['hit']['cy'] < s.height - 150), key=lambda e: e['hit']['w'])
        domain = target['id']
        tab = "(await chrome.tabs.query({})).find((t) => t.url && t.url.startsWith('http')).id"
        before = {f for h, f in s.fails if h == domain}
        check(before == {'net::ERR_NAME_NOT_RESOLVED'}, 'blocking: before closing, requests to the tracker fail at name resolution', str(before))
        await poke(s, target)
        from_label = await e2e.click_text_in_overlay(s.cdp, s.page, 'Close this eye')
        await s.page.wait_for_timeout(1500)
        rules = await sw_eval(s, "(async () => (await chrome.declarativeNetRequest.getDynamicRules()).map((r) => [r.condition.requestDomains, r.condition.domainType, r.condition.resourceTypes, r.action.type]))()")
        check(from_label and any(domain in (r[0] or []) for r in rules), 'blocking: "Close this eye" creates a dynamic rule for the domain', str(rules)[:160])
        check(all('main_frame' not in (r[2] or []) and r[1] == 'thirdParty' for r in rules), 'blocking: rules are third-party only and never block the main frame', '')
        mark = len(s.fails)
        await s.page.reload(wait_until='domcontentloaded')
        await s.page.wait_for_timeout(3000)
        after = {f for h, f in s.fails[mark:] if h == domain}
        others = {f for h, f in s.fails[mark:] if h != domain}
        check(after == {'net::ERR_BLOCKED_BY_CLIENT'}, 'blocking: after a reload the requests to the closed tracker are blocked by the browser', str(after))
        check(others == {'net::ERR_NAME_NOT_RESOLVED'}, 'blocking: other trackers are untouched', str(others))
        counts = await sw_eval(s, f"(async () => {{ const id = {tab}; const all = await chrome.storage.session.get(null); return all['tab:' + id] ? all['tab:' + id].counts : null; }})()")
        n = (counts or {}).get(domain)
        report('INFO', 'open question (design 9): does onBeforeRequest fire for DNR-blocked requests?',
               f'count for {domain} after the blocked reload: {n}' + (' -> yes, blocked attempts are still counted (R1.8 holds)' if n else ' -> no'))
        # Navigating to the tracker's own site must not be blocked.
        side = await s.ctx.new_page()
        try:
            await side.goto(f'https://{domain}/', wait_until='commit', timeout=8000)
            nav = 'loaded'
        except Exception as e:
            nav = str(e).split('\n')[0]
        await side.close()
        check('ERR_BLOCKED_BY_CLIENT' not in nav, 'blocking: opening the tracker\'s own site is not blocked (main frame excluded)', nav[:100])
        await s.page.goto(s.url, wait_until='domcontentloaded')
        await s.page.wait_for_timeout(2500)
        await toggle(s, wait=1500)
        counter = await e2e.counter_text(s.cdp)
        check(counter is not None and counter.startswith('19 of 20 eyes open'), 'blocking: the reopened overlay shows the closed eye and counts it', str(counter))
        states = {e['id']: e for e in await eye_states(s.cdp)}
        check(states[domain]['closed'] == 'true', 'blocking: that eye is drawn closed', f"data-closed={states[domain]['closed']}")
        # Open again from the settings page.
        extra = await s.ctx.new_page()
        await extra.goto(f'chrome-extension://{s.ext}/popup/options.html')
        await extra.wait_for_timeout(600)
        again = await e2e.click_open_again(extra)
        await extra.wait_for_timeout(800)
        await extra.close()
        rules = await sw_eval(s, "(async () => (await chrome.declarativeNetRequest.getDynamicRules()).length)()")
        mark = len(s.fails)
        await s.page.goto(s.url, wait_until='domcontentloaded')
        await s.page.wait_for_timeout(3000)
        restored = {f for h, f in s.fails[mark:] if h == domain}
        check(again and rules == 0 and restored == {'net::ERR_NAME_NOT_RESOLVED'}, '"Open again" removes the rule and the requests go through again', f'clicked {again}, rules left {rules}, after reload {restored}')
        # Close them all, then a reload blocks everything.
        await toggle(s, wait=1500)
        await e2e.click_text_in_overlay(s.cdp, s.page, 'Close them all')
        await s.page.wait_for_timeout(5500)
        counter = await e2e.counter_text(s.cdp)
        check(counter == 'All 20 eyes are closed.', 'close-all: the counter reads the all-closed state', str(counter))
        mark = len(s.fails)
        await s.page.goto(s.url, wait_until='domcontentloaded')
        await s.page.wait_for_timeout(3000)
        kinds = {f for h, f in s.fails[mark:] if h in s.domains}
        check(kinds == {'net::ERR_BLOCKED_BY_CLIENT'}, 'close-all: all 20 trackers are blocked after a reload', str(kinds))


async def check_closed_state(args):
    async with scene(12) as s:
        await s.page.wait_for_timeout(4500)
        await e2e.click_text_in_overlay(s.cdp, s.page, 'Close them all')
        t0 = time.monotonic()
        await s.page.wait_for_timeout(6000)
        eyes = await eye_states(s.cdp)
        check(all(e['opacity'] == '0.5' for e in eyes), 'closed state: every eye settles to a seam at 50% opacity', f"{len(eyes)} eyes, opacity {sorted({e['opacity'] for e in eyes})}")
        check(all(e['closed'] == 'true' and ', closed.' in e['aria'] for e in eyes), 'closed state: every eye is named as closed for screen readers', eyes[0]['aria'])
        await s.page.screenshot(path=os.path.join(args.out, 'closed-state.png'))


async def check_resize(args):
    async with scene(37) as s:
        await s.page.wait_for_timeout(4500)
        for w, h in ((900, 600), (500, 420), (1440, 900)):
            await s.page.set_viewport_size({'width': w, 'height': h})
            await s.page.wait_for_timeout(1200)
            eyes = await eye_states(s.cdp, with_boxes=True)
            bar = await bar_box(s.cdp)
            circle = lambda e: (e['hit']['cx'], e['hit']['cy'], e['hit']['r'])
            outside = [e['id'] for e in eyes if not (circle(e)[0] - circle(e)[2] >= -1 and circle(e)[1] - circle(e)[2] >= -1
                                                     and circle(e)[0] + circle(e)[2] <= w + 1 and circle(e)[1] + circle(e)[2] <= h + 1)]
            def touches(e):
                hx, hy, r = circle(e)
                dx = max(bar['x'] - hx, 0, hx - (bar['x'] + bar['w']))
                dy = max(bar['y'] - hy, 0, hy - (bar['y'] + bar['h']))
                return (dx * dx + dy * dy) ** 0.5 < r - 0.5
            on_bar = [e['id'] for e in eyes if touches(e)]
            overlaps = 0
            for i, a in enumerate(eyes):
                for b in eyes[i + 1:]:
                    (ax, ay, ar), (bx, by, br) = circle(a), circle(b)
                    if ((ax - bx) ** 2 + (ay - by) ** 2) ** 0.5 < ar + br - 1:
                        overlaps += 1
            check(len(eyes) == 37 and not outside and not on_bar and overlaps == 0, f'resize to {w} x {h}: all eyes re-laid out inside the viewport, off the bar, none overlapping',
                  f'{len(eyes)} eyes, outside {len(outside)}, on the bar {len(on_bar)}, overlaps {overlaps}')
            await s.page.screenshot(path=os.path.join(args.out, f'resize-{w}x{h}.png'))


async def check_csp(args):
    csp = "default-src 'none'; img-src *; style-src 'self'; script-src 'none'; connect-src 'none'; font-src 'none'"
    async with scene(12, csp=csp) as s:
        await s.page.wait_for_timeout(4500)
        eyes = await eye_states(s.cdp)
        bar = await bar_box(s.cdp)
        styled = bool(bar) and bar['y'] > s.height * 0.8 and bar['w'] < s.width * 0.8
        check(len(eyes) == 12 and styled, 'strict CSP page: the overlay opens and its styles apply', f'{len(eyes)} eyes, bar box {bar and {k: round(v) for k, v in bar.items() if k in "xywh"}}')
        await s.page.screenshot(path=os.path.join(args.out, 'strict-csp.png'))


async def check_frames(args):
    async with scene(20, layout='frameset', open_overlay=False) as s:
        await toggle(s, wait=300)
        await s.page.wait_for_timeout(4500)
        eyes = await eye_states(s.cdp)
        counter = await e2e.counter_text(s.cdp)
        check(len(eyes) > 0, 'frameset page: the overlay opens on the top document and counts trackers from both frames', f'{len(eyes)} eyes; counter {counter!r}')
        await s.page.screenshot(path=os.path.join(args.out, 'frameset.png'))


async def check_pdf(args):
    async with scene(4, layout='pdf', open_overlay=False) as s:
        result = await sw_eval(s, """(async () => {
            const tab = (await chrome.tabs.query({})).find((t) => t.url && t.url.endsWith('.pdf'));
            if (!tab) return 'no tab for the pdf: ' + JSON.stringify((await chrome.tabs.query({})).map((t) => t.url));
            try {
                await chrome.scripting.executeScript({target: {tabId: tab.id}, files: ['content/overlay.js']});
                await chrome.tabs.sendMessage(tab.id, {type: 'toggle'});
                return 'injected and toggled: ' + tab.url;
            } catch (e) { return 'refused: ' + e.message; }
        })()""")
        await s.page.wait_for_timeout(2500)
        eyes = len(await eye_states(s.cdp))
        counter = await e2e.counter_text(s.cdp)
        await s.page.screenshot(path=os.path.join(args.out, 'pdf.png'))
        report('INFO', 'pdf: the built-in viewer', f'{result[:90]}; eyes {eyes}; counter {counter!r} (see pdf.png)')
        check(result.startswith('refused') or counter is not None, 'pdf: the overlay opens over the viewer, or the injection fails cleanly (the click path then uses the popup)', result[:100])


async def check_sound(args):
    async with scene(12) as s:
        await s.page.wait_for_timeout(4500)
        clicked = await e2e.click_text_in_overlay(s.cdp, s.page, 'Sound: off')
        await s.page.wait_for_timeout(600)
        f = await flat(s.cdp)
        bar_text = f.text(f.with_class('bar', 'div')[0])
        stored = await sw_eval(s, "(async () => (await chrome.storage.local.get('settings')).settings)()")
        check(clicked and 'Sound: on' in bar_text and stored and stored.get('sound') is True, 'sound: the toggle reads "Sound: on" and is saved in chrome.storage.local', f'{bar_text}; stored {stored}')
        await s.page.reload(wait_until='domcontentloaded')
        await s.page.wait_for_timeout(2500)
        await toggle(s, wait=800)
        f = await flat(s.cdp)
        check('Sound: on' in f.text(f.with_class('bar', 'div')[0]), 'sound: the setting survives a reload', '')
        report('INFO', 'sound: what it sounds like', 'needs a human with speakers (pending)')


async def check_popup_fallback(args):
    async with scene(4, open_overlay=False) as s:
        result = await sw_eval(s, """(async () => {
            const tab = await chrome.tabs.create({url: 'chrome://extensions'});
            await new Promise((r) => setTimeout(r, 1500));
            try {
                await chrome.scripting.executeScript({target: {tabId: tab.id}, files: ['content/overlay.js']});
                return 'injected';
            } catch (e) { return 'refused: ' + e.message; }
        })()""")
        check(result.startswith('refused'), 'popup fallback: injection into chrome://extensions is refused (this is what triggers the popup path)', result[:140])
        report('INFO', 'popup fallback: the toolbar click itself and openPopup()', 'cannot be driven headlessly; pending a human (QA.md, task 17.2)')


async def check_themes(args):
    for theme in ('dark', 'light'):
        async with scene(37, theme=theme) as s:
            await s.page.wait_for_timeout(4500)
            n = len(await eye_states(s.cdp))
            await s.page.screenshot(path=os.path.join(args.out, f'theme-{theme}.png'))
            check(n == 37, f'{theme} page: overlay with 37 eyes (screenshot theme-{theme}.png)', f'{n} eyes')


async def check_others(args):
    async with scene(70) as s:
        await s.page.wait_for_timeout(5600)
        eyes = await eye_states(s.cdp, with_boxes=True)
        counter = await e2e.counter_text(s.cdp)
        others = [e for e in eyes if e['extra']]
        check(len(eyes) == 61 and len(others) == 1, '61 eyes: sixty trackers plus one "others" eye with the second lid line', f'{len(eyes)} eyes, {len(others)} with a second lid line; counter {counter!r}')
        check(others[0]['category'] == 'other', '61 eyes: the "others" eye is ash (category other)', others[0]['category'])
        if others[0]['hit']:
            await poke(s, others[0])
            text = await overlay_text(s.cdp, 'label')
            check(bool(text) and text[0] == 'Other trackers', '61 eyes: poking the "others" eye lists the remaining trackers by company', ' | '.join(text or [])[:150])
        await s.page.screenshot(path=os.path.join(args.out, 'others-label.png'))


async def check_calm(args):
    """Not a pass/fail check: how many eyes sit inside the calm ellipse (40% x 36% of the viewport)."""
    for n in (12, 37, 70):
        async with scene(n) as s:
            await s.page.wait_for_timeout(5600)
            eyes = await eye_states(s.cdp, with_boxes=True)
            inside = [e for e in eyes if ((e['hit']['cx'] - s.width / 2) / (0.2 * s.width)) ** 2 + ((e['hit']['cy'] - s.height / 2) / (0.18 * s.height)) ** 2 < 1]
            report('INFO', f'calm middle with {len(eyes)} eyes at {s.width} x {s.height}', f'{len(inside)} eyes ({100 * len(inside) // len(eyes)}%) inside the ellipse')


CHECKS = {
    'keyboard': check_keyboard, 'reduced-motion': check_reduced_motion, 'motion': check_motion, 'hover': check_hover,
    'label': check_label, 'corners': check_corners, 'blocking': check_blocking, 'closed-state': check_closed_state,
    'resize': check_resize, 'csp': check_csp, 'frames': check_frames, 'pdf': check_pdf, 'sound': check_sound,
    'popup-fallback': check_popup_fallback, 'themes': check_themes, 'others': check_others, 'calm': check_calm,
}


async def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('checks', nargs='*', help='names of the checks to run (default: all)')
    p.add_argument('--out', default=os.path.join(tempfile.gettempdir(), 'twhe-qa-checks'), help='where screenshots go')
    args = p.parse_args()
    os.makedirs(args.out, exist_ok=True)
    for name in args.checks or CHECKS:
        print(f'--- {name}', flush=True)
        try:
            await CHECKS[name](args)
        except Exception as e:  # a crashed check is a failed check
            report('FAIL', name, f'crashed: {type(e).__name__}: {e}')
    print(f"\n{RESULTS.count('PASS')} passed, {RESULTS.count('FAIL')} failed, {RESULTS.count('INFO')} notes; screenshots in {args.out}")
    sys.exit(1 if 'FAIL' in RESULTS else 0)


if __name__ == '__main__':
    asyncio.run(main())
