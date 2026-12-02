import { describe, it, expect } from 'vitest';
import { allocateRuleIds, buildRule, BLOCKED_RESOURCE_TYPES } from '../../src/core/blocking-rules.js';

describe('allocateRuleIds', () => {
  it('gives new domains consecutive ids from nextId', () => {
    const r = allocateRuleIds({}, 1, ['a.com', 'b.com']);
    expect(r).toEqual({ blocked: { 'a.com': 1, 'b.com': 2 }, nextId: 3, added: ['a.com', 'b.com'] });
  });

  it('lets existing domains keep their id and only allocates for new ones', () => {
    const r = allocateRuleIds({ 'a.com': 1, 'b.com': 2 }, 3, ['b.com', 'c.com']);
    expect(r.blocked).toEqual({ 'a.com': 1, 'b.com': 2, 'c.com': 3 });
    expect(r.nextId).toBe(4);
    expect(r.added).toEqual(['c.com']);
  });

  it('is a no-op when called again with the same domains', () => {
    const first = allocateRuleIds({}, 1, ['a.com', 'b.com']);
    const second = allocateRuleIds(first.blocked, first.nextId, ['a.com', 'b.com']);
    expect(second.blocked).toEqual(first.blocked);
    expect(second.nextId).toBe(first.nextId);
    expect(second.added).toEqual([]);
  });

  it('treats a repeated domain within one call once', () => {
    const r = allocateRuleIds({}, 5, ['a.com', 'a.com']);
    expect(r.blocked).toEqual({ 'a.com': 5 });
    expect(r.nextId).toBe(6);
  });

  it('never reuses an id even after a domain was removed', () => {
    const r = allocateRuleIds({ 'b.com': 2 }, 3, ['a.com']);
    expect(r.blocked['a.com']).toBe(3);
  });

  it('does not modify its input', () => {
    const blocked = { 'a.com': 1 };
    allocateRuleIds(blocked, 2, ['b.com']);
    expect(blocked).toEqual({ 'a.com': 1 });
  });

  it('is not fooled by domains named like object prototype keys', () => {
    const r = allocateRuleIds({}, 1, ['constructor', 'toString']);
    expect(r.blocked.constructor).toBe(1);
    expect(r.blocked.toString).toBe(2);
  });
});

describe('buildRule', () => {
  const rule = buildRule('tracker.example', 7);

  it('has the shape from design 3.3', () => {
    expect(rule).toEqual({
      id: 7,
      priority: 1,
      action: { type: 'block' },
      condition: {
        requestDomains: ['tracker.example'],
        domainType: 'thirdParty',
        resourceTypes: ['sub_frame', 'stylesheet', 'script', 'image', 'font', 'object', 'xmlhttprequest', 'ping', 'csp_report', 'media', 'websocket', 'other']
      }
    });
  });

  it('applies to third-party requests only and never blocks main_frame', () => {
    expect(rule.condition.domainType).toBe('thirdParty');
    expect(rule.condition.resourceTypes).not.toContain('main_frame');
  });

  it('returns a fresh resourceTypes array each time', () => {
    const a = buildRule('a.com', 1);
    a.condition.resourceTypes.push('main_frame');
    expect(buildRule('b.com', 2).condition.resourceTypes).not.toContain('main_frame');
    expect(BLOCKED_RESOURCE_TYPES).not.toContain('main_frame');
  });
});
