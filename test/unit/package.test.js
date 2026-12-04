import { describe, it, expect } from 'vitest';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { crc32, buildZip, packageDist } from '../../scripts/package.mjs';

// Reads the central directory of a zip: [{ name, data }] with each entry inflated and its CRC checked.
function readZip(buf) {
  const end = buf.length - 22;
  expect(buf.readUInt32LE(end)).toBe(0x06054b50);
  const count = buf.readUInt16LE(end + 10);
  let p = buf.readUInt32LE(end + 16);
  const out = [];
  for (let i = 0; i < count; i += 1) {
    expect(buf.readUInt32LE(p)).toBe(0x02014b50);
    const crc = buf.readUInt32LE(p + 16);
    const size = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    expect(buf.readUInt32LE(local)).toBe(0x04034b50);
    const packedLen = buf.readUInt32LE(local + 18);
    const start = local + 30 + buf.readUInt16LE(local + 26);
    const data = inflateRawSync(buf.subarray(start, start + packedLen));
    expect(data.length).toBe(size);
    expect(crc32(data)).toBe(crc);
    out.push({ name, data });
    p += 46 + nameLen;
  }
  return out;
}

describe('package', () => {
  it('computes the standard CRC-32', () => {
    expect(crc32(Buffer.from('123456789'))).toBe(0xcbf43926);
    expect(crc32(Buffer.alloc(0))).toBe(0);
  });

  it('round-trips entries through a zip', () => {
    const entries = [{ name: 'a.txt', data: Buffer.from('hello hello hello') }, { name: 'dir/b.bin', data: Buffer.from([0, 1, 2, 255]) }];
    const read = readZip(buildZip(entries));
    expect(read.map((e) => e.name)).toEqual(['a.txt', 'dir/b.bin']);
    expect(read.map((e) => [...e.data])).toEqual(entries.map((e) => [...e.data]));
  });

  it('zips dist/ to the-walls-have-eyes-<version>.zip with manifest.json at the root, deterministically', async () => {
    const root = await mkdtemp(join(tmpdir(), 'twhe-package-'));
    try {
      const dist = join(root, 'dist');
      await mkdir(join(dist, 'content'), { recursive: true });
      await writeFile(join(dist, 'manifest.json'), JSON.stringify({ version: '1.2.3' }));
      await writeFile(join(dist, 'content', 'overlay.js'), 'console.log(1);');
      const first = await packageDist(dist, join(root, 'out'));
      expect(first.file).toBe(join(root, 'out', 'the-walls-have-eyes-1.2.3.zip'));
      expect(first.count).toBe(2);
      const bytes = await readFile(first.file);
      expect(readZip(bytes).map((e) => e.name)).toEqual(['content/overlay.js', 'manifest.json']);
      const second = await packageDist(dist, join(root, 'out'));
      expect((await readFile(second.file)).equals(bytes)).toBe(true);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('refuses to package without a build', async () => {
    const root = await mkdtemp(join(tmpdir(), 'twhe-package-'));
    try {
      await expect(packageDist(join(root, 'dist'), root)).rejects.toThrow(/npm run build/);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
