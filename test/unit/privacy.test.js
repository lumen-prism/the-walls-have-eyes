import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));

/**
 * Removes // and block comments from JavaScript source while leaving string,
 * template and regex-free code intact. Strings are tracked so a "//" inside
 * a string is not mistaken for a comment.
 * @param {string} src
 * @returns {string}
 */
export function stripComments(src) {
  let out = '';
  let i = 0;
  let quote = null;
  while (i < src.length) {
    const c = src[i];
    const n = src[i + 1];
    if (quote) {
      out += c;
      if (c === '\\') {
        out += n ?? '';
        i += 2;
        continue;
      }
      if (c === quote) quote = null;
      i += 1;
    } else if (c === '/' && n === '/') {
      while (i < src.length && src[i] !== '\n') i += 1;
    } else if (c === '/' && n === '*') {
      i += 2;
      while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) i += 1;
      i += 2;
      out += ' ';
    } else {
      if (c === '"' || c === "'" || c === '`') quote = c;
      out += c;
      i += 1;
    }
  }
  return out;
}

export const FORBIDDEN = [
  { name: 'fetch(', re: /\bfetch\s*\(/ },
  { name: 'XMLHttpRequest', re: /XMLHttpRequest/ },
  { name: 'WebSocket', re: /WebSocket/ },
  { name: 'sendBeacon', re: /sendBeacon/ },
  { name: 'eval(', re: /\beval\s*\(/ },
  { name: 'new Function', re: /new\s+Function\b/ },
  { name: 'innerHTML', re: /innerHTML/ },
  { name: 'outerHTML', re: /outerHTML/ },
  { name: 'insertAdjacentHTML', re: /insertAdjacentHTML/ },
  { name: 'http(s) URL', re: /https?:\/\//i }
];

/**
 * Returns the names of forbidden patterns found in the code part of a source.
 * @param {string} src
 * @returns {string[]}
 */
export function scanSource(src) {
  const code = stripComments(src);
  return FORBIDDEN.filter((f) => f.re.test(code)).map((f) => f.name);
}

function walk(dir) {
  const files = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) files.push(...walk(full));
    else if (/\.(js|mjs)$/.test(name)) files.push(full);
  }
  return files;
}

describe('privacy guard: scanner', () => {
  it('flags each forbidden pattern', () => {
    expect(scanSource("fetch('x')")).toEqual(['fetch(']);
    expect(scanSource('new XMLHttpRequest()')).toEqual(['XMLHttpRequest']);
    expect(scanSource('new WebSocket(u)')).toEqual(['WebSocket']);
    expect(scanSource('navigator.sendBeacon(u)')).toEqual(['sendBeacon']);
    expect(scanSource('eval ("1")')).toEqual(['eval(']);
    expect(scanSource('new Function("return 1")')).toEqual(['new Function']);
    expect(scanSource('el.innerHTML = s')).toEqual(['innerHTML']);
    expect(scanSource("const u = 'https://example.com'")).toEqual(['http(s) URL']);
    expect(scanSource('const u = "http://example.com"')).toEqual(['http(s) URL']);
  });

  it('ignores patterns inside comments', () => {
    expect(scanSource('// fetch(x) and https://example.com\nconst a = 1;')).toEqual([]);
    expect(scanSource('/* innerHTML https://example.com */ const a = 1;')).toEqual([]);
    expect(scanSource('/**\n * @see https://example.com\n */\nexport const a = 1;')).toEqual([]);
  });

  it('does not treat // inside a string as a comment', () => {
    expect(scanSource("const u = 'https://example.com'; // fine")).toEqual(['http(s) URL']);
    expect(scanSource('const u = `a // b`; fetch(1)')).toEqual(['fetch(']);
  });

  it('does not flag lookalikes', () => {
    expect(scanSource('const retrieval = prefetch(1); medieval(2);')).toEqual([]);
    expect(scanSource("const t = 'websocket';")).toEqual([]);
  });
});

describe('privacy guard: src/', () => {
  const files = walk(join(root, 'src'));

  it('finds source files to scan', () => {
    expect(files.length).toBeGreaterThan(0);
  });

  for (const file of files) {
    it(`${relative(root, file)} has no forbidden patterns`, () => {
      expect(scanSource(readFileSync(file, 'utf8'))).toEqual([]);
    });
  }
});
