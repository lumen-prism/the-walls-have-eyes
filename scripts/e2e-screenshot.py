#!/usr/bin/env python3
"""Real-browser check of the overlay (task 19.3).

Loads dist/ as an unpacked extension in Chromium, opens a site, lets trackers load, opens the
overlay and takes screenshots: the room, the cursor looking around, a cursor near an eye, a
poke, the label and the close-all wave.

Needs Python Playwright and a Chromium that accepts --load-extension (branded Chrome refuses it).
Run `npm run build` first.

  python3 scripts/e2e-screenshot.py --url https://www.huffpost.com/ --prefix after

Screenshots go to docs/screenshots/<prefix>-<step>.png. The browser profile is a temporary
directory that is removed at the end. Nothing is sent anywhere by the extension; the page
itself is the only thing that uses the network.
"""
import argparse
import asyncio
import os
import shutil
import tempfile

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
                   help='comma list of: open look near poke label closeall')
    return p.parse_args()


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


async def main():
    args = parse_args()
    steps = set(args.steps.split(','))
    os.makedirs(args.out, exist_ok=True)
    profile = tempfile.mkdtemp(prefix='twhe-profile-')
    shot_path = lambda name: os.path.join(args.out, f'{args.prefix}-{name}.png')
    try:
        async with async_playwright() as p:
            ctx = await p.chromium.launch_persistent_context(
                profile, executable_path=args.chromium, headless=True,
                args=[f'--disable-extensions-except={args.dist}', f'--load-extension={args.dist}'],
                viewport={'width': args.width, 'height': args.height})
            sw = ctx.service_workers[0] if ctx.service_workers else await ctx.wait_for_event('serviceworker')
            page = await ctx.new_page()
            await page.goto(args.url, wait_until='domcontentloaded', timeout=60000)
            await page.wait_for_timeout(args.settle)
            await page.screenshot(path=shot_path('00-page'))

            tab_id = await sw.evaluate("""async () => {
                const tabs = await chrome.tabs.query({});
                const tab = tabs.find((t) => t.url && t.url.startsWith('http'));
                await chrome.scripting.executeScript({target: {tabId: tab.id}, files: ['content/overlay.js']});
                await chrome.tabs.sendMessage(tab.id, {type: 'toggle'});
                return tab.id;
            }""")
            print('overlay opened in tab', tab_id)
            cdp = await ctx.new_cdp_session(page)
            await cdp.send('DOM.enable')

            await page.mouse.move(args.width / 2, args.height / 2)
            await page.wait_for_timeout(700)
            await page.screenshot(path=shot_path('01-opening'))
            await page.wait_for_timeout(4500)
            await page.screenshot(path=shot_path('02-open'))
            boxes = await eye_boxes(cdp)
            print('eyes in the scene:', len(boxes))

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
            await ctx.close()
    finally:
        shutil.rmtree(profile, ignore_errors=True)
    print('screenshots in', args.out)


if __name__ == '__main__':
    asyncio.run(main())
