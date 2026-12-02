import { describe, it } from 'vitest';
import fc from 'fast-check';
import { buildScene } from '../../src/core/scene.js';

const tracker = (i, count, closed, owner) => ({
  domain: `d${i}.example`,
  owner: `Owner ${owner}`,
  displayName: `O${owner}`,
  category: 'other',
  fingerprinting: 0,
  count,
  closed
});

const summary = fc
  .array(fc.tuple(fc.integer({ min: 1, max: 5000 }), fc.boolean(), fc.integer({ min: 0, max: 9 })), { maxLength: 150 })
  .map((rows) => {
    const trackers = rows
      .map(([count, closed, owner], i) => tracker(i, count, closed, owner))
      .sort((a, b) => b.count - a.count || (a.domain < b.domain ? -1 : 1));
    return {
      site: 'p.example',
      trackers,
      eyeCount: trackers.length,
      openCount: trackers.filter((t) => !t.closed).length,
      companyCount: new Set(trackers.map((t) => t.owner)).size
    };
  });

describe('scene properties', () => {
  it('P14: at most 61 eyes, and 61 only when more than 60 trackers were seen', () => {
    fc.assert(
      fc.property(summary, (s) => {
        const { eyes } = buildScene(s);
        return eyes.length <= 61 && eyes.length === Math.min(s.trackers.length, 60) + (s.trackers.length > 60 ? 1 : 0);
      }),
      { numRuns: 300 }
    );
  });

  it('P14: the sum of eye counts equals the sum of tracker counts', () => {
    fc.assert(
      fc.property(summary, (s) => {
        const eyes = buildScene(s).eyes;
        return eyes.reduce((n, e) => n + e.count, 0) === s.trackers.reduce((n, t) => n + t.count, 0);
      }),
      { numRuns: 300 }
    );
  });

  it('P14: the 60 shown are the 60 largest, and every tracker is in exactly one eye', () => {
    fc.assert(
      fc.property(summary, (s) => {
        const eyes = buildScene(s).eyes;
        const singles = eyes.filter((e) => !e.isOthers);
        const others = eyes.find((e) => e.isOthers);
        const minShown = Math.min(...singles.map((e) => e.count));
        const maxHidden = others ? Math.max(...others.members.map((m) => m.count)) : -Infinity;
        const covered = eyes.flatMap((e) => e.domains);
        return minShown >= maxHidden && covered.length === s.trackers.length && new Set(covered).size === s.trackers.length;
      }),
      { numRuns: 300 }
    );
  });

  it('P14: the others eye is closed exactly when all its members are closed', () => {
    fc.assert(
      fc.property(summary, (s) => {
        const others = buildScene(s).eyes.find((e) => e.isOthers);
        return !others || others.closed === others.members.every((m) => m.closed);
      }),
      { numRuns: 300 }
    );
  });
});
