import { describe, it } from 'vitest';
import fc from 'fast-check';
import { formatCounter } from '../../src/core/describe.js';

const RUNS = { numRuns: 500 };

// eyes >= 1, 0 <= open <= eyes, 1 <= companies <= eyes
const summary = fc
  .integer({ min: 1, max: 5000 })
  .chain((eyeCount) =>
    fc.record({
      eyeCount: fc.constant(eyeCount),
      openCount: fc.integer({ min: 0, max: eyeCount }),
      companyCount: fc.integer({ min: 1, max: eyeCount })
    })
  );

describe('formatCounter properties', () => {
  it('P18: always includes the true eye number, and the company number unless all eyes are closed', () => {
    fc.assert(
      fc.property(summary, (s) => {
        const text = formatCounter(s);
        const hasEyes = new RegExp(`(^|\\D)${s.eyeCount}( |\\.)`).test(text);
        const hasCompanies = new RegExp(`\\b${s.companyCount} compan(y|ies)\\b`).test(text);
        return hasEyes && (s.openCount === 0 || hasCompanies);
      }),
      RUNS
    );
  });

  it('P18: uses singular forms for 1 and plural otherwise', () => {
    fc.assert(
      fc.property(summary, (s) => {
        const text = formatCounter(s);
        if (/\b1 eyes\b/.test(text) || /\b1 companies\b/.test(text)) return false;
        if (/\b([02-9]|\d{2,}) eye\b/.test(text) || /\b([02-9]|\d{2,}) company\b/.test(text)) return false;
        return true;
      }),
      RUNS
    );
  });

  it('P18: the nothing-found text appears only when there are no eyes', () => {
    fc.assert(fc.property(summary, (s) => !/No known/.test(formatCounter(s))), RUNS);
    const none = { eyeCount: 0, openCount: 0, companyCount: 0 };
    if (formatCounter(none) !== 'No known trackers contacted this page.') throw new Error('empty state text changed');
  });
});
