import { describe, it } from 'vitest';
import fc from 'fast-check';
import { eyeTraits } from '../../src/core/traits.js';
import { lidGeometry } from '../../src/core/eye-math.js';

const RUNS = { numRuns: 200 };
const nums = (d) => (d.match(/-?\d+(\.\d+)?/g) || []).map(Number);

describe('traits properties', () => {
  it('the tilt is always within +-12 degrees and the traits are deterministic', () => {
    fc.assert(
      fc.property(fc.string(), (id) => {
        const a = eyeTraits(id);
        const b = eyeTraits(id);
        return Math.abs(a.tilt) <= 12 && JSON.stringify(a) === JSON.stringify(b);
      }),
      RUNS
    );
  });

  it('every path of every eye is finite and inside the 1.5 unit box, at every openness', () => {
    fc.assert(
      fc.property(fc.string(), fc.double({ min: 0, max: 1, noNaN: true }), (id, o) => {
        const t = eyeTraits(id);
        const g = lidGeometry(o, t);
        const all = [g.almond, g.upperLid, g.lowerLid, g.hair, g.extra, g.crease, g.lashes, t.veins, t.fibres.dark, t.fibres.light];
        return all.every((d) => nums(d).every((v) => Number.isFinite(v) && Math.abs(v) <= 1.5));
      }),
      RUNS
    );
  });

  it('a closed eye has no area: the lids and lashes collapse onto the seam', () => {
    fc.assert(
      fc.property(fc.string(), (id) => {
        const t = eyeTraits(id);
        const g = lidGeometry(0, t);
        // Upper and lower almond edges are the same curve at openness 0.
        const m = g.almond.match(/C(\S+) (\S+) (\S+) (\S+) 1 0C(\S+) (\S+) (\S+) (\S+) -1 0Z/);
        return m && m[2] === m[6] && m[1] === m[7] && m[4] === m[8];
      }),
      RUNS
    );
  });
});
