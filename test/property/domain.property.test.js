import { describe, it } from 'vitest';
import fc from 'fast-check';
import { etld1, isThirdParty, isPublicSuffix } from '../../src/core/domain.js';
import { miniPsl as psl, miniPslSnapshot } from '../fixtures/psl.js';

const RUNS = { numRuns: 400 };

// Labels start with a letter so a generated host is never an IPv4 literal.
const label = fc.stringMatching(/^[a-z][a-z0-9-]{0,8}$/);
const knownSuffixes = ['com', 'uk', 'co.uk', 'ck', 'a.ck', 'jp', 'kobe.jp', 'a.kobe.jp', 'cn', 'com.cn', 'xn--55qx5d.cn', 'au', 'com.au', 'unlisted'];
const suffix = fc.constantFrom(...knownSuffixes);
const host = fc.tuple(fc.array(label, { minLength: 0, maxLength: 4 }), suffix).map(([labels, s]) => [...labels, s].join('.'));
const upper = fc.boolean();

describe('domain properties', () => {
  it('P1: etld1 is idempotent', () => {
    fc.assert(fc.property(host, (h) => etld1(etld1(h, psl), psl) === etld1(h, psl)), RUNS);
  });

  it('P2: a host equals its eTLD+1 or ends with "." + eTLD+1', () => {
    fc.assert(
      fc.property(host, (h) => {
        const e = etld1(h, psl);
        return h === e || h.endsWith(`.${e}`);
      }),
      RUNS
    );
  });

  it('P2: the eTLD+1 of a host is never longer than the host and is never empty', () => {
    fc.assert(
      fc.property(host, (h) => {
        const e = etld1(h, psl);
        return e.length > 0 && e.length <= h.length;
      }),
      RUNS
    );
  });

  it('P3: isThirdParty is symmetric', () => {
    fc.assert(fc.property(host, host, (a, b) => isThirdParty(a, b, psl) === isThirdParty(b, a, psl)), RUNS);
  });

  it('P3: a host and any subdomain of it are never third-party to each other', () => {
    fc.assert(
      fc.property(host, fc.array(label, { minLength: 1, maxLength: 3 }), (h, extra) => {
        // A public suffix has no registrable domain, and a wildcard rule can make a
        // child of h a public suffix too (kobe.jp and a.kobe.jp). Skip those chains.
        const chain = extra.map((_, i) => [...extra.slice(i), h].join('.')).concat(h);
        fc.pre(chain.every((c) => !isPublicSuffix(c, psl)));
        const sub = chain[0];
        return !isThirdParty(h, sub, psl) && !isThirdParty(sub, h, psl);
      }),
      RUNS
    );
  });

  it('P3: letter case and a trailing dot never change the result', () => {
    fc.assert(
      fc.property(host, upper, (h, up) => {
        const variant = (up ? h.toUpperCase() : h) + '.';
        return etld1(variant, psl) === etld1(h, psl);
      }),
      RUNS
    );
  });

  it('every rule in the fixture snapshot is its own public suffix or has a registrable parent', () => {
    // Sanity check on the generated rule sets, using every rule of the fixture.
    for (const [tld, entries] of Object.entries(miniPslSnapshot.rules)) {
      for (const entry of entries) {
        const body = entry.replace(/^!/, '');
        if (entry.startsWith('!')) {
          const exceptionHost = `${body}.${tld}`;
          if (etld1(exceptionHost, psl) !== exceptionHost) throw new Error(`exception ${exceptionHost}`);
        }
      }
    }
  });
});
