import { describe, it, expect } from 'vitest';
import { CATEGORIES, categoryInfo, plainWords, categoryLabel, formatCounter, counterState, eyeAriaLabel } from '../../src/core/describe.js';

const KEYS = ['advertising', 'analytics', 'replay', 'social', 'other'];

describe('CATEGORIES', () => {
  it('has exactly the five categories', () => {
    expect(Object.keys(CATEGORIES).sort()).toEqual([...KEYS].sort());
  });

  it('gives every category all fields', () => {
    for (const k of KEYS) {
      const c = CATEGORIES[k];
      expect(c.label).toMatch(/\S/);
      expect(c.plain).toMatch(/\S/);
      expect(c.iris).toMatch(/^#[0-9a-f]{6}$/);
      expect(['round', 'slit', 'oval', 'small']).toContain(c.pupil);
      expect(['spokes', 'rings', 'hatch', 'spokes-sparse', 'none']).toContain(c.striation);
    }
  });

  it('uses the plain-words sentences from R2.5', () => {
    expect(plainWords('advertising')).toBe('builds an advertising profile of you');
    expect(plainWords('analytics')).toBe('counts and studies visitors to this site');
    expect(plainWords('replay')).toBe('records where you move, click and type, like a replay of your visit');
    expect(plainWords('social')).toBe('connects this page to a social network');
    expect(plainWords('other')).toBe('its purpose is not listed');
  });

  it('shows the replay category as "session recording" and keeps the internal id', () => {
    expect(Object.keys(CATEGORIES)).toContain('replay');
    expect(CATEGORIES.replay.label).toBe('session recording');
    expect(categoryLabel('replay')).toBe('session recording');
  });

  it('uses the iris colors and pupil shapes of the visual steering', () => {
    expect([CATEGORIES.advertising.iris, CATEGORIES.advertising.pupil]).toEqual(['#b3402f', 'round']);
    expect([CATEGORIES.analytics.iris, CATEGORIES.analytics.pupil]).toEqual(['#c9a14a', 'round']);
    expect([CATEGORIES.replay.iris, CATEGORIES.replay.pupil]).toEqual(['#7a5cc2', 'slit']);
    expect([CATEGORIES.social.iris, CATEGORIES.social.pupil]).toEqual(['#3f8f8a', 'oval']);
    expect([CATEGORIES.other.iris, CATEGORIES.other.pupil]).toEqual(['#8b8577', 'small']);
  });

  it('never relies on color alone: shape or striation differs between categories that share a pupil', () => {
    expect(CATEGORIES.advertising.striation).not.toBe(CATEGORIES.analytics.striation);
  });

  it('falls back to "other" for unknown names', () => {
    expect(categoryInfo('nonsense')).toBe(CATEGORIES.other);
    expect(categoryLabel('nonsense')).toBe('other');
  });

  it('does not use alarming words', () => {
    for (const k of KEYS) expect(CATEGORIES[k].plain).not.toMatch(/malicious|danger|spy|steal/i);
  });
});

describe('formatCounter', () => {
  const s = (eyeCount, openCount, companyCount) => ({ eyeCount, openCount, companyCount });

  it('handles nothing found', () => {
    expect(formatCounter(s(0, 0, 0))).toBe('No known trackers contacted this page.');
  });

  it('handles one eye and one company', () => {
    expect(formatCounter(s(1, 1, 1))).toBe('1 eye on this page \u00b7 1 company');
  });

  it('handles many eyes open', () => {
    expect(formatCounter(s(37, 37, 12))).toBe('37 eyes on this page \u00b7 12 companies');
  });

  it('handles some closed', () => {
    expect(formatCounter(s(37, 30, 12))).toBe('30 of 37 eyes open \u00b7 12 companies');
    expect(formatCounter(s(2, 1, 1))).toBe('1 of 2 eyes open \u00b7 1 company');
  });

  it('handles all closed', () => {
    expect(formatCounter(s(37, 0, 12))).toBe('All 37 eyes are closed.');
    expect(formatCounter(s(2, 0, 2))).toBe('All 2 eyes are closed.');
    expect(formatCounter(s(1, 0, 1))).toBe('1 eye is closed.');
  });
});

describe('counterState', () => {
  it('names the four states', () => {
    expect(counterState({ eyeCount: 0, openCount: 0 })).toBe('none');
    expect(counterState({ eyeCount: 3, openCount: 3 })).toBe('open');
    expect(counterState({ eyeCount: 3, openCount: 1 })).toBe('some-closed');
    expect(counterState({ eyeCount: 3, openCount: 0 })).toBe('all-closed');
  });
});

describe('eyeAriaLabel', () => {
  it('follows the pattern in the visual steering', () => {
    expect(eyeAriaLabel({ displayName: 'Google', category: 'advertising', count: 23 })).toBe(
      'Google, advertising, 23 requests. Press Enter for details.'
    );
  });

  it('uses the singular and mentions a closed eye', () => {
    expect(eyeAriaLabel({ displayName: 'Hotjar', category: 'replay', count: 1, closed: true })).toBe(
      'Hotjar, session recording, 1 request, closed. Press Enter for details.'
    );
  });
});
