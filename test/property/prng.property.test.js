import { describe, it } from 'vitest';
import fc from 'fast-check';
import { mulberry32, hashString } from '../../src/core/prng.js';

const RUNS = { numRuns: 300 };

describe('prng properties', () => {
  it('mulberry32 outputs are in [0, 1)', () => {
    fc.assert(
      fc.property(fc.integer(), fc.integer({ min: 1, max: 200 }), (seed, n) => {
        const r = mulberry32(seed);
        for (let i = 0; i < n; i += 1) {
          const v = r();
          if (!(v >= 0 && v < 1)) return false;
        }
        return true;
      }),
      RUNS
    );
  });

  it('the same seed gives the same sequence', () => {
    fc.assert(
      fc.property(fc.integer(), (seed) => {
        const a = mulberry32(seed);
        const b = mulberry32(seed);
        for (let i = 0; i < 50; i += 1) if (a() !== b()) return false;
        return true;
      }),
      RUNS
    );
  });

  it('hashString is deterministic and an unsigned 32-bit integer', () => {
    fc.assert(
      fc.property(fc.string({ unit: 'binary' }), (s) => {
        const h = hashString(s);
        return h === hashString(s) && Number.isInteger(h) && h >= 0 && h < 2 ** 32;
      }),
      RUNS
    );
  });
});
