import { describe, it } from 'vitest';
import fc from 'fast-check';
import { emptyTab, recordRequest, summarize, recordVisit, alsoSeenAt, HISTORY_CAPS } from '../../src/core/aggregate.js';
import { smallIndex as index, smallSnapshot } from '../fixtures/index.js';

const RUNS = { numRuns: 300 };
const listed = Object.keys(smallSnapshot.trackers);
const requests = fc.array(fc.constantFrom(...listed), { maxLength: 80 });
const record = (domains) => domains.reduce((t, d) => recordRequest(t, d), emptyTab('page.example'));

describe('aggregate properties', () => {
  it('P7: any order of the same requests gives the same tab state', () => {
    fc.assert(
      fc.property(requests, fc.nat(), (reqs, seed) => {
        const shuffled = [...reqs].sort((a, b) => ((a.charCodeAt(0) * 31 + seed) % 7) - ((b.charCodeAt(0) * 31 + seed) % 7) || (a < b ? -1 : 1));
        const reversed = [...reqs].reverse();
        const base = record(reqs);
        return (
          JSON.stringify(sortKeys(record(shuffled).counts)) === JSON.stringify(sortKeys(base.counts)) &&
          JSON.stringify(sortKeys(record(reversed).counts)) === JSON.stringify(sortKeys(base.counts)) &&
          JSON.stringify(summarize(record(reversed), index, [])) === JSON.stringify(summarize(base, index, []))
        );
      }),
      RUNS
    );
  });

  it('P8: the counts sum to the number of requests recorded', () => {
    fc.assert(
      fc.property(requests, (reqs) => {
        const tab = record(reqs);
        const sum = Object.values(tab.counts).reduce((a, b) => a + b, 0);
        return sum === reqs.length && summarize(tab, index, []).requestCount === reqs.length;
      }),
      RUNS
    );
  });

  it('P8: trackers are sorted by count descending then domain ascending', () => {
    fc.assert(
      fc.property(requests, (reqs) => {
        const { trackers } = summarize(record(reqs), index, []);
        for (let i = 1; i < trackers.length; i += 1) {
          const a = trackers[i - 1];
          const b = trackers[i];
          if (a.count < b.count) return false;
          if (a.count === b.count && !(a.domain < b.domain)) return false;
        }
        return true;
      }),
      RUNS
    );
  });

  it('P8: openCount <= eyeCount and companies <= eyes, for any closed set', () => {
    fc.assert(
      fc.property(requests, fc.subarray(listed), (reqs, closed) => {
        const s = summarize(record(reqs), index, closed);
        const closedSeen = s.trackers.filter((t) => t.closed).length;
        return (
          s.openCount <= s.eyeCount &&
          s.companyCount <= s.eyeCount &&
          s.openCount + closedSeen === s.eyeCount &&
          s.companies.reduce((n, c) => n + c.domains.length, 0) === s.eyeCount
        );
      }),
      RUNS
    );
  });

  describe('P9: history caps', () => {
    const site = fc.stringMatching(/^[a-z]{1,6}\.(com|org)$/);
    const owner = fc.stringMatching(/^[A-Za-z][A-Za-z ]{0,8}$/);
    const visit = fc.record({ owners: fc.array(owner, { maxLength: 6 }), site });
    const visits = fc.array(visit, { maxLength: 60 });
    const smallCaps = { sitesPerOwner: 4, maxOwners: 5 };

    const replay = (list, caps) => list.reduce((h, v) => recordVisit(h, v.owners, v.site, caps), {});

    it('keeps at most 4 sites and 5 owners under small caps, with no duplicates', () => {
      fc.assert(
        fc.property(visits, (list) => {
          const h = replay(list, smallCaps);
          return (
            Object.keys(h).length <= smallCaps.maxOwners &&
            Object.values(h).every((sites) => sites.length <= smallCaps.sitesPerOwner && new Set(sites).size === sites.length)
          );
        }),
        RUNS
      );
    });

    it('keeps at most 20 sites and 500 owners under the real caps', () => {
      const many = fc.array(fc.record({ owners: fc.array(fc.string({ minLength: 1, maxLength: 6 }), { maxLength: 40 }), site }), { maxLength: 40 });
      fc.assert(
        fc.property(many, (list) => {
          const h = replay(list, HISTORY_CAPS);
          return Object.keys(h).length <= 500 && Object.values(h).every((s) => s.length <= 20);
        }),
        { numRuns: 200 }
      );
    });

    it('puts the newest site first for every owner of the latest visit', () => {
      fc.assert(
        fc.property(visits, visit, (list, last) => {
          // Owners beyond the cap are dropped by design, so only test visits that fit.
          fc.pre(last.owners.length > 0 && new Set(last.owners).size <= smallCaps.maxOwners);
          const h = recordVisit(replay(list, smallCaps), last.owners, last.site, smallCaps);
          return last.owners.every((o) => h[o] && h[o][0] === last.site);
        }),
        RUNS
      );
    });

    it('alsoSeenAt never returns the current site and never exceeds the limit', () => {
      fc.assert(
        fc.property(visits, owner, site, fc.integer({ min: 0, max: 8 }), (list, o, current, limit) => {
          const h = replay(list, HISTORY_CAPS);
          const r = alsoSeenAt(h, o, current, limit);
          const total = (h[o] || []).filter((s) => s !== current).length;
          return !r.sites.includes(current) && r.sites.length <= limit && r.sites.length + r.more === total;
        }),
        RUNS
      );
    });

    it('does not change its input', () => {
      fc.assert(
        fc.property(visits, visit, (list, v) => {
          const h = replay(list, smallCaps);
          const before = JSON.stringify(h);
          recordVisit(h, v.owners, v.site, smallCaps);
          return JSON.stringify(h) === before;
        }),
        RUNS
      );
    });
  });
});

function sortKeys(o) {
  return Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1)));
}
