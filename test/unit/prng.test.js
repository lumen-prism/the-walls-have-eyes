import { describe, it, expect } from 'vitest';
import { mulberry32, hashString } from '../../src/core/prng.js';

describe('mulberry32', () => {
  it('gives fixed values for fixed seeds', () => {
    const r = mulberry32(42);
    expect([r(), r(), r(), r()]).toEqual([0.6011037519201636, 0.44829055899754167, 0.8524657934904099, 0.6697340414393693]);
    const z = mulberry32(0);
    expect([z(), z()]).toEqual([0.26642920868471265, 0.0003297457005828619]);
  });

  it('gives different sequences for different seeds', () => {
    expect(mulberry32(1)()).not.toBe(mulberry32(2)());
  });

  it('reduces seeds to unsigned 32-bit values', () => {
    expect(mulberry32(-1)()).toBe(mulberry32(4294967295)());
    expect(mulberry32(2 ** 32 + 5)()).toBe(mulberry32(5)());
  });
});

describe('hashString', () => {
  it('matches the standard FNV-1a 32-bit vectors', () => {
    expect(hashString('')).toBe(0x811c9dc5);
    expect(hashString('a')).toBe(0xe40c292c);
    expect(hashString('foobar')).toBe(0xbf9cf968);
  });

  it('hashes a host name to a fixed value', () => {
    expect(hashString('example.com')).toBe(1125968678);
  });

  it('handles non-ASCII text without throwing', () => {
    const h = hashString('公司.cn');
    expect(Number.isInteger(h) && h >= 0 && h < 2 ** 32).toBe(true);
  });
});
