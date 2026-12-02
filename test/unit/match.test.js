import { describe, it, expect } from 'vitest';
import { buildIndex, lookup } from '../../src/core/match.js';
import { smallIndex as index, smallSnapshot } from '../fixtures/index.js';

describe('buildIndex', () => {
  it('keeps one entry per listed domain with its owner names', () => {
    expect(index.trackers.size).toBe(Object.keys(smallSnapshot.trackers).length);
    expect(index.trackers.get('hotjar.com')).toEqual({
      domain: 'hotjar.com',
      owner: 'Hotjar Ltd',
      displayName: 'Hotjar',
      category: 'replay',
      fingerprinting: 3
    });
  });

  it('skips a tracker whose owner id is invalid and tolerates an empty snapshot', () => {
    const idx = buildIndex({ owners: [], trackers: { 'a.com': [3, 'other', 0] } });
    expect(idx.trackers.size).toBe(0);
    expect(buildIndex(undefined).trackers.size).toBe(0);
  });
});

describe('lookup', () => {
  it('matches an exact domain', () => {
    expect(lookup('doubleclick.net', index).domain).toBe('doubleclick.net');
  });

  it('matches a subdomain and a deep subdomain', () => {
    expect(lookup('stats.g.doubleclick.net', index).domain).toBe('doubleclick.net');
    expect(lookup('a.b.c.d.google-analytics.com', index).owner).toBe('Google LLC');
  });

  it('prefers the longest listed suffix', () => {
    expect(lookup('fonts.googleapis.com', index).domain).toBe('fonts.googleapis.com');
    expect(lookup('x.fonts.googleapis.com', index).domain).toBe('fonts.googleapis.com');
    expect(lookup('maps.googleapis.com', index).domain).toBe('googleapis.com');
  });

  it('returns null for an unlisted host', () => {
    expect(lookup('example.org', index)).toBeNull();
    expect(lookup('', index)).toBeNull();
    expect(lookup(undefined, index)).toBeNull();
  });

  it('does not match a host that only ends with a listed name', () => {
    expect(lookup('notgoogle-analytics.com', index)).toBeNull();
    expect(lookup('xdoubleclick.net', index)).toBeNull();
    expect(lookup('www.notfacebook.com', index)).toBeNull();
  });

  it('does not match a parent of a listed domain', () => {
    expect(lookup('com', index)).toBeNull();
    expect(lookup('googleapis.net', index)).toBeNull();
  });

  it('ignores case and a trailing dot', () => {
    expect(lookup('WWW.Facebook.COM.', index).domain).toBe('facebook.com');
  });
});
