// Zips dist/ to the-walls-have-eyes-<version>.zip for the Chrome Web Store, with Node's zlib only.
// Usage: node scripts/package.mjs [distDir] [outDir]   (defaults: dist/ and the repository root)
// The output is deterministic: sorted names, a fixed timestamp, so the same dist/ gives the same bytes.
import { deflateRawSync } from 'node:zlib';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));

// 1980-01-01 00:00:00 in MS-DOS date and time fields.
const DOS_TIME = 0;
const DOS_DATE = (0 << 9) | (1 << 5) | 1;

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

/**
 * CRC-32 of a buffer, as the zip format wants it.
 * @param {Uint8Array} buf Bytes to checksum.
 * @returns {number} Unsigned 32-bit checksum.
 */
export function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/**
 * Builds a zip archive in memory. Every entry is deflated (UTF-8 names, no extra fields).
 * @param {{name: string, data: Buffer}[]} entries Files with forward-slash names, in the order to store them.
 * @returns {Buffer} The zip file.
 */
export function buildZip(entries) {
  const locals = [];
  const central = [];
  let offset = 0;
  for (const { name, data } of entries) {
    const nameBuf = Buffer.from(name, 'utf8');
    const packed = deflateRawSync(data, { level: 9 });
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(0x0800, 6); // flags: UTF-8 names
    local.writeUInt16LE(8, 8); // deflate
    local.writeUInt16LE(DOS_TIME, 10);
    local.writeUInt16LE(DOS_DATE, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    const head = Buffer.alloc(46);
    head.writeUInt32LE(0x02014b50, 0);
    head.writeUInt16LE(20, 4); // version made by
    local.copy(head, 6, 4, 30); // version needed .. name length, same fields as the local header
    head.writeUInt32LE(offset, 42);
    central.push(head, nameBuf);
    locals.push(local, nameBuf, packed);
    offset += 30 + nameBuf.length + packed.length;
  }
  const centralBuf = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, centralBuf, end]);
}

async function listFiles(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await listFiles(path)));
    else if (entry.isFile()) out.push(path);
  }
  return out;
}

/**
 * Zips the build output. Fails if `dist/` has no manifest (run `npm run build` first).
 * @param {string} [distDir] Build output directory.
 * @param {string} [outDir] Where to write the zip.
 * @returns {Promise<{file: string, count: number, bytes: number}>} The zip path, number of files and size in bytes.
 */
export async function packageDist(distDir = join(ROOT, 'dist'), outDir = ROOT) {
  let manifest;
  try {
    manifest = JSON.parse(await readFile(join(distDir, 'manifest.json'), 'utf8'));
  } catch {
    throw new Error(`No manifest.json in ${distDir}. Run "npm run build" first.`);
  }
  const names = (await listFiles(distDir)).map((p) => relative(distDir, p).split(sep).join('/')).sort();
  const entries = [];
  for (const name of names) entries.push({ name, data: await readFile(join(distDir, name)) });
  const zip = buildZip(entries);
  await mkdir(outDir, { recursive: true });
  const file = join(outDir, `the-walls-have-eyes-${manifest.version}.zip`);
  await writeFile(file, zip);
  return { file, count: entries.length, bytes: zip.length };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [distDir, outDir] = process.argv.slice(2);
  packageDist(distDir ? resolve(distDir) : undefined, outDir ? resolve(outDir) : undefined).then(
    ({ file, count, bytes }) => console.log(`${relative(process.cwd(), file)}: ${count} files, ${bytes} bytes`),
    (err) => {
      console.error(err.message);
      process.exit(1);
    }
  );
}
