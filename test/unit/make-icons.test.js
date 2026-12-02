import { describe, it, expect } from 'vitest';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { ICON_SIZES, encodePng, renderIcon, writeIcons } from '../../scripts/make-icons.mjs';

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

describe('make-icons', () => {
  it('draws the four sizes the manifest names', () => {
    expect(ICON_SIZES).toEqual([16, 32, 48, 128]);
  });

  it('writes PNG files with the signature and the expected dimensions', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'twhe-icons-'));
    try {
      const files = await writeIcons(dir);
      expect((await readdir(dir)).sort()).toEqual(['icon128.png', 'icon16.png', 'icon32.png', 'icon48.png']);
      for (const [i, size] of ICON_SIZES.entries()) {
        const buf = await readFile(files[i]);
        expect([...buf.subarray(0, 8)]).toEqual(SIGNATURE);
        expect(buf.toString('ascii', 12, 16)).toBe('IHDR');
        expect(buf.readUInt32BE(16)).toBe(size);
        expect(buf.readUInt32BE(20)).toBe(size);
        expect(buf.toString('ascii', buf.length - 8, buf.length - 4)).toBe('IEND');
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('round-trips the pixels through the PNG data stream', () => {
    const rgba = renderIcon(16);
    const png = encodePng(16, 16, rgba);
    const idatAt = png.indexOf('IDAT');
    const len = png.readUInt32BE(idatAt - 4);
    const raw = inflateSync(png.subarray(idatAt + 4, idatAt + 4 + len));
    expect(raw.length).toBe((16 * 4 + 1) * 16);
    for (let y = 0; y < 16; y++) {
      expect(raw[y * 65]).toBe(0);
      expect([...raw.subarray(y * 65 + 1, y * 65 + 65)]).toEqual([...rgba.subarray(y * 64, y * 64 + 64)]);
    }
  });

  it('is deterministic and draws something opaque in the middle with soft corners', () => {
    expect([...renderIcon(32)]).toEqual([...renderIcon(32)]);
    const px = renderIcon(32);
    const at = (x, y) => px[(y * 32 + x) * 4 + 3];
    expect(at(16, 16)).toBe(255);
    expect(at(0, 0)).toBe(0);
  });

  it('is listed in the manifest', async () => {
    const manifest = JSON.parse(await readFile(new URL('../../manifest.json', import.meta.url), 'utf8'));
    for (const size of ICON_SIZES) {
      expect(manifest.icons[String(size)]).toBe(`icons/icon${size}.png`);
    }
    expect(manifest.action.default_icon['16']).toBe('icons/icon16.png');
    expect(manifest.action.default_popup).toBeUndefined();
  });
});
