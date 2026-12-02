// Draws the toolbar and store icons as PNG files with Node's zlib only.
// Usage: node scripts/make-icons.mjs [outDir]   (default: icons/)
// The output is deterministic: the same script always writes the same bytes.
import { deflateSync } from 'node:zlib';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ICON_SIZES = [16, 32, 48, 128];

const WALL = [14, 12, 20]; // wall wash #0e0c14
const VOID = [7, 6, 10]; // void #07060a
const IVORY = [232, 226, 212]; // sclera #e8e2d4
const SHADOW = [74, 66, 70];
const RUST = [179, 64, 47]; // advertising iris #b3402f
const RUST_LIGHT = [214, 112, 84];
const RUST_DARK = [92, 30, 24];
const PUPIL = [5, 4, 6];
const BONE = [217, 210, 195];

const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const clamp01 = (t) => Math.min(1, Math.max(0, t));
const smooth = (t) => t * t * (3 - 2 * t);

/**
 * Colour of one sample of the icon, or null where the icon is transparent.
 * The coordinates run from -1 to 1 across the square canvas.
 * @param {number} px Horizontal position.
 * @param {number} py Vertical position.
 * @returns {number[] | null} [r, g, b, a] with a in 0..1, or null.
 */
function sample(px, py) {
  // Rounded square ground, so the icon looks the same on light and dark toolbars.
  const half = 1;
  const corner = 0.3;
  const qx = Math.abs(px) - (half - corner);
  const qy = Math.abs(py) - (half - corner);
  const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - corner;
  if (outside > 0) return null;
  const edge = Math.hypot(px, py);
  let color = mix(WALL, VOID, smooth(clamp01((edge - 0.5) / 1.1)));

  // The eye is tilted a little, like every eye in the overlay.
  const tilt = (-7 * Math.PI) / 180;
  const c = Math.cos(tilt);
  const s = Math.sin(tilt);
  const ex = (px * c + py * s) / 0.84;
  const ey = (-px * s + py * c) / 0.84;

  // Soft bloom behind the eye.
  const bloom = clamp01(1 - Math.hypot(ex, ey * 1.4) / 1.25);
  color = mix(color, [60, 54, 56], 0.55 * bloom * bloom);

  // Almond: pointed at both corners, a higher peak on the upper lid.
  const lens = 1 - ex * ex;
  const top = 0.66 * lens;
  const bottom = 0.5 * lens;
  if (lens > 0 && ey >= -top && ey <= bottom) {
    const depth = ey < 0 ? -ey / top : ey / bottom; // 0 at the seam, 1 at the lid
    const sclera = mix(IVORY, SHADOW, smooth(clamp01(Math.abs(ex) * 0.9 + depth * 0.55 - 0.1)));
    color = sclera;

    const ix = ex - 0.04;
    const iy = ey + 0.02;
    const ir = Math.hypot(ix, iy);
    const irisR = 0.42;
    if (ir <= irisR) {
      const t = ir / irisR;
      color = mix(RUST_LIGHT, RUST, smooth(clamp01(t * 1.2)));
      color = mix(color, RUST_DARK, smooth(clamp01((t - 0.72) / 0.28)));
      if (ir <= 0.18) color = PUPIL;
      // Specular highlight, the light source of the eye.
      if (Math.hypot(ix + 0.09, iy + 0.1) <= 0.07) color = mix(color, BONE, 0.85);
    }
    // Soft lid shadow, darkest at the lash line.
    const lid = smooth(clamp01((depth - 0.7) / 0.3));
    color = mix(color, VOID, 0.75 * lid);
  } else if (lens > 0) {
    // A faint crease above the upper lid.
    const crease = Math.abs(ey + top * 1.28);
    if (ey < 0 && crease < 0.035) color = mix(color, BONE, 0.3);
  }
  return [color[0], color[1], color[2], 1];
}

/**
 * Renders the icon at one size with supersampling.
 * @param {number} size Width and height in pixels.
 * @returns {Uint8Array} RGBA pixels, row by row, straight (not premultiplied) alpha.
 */
export function renderIcon(size) {
  const ss = size <= 32 ? 6 : 4;
  const out = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const px = ((x + (sx + 0.5) / ss) / size) * 2 - 1;
          const py = ((y + (sy + 0.5) / ss) / size) * 2 - 1;
          const v = sample(px, py);
          if (!v) continue;
          r += v[0];
          g += v[1];
          b += v[2];
          a += 1;
        }
      }
      const i = (y * size + x) * 4;
      if (a > 0) {
        out[i] = Math.round(r / a);
        out[i + 1] = Math.round(g / a);
        out[i + 2] = Math.round(b / a);
      }
      out[i + 3] = Math.round((a / (ss * ss)) * 255);
    }
  }
  return out;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

const crc32 = (buf) => {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

const chunk = (type, data) => {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const head = Buffer.alloc(4);
  head.writeUInt32BE(data.length);
  const tail = Buffer.alloc(4);
  tail.writeUInt32BE(crc32(body));
  return Buffer.concat([head, body, tail]);
};

/**
 * Encodes RGBA pixels as a PNG file (8 bit, no interlace).
 * @param {number} width Width in pixels.
 * @param {number} height Height in pixels.
 * @param {Uint8Array} rgba Pixels, row by row.
 * @returns {Buffer} The PNG bytes.
 */
export function encodePng(width, height, rgba) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bit depth
  header[9] = 6; // colour type: RGBA
  const rows = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    rows[y * (width * 4 + 1)] = 0; // filter: none
    Buffer.from(rgba.buffer, rgba.byteOffset + y * width * 4, width * 4).copy(rows, y * (width * 4 + 1) + 1);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

/**
 * Writes icon16.png, icon32.png, icon48.png and icon128.png.
 * @param {string} dir Output directory, created if missing.
 * @returns {Promise<string[]>} The written file paths.
 */
export async function writeIcons(dir) {
  await mkdir(dir, { recursive: true });
  const files = [];
  for (const size of ICON_SIZES) {
    const file = join(dir, `icon${size}.png`);
    await writeFile(file, encodePng(size, size, renderIcon(size)));
    files.push(file);
  }
  return files;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const dir = process.argv[2] ? resolve(process.argv[2]) : join(root, 'icons');
  for (const file of await writeIcons(dir)) console.log('wrote', file);
}
