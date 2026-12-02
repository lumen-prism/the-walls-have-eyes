import { describe, it, expect } from 'vitest';
import { buildScene, OTHERS_ID } from '../../src/core/scene.js';

// Builds a summary like `summarize` would: sorted by count descending.
function summaryOf(n, { closedFrom = Infinity } = {}) {
  const trackers = Array.from({ length: n }, (_, i) => ({
    domain: `t${String(i).padStart(3, '0')}.example`,
    owner: `Owner ${i % 7}`,
    displayName: `O${i % 7}`,
    category: 'advertising',
    fingerprinting: 0,
    count: 1000 - i,
    closed: i >= closedFrom
  }));
  const owners = new Set(trackers.map((t) => t.owner));
  return {
    site: 'page.example',
    trackers,
    eyeCount: n,
    openCount: trackers.filter((t) => !t.closed).length,
    companyCount: owners.size
  };
}

describe('buildScene', () => {
  it('gives one eye per tracker under the cap, with no others eye', () => {
    const scene = buildScene(summaryOf(10));
    expect(scene.eyes).toHaveLength(10);
    expect(scene.eyes.some((e) => e.isOthers)).toBe(false);
    expect(scene.eyes[0]).toMatchObject({ id: 't000.example', owner: 'Owner 0', category: 'advertising', count: 1000, closed: false, domains: ['t000.example'], isOthers: false });
  });

  it('gives one eye per tracker at exactly 60', () => {
    const scene = buildScene(summaryOf(60));
    expect(scene.eyes).toHaveLength(60);
    expect(scene.eyes.some((e) => e.isOthers)).toBe(false);
  });

  it('adds an others eye at 61 trackers, with the one remaining member', () => {
    const scene = buildScene(summaryOf(61));
    expect(scene.eyes).toHaveLength(61);
    const others = scene.eyes[60];
    expect(others).toMatchObject({ id: OTHERS_ID, isOthers: true, category: 'other', count: 1000 - 60, owner: null });
    expect(others.members.map((m) => m.domain)).toEqual(['t060.example']);
    expect(others.domains).toEqual(['t060.example']);
  });

  it('folds the remainder of 100 trackers into one others eye with summed count and members', () => {
    const summary = summaryOf(100);
    const scene = buildScene(summary);
    expect(scene.eyes).toHaveLength(61);
    const others = scene.eyes.at(-1);
    expect(others.members).toHaveLength(40);
    expect(others.count).toBe(summary.trackers.slice(60).reduce((n, t) => n + t.count, 0));
    expect(others.domains).toEqual(summary.trackers.slice(60).map((t) => t.domain));
  });

  it('lists the companies of the others eye by request count', () => {
    const others = buildScene(summaryOf(100)).eyes.at(-1);
    const total = others.companies.reduce((n, c) => n + c.count, 0);
    expect(total).toBe(others.count);
    expect(others.companies.reduce((n, c) => n + c.domains.length, 0)).toBe(40);
    for (let i = 1; i < others.companies.length; i += 1) expect(others.companies[i - 1].count).toBeGreaterThanOrEqual(others.companies[i].count);
  });

  it('keeps the true counter numbers when trackers are folded', () => {
    const summary = summaryOf(100);
    const scene = buildScene(summary);
    expect(scene).toMatchObject({ eyeCount: 100, openCount: 100, companyCount: 7, site: 'page.example' });
  });

  it('marks the others eye closed only when every member is closed', () => {
    expect(buildScene(summaryOf(100, { closedFrom: 60 })).eyes.at(-1).closed).toBe(true);
    expect(buildScene(summaryOf(100, { closedFrom: 61 })).eyes.at(-1).closed).toBe(false);
    expect(buildScene(summaryOf(100, { closedFrom: 99 })).eyes.at(-1).closed).toBe(false);
  });

  it('lists sibling domains of the same company across the whole page, including hidden ones', () => {
    const summary = summaryOf(70);
    const scene = buildScene(summary);
    const first = scene.eyes[0]; // Owner 0: indexes 0, 7, 14 ... 63
    expect(first.siblings).not.toContain(first.id);
    expect(first.siblings).toContain('t007.example');
    expect(first.siblings).toContain('t063.example');
    expect(first.siblings).toHaveLength(10 - 1);
  });

  it('handles an empty summary', () => {
    const scene = buildScene({ site: 's', trackers: [], eyeCount: 0, openCount: 0, companyCount: 0 });
    expect(scene.eyes).toEqual([]);
  });

  it('honours a custom cap', () => {
    expect(buildScene(summaryOf(10), 3).eyes).toHaveLength(4);
  });
});
