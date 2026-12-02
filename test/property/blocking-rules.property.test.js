import { describe, it } from 'vitest';
import fc from 'fast-check';
import { allocateRuleIds } from '../../src/core/blocking-rules.js';

const RUNS = { numRuns: 400 };
const domain = fc.stringMatching(/^[a-z]{1,5}\.(com|net)$/);
const domains = fc.array(domain, { maxLength: 30 });

describe('blocking-rules properties', () => {
  it('P17: ids are unique across any sequence of calls', () => {
    fc.assert(
      fc.property(fc.array(domains, { maxLength: 6 }), (calls) => {
        let state = { blocked: {}, nextId: 1 };
        for (const call of calls) state = allocateRuleIds(state.blocked, state.nextId, call);
        const ids = Object.values(state.blocked);
        return new Set(ids).size === ids.length && ids.every((id) => id >= 1 && id < state.nextId);
      }),
      RUNS
    );
  });

  it('P17: existing domains keep their id', () => {
    fc.assert(
      fc.property(domains, domains, (first, second) => {
        const a = allocateRuleIds({}, 1, first);
        const b = allocateRuleIds(a.blocked, a.nextId, second);
        return Object.entries(a.blocked).every(([d, id]) => b.blocked[d] === id);
      }),
      RUNS
    );
  });

  it('P17: repeating a call changes nothing', () => {
    fc.assert(
      fc.property(domains, domains, (first, second) => {
        const a = allocateRuleIds({}, 1, first);
        const b = allocateRuleIds(a.blocked, a.nextId, second);
        const c = allocateRuleIds(b.blocked, b.nextId, second);
        return JSON.stringify(c.blocked) === JSON.stringify(b.blocked) && c.nextId === b.nextId && c.added.length === 0;
      }),
      RUNS
    );
  });

  it('P17: every requested domain ends up with an id, and nextId counts exactly the new ones', () => {
    fc.assert(
      fc.property(domains, (ds) => {
        const r = allocateRuleIds({}, 10, ds);
        return ds.every((d) => Number.isInteger(r.blocked[d])) && r.nextId === 10 + new Set(ds).size;
      }),
      RUNS
    );
  });
});
