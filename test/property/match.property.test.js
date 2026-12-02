import { describe, it } from 'vitest';
import fc from 'fast-check';
import { buildIndex, lookup } from '../../src/core/match.js';

const RUNS = { numRuns: 400 };

const label = fc.stringMatching(/^[a-z][a-z0-9]{0,5}$/);
const domain = fc.array(label, { minLength: 2, maxLength: 3 }).map((l) => l.join('.'));
const category = fc.constantFrom('advertising', 'analytics', 'replay', 'social', 'other');

// A random dataset: up to 12 domains, each owned by one of 4 owners.
const dataset = fc
  .uniqueArray(fc.tuple(domain, fc.integer({ min: 0, max: 3 }), category), {
    selector: ([d]) => d,
    minLength: 1,
    maxLength: 12
  })
  .map((rows) => {
    const owners = [0, 1, 2, 3].map((i) => ({ name: `Owner ${i}`, displayName: `O${i}` }));
    const trackers = {};
    for (const [d, o, c] of rows) trackers[d] = [o, c, 0];
    return { snapshot: { version: 1, owners, trackers }, listed: Object.keys(trackers) };
  });

const prefix = fc.array(label, { minLength: 0, maxLength: 3 }).map((l) => l.join('.'));
const withPrefix = (p, d) => (p ? `${p}.${d}` : d);

// Reference implementation: all listed domains that are label-aligned suffixes of the host.
const suffixesOf = (host, listed) => listed.filter((d) => host === d || host.endsWith(`.${d}`));

describe('match properties', () => {
  it('P4: extra leading labels keep the owner unless a more specific listed domain exists', () => {
    fc.assert(
      fc.property(dataset, fc.nat(), prefix, ({ snapshot, listed }, pick, p) => {
        const index = buildIndex(snapshot);
        const d = listed[pick % listed.length];
        const host = withPrefix(p, d);
        const hit = lookup(host, index);
        if (!hit) return false;
        const moreSpecific = suffixesOf(host, listed).filter((x) => x !== d && x.endsWith(`.${d}`));
        if (moreSpecific.length === 0) return hit.owner === lookup(d, index).owner && hit.domain === d;
        return hit.domain.endsWith(`.${d}`);
      }),
      RUNS
    );
  });

  it('P5: lookup returns the longest listed suffix of the host', () => {
    fc.assert(
      fc.property(dataset, fc.nat(), prefix, ({ snapshot, listed }, pick, p) => {
        const index = buildIndex(snapshot);
        const host = withPrefix(p, listed[pick % listed.length]);
        const longest = suffixesOf(host, listed).sort((a, b) => b.length - a.length)[0];
        return lookup(host, index).domain === longest;
      }),
      RUNS
    );
  });

  it('P6: a host with no listed suffix gives null', () => {
    fc.assert(
      fc.property(dataset, domain, ({ snapshot, listed }, host) => {
        fc.pre(suffixesOf(host, listed).length === 0);
        return lookup(host, buildIndex(snapshot)) === null;
      }),
      RUNS
    );
  });

  it('P6: gluing text onto the front of a listed name without a dot never matches it', () => {
    fc.assert(
      fc.property(dataset, fc.nat(), label, ({ snapshot, listed }, pick, glue) => {
        const d = listed[pick % listed.length];
        const host = `${glue}${d}`;
        const hit = lookup(host, buildIndex(snapshot));
        return hit === null || hit.domain !== d;
      }),
      RUNS
    );
  });
});
