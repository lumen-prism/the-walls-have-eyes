import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  transform,
  transformPsl,
  mapCategory,
  serializeTrackers,
  serializePsl
} from '../../scripts/build-trackers.mjs';

const tds = JSON.parse(readFileSync(new URL('../fixtures/tds.mini.json', import.meta.url), 'utf8'));
const pslText = readFileSync(new URL('../fixtures/psl.mini.dat', import.meta.url), 'utf8');
const snap = transform(tds);
const cat = (domain) => snap.trackers[domain][1];

describe('mapCategory', () => {
  it.each([
    [['Advertising'], 0, 'advertising'],
    [['Action Pixels'], 0, 'advertising'],
    [['Ad Motivated Tracking'], 0, 'advertising'],
    [['Ad Fraud'], 0, 'advertising'],
    [['Analytics'], 0, 'analytics'],
    [['Third-Party Analytics Marketing'], 0, 'analytics'],
    [['Audience Measurement'], 0, 'analytics'],
    [['Social Network'], 0, 'social'],
    [['Social - Share'], 0, 'social'],
    [['Session Replay'], 0, 'replay'],
    [[], 3, 'replay'],
    [[], 2, 'other'],
    [['Embedded Content'], 3, 'replay'],
    [['Embedded Content'], 1, 'other'],
    [undefined, 0, 'other']
  ])('%j with fingerprinting %i is %s', (cats, fp, expected) => {
    expect(mapCategory(cats, fp)).toBe(expected);
  });
});

describe('transform: category rules on the fixture', () => {
  it('maps every advertising category', () => {
    for (const d of ['adsco.example', 'pixel.example', 'adtrack.example', 'adfraud.example']) {
      expect(cat(d)).toBe('advertising');
    }
  });

  it('maps every analytics category', () => {
    for (const d of ['stats.example', 'tagplus.example', 'meter.example']) expect(cat(d)).toBe('analytics');
  });

  it('applies the replay rule: Session Replay, or score 3 without advertising or analytics', () => {
    expect(cat('replay.example')).toBe('replay');
    expect(cat('fp3.example')).toBe('replay');
    expect(cat('fp3-ads.example')).toBe('advertising');
    expect(cat('fp3-stats.example')).toBe('analytics');
    expect(cat('fp3-fraud.example')).toBe('advertising');
    expect(cat('fp2.example')).toBe('other');
  });

  it('applies the precedence replay, social, analytics, advertising', () => {
    expect(cat('replay-social.example')).toBe('replay');
    expect(cat('social-ads.example')).toBe('social');
    expect(cat('stats-ads.example')).toBe('analytics');
  });

  it('puts unknown and missing categories into other', () => {
    for (const d of ['embed.example', 'malware.example', 'nocat0.example', 'nocat1.example']) {
      expect(cat(d)).toBe('other');
    }
  });

  it('lowercases domains and clamps the fingerprinting score to 0..3', () => {
    expect(snap.trackers['mixedcase.example']).toBeDefined();
    expect(snap.trackers['MixedCase.Example']).toBeUndefined();
    expect(snap.trackers['mixedcase.example'][2]).toBe(3);
  });
});

describe('transform: structure', () => {
  it('indexes owners, sorted by name, and every tracker points at a valid owner', () => {
    const names = snap.owners.map((o) => o.name);
    expect(names).toEqual([...names].sort());
    expect(new Set(names).size).toBe(names.length);
    for (const [, [id]] of Object.entries(snap.trackers)) {
      expect(snap.owners[id]).toBeDefined();
    }
    expect(snap.owners.find((o) => o.name === 'Adco Holdings, Inc.').displayName).toBe('Adco');
  });

  it('shares one owner entry between trackers of one company', () => {
    expect(snap.trackers['adsco.example'][0]).toBe(snap.trackers['pixel.example'][0]);
  });

  it('sorts tracker keys', () => {
    const keys = Object.keys(snap.trackers);
    expect(keys).toEqual([...keys].sort());
  });

  it('records version, upstream build and license', () => {
    expect(snap.version).toBe(1);
    expect(snap.source.build).toBe('abc123-def456');
    expect(snap.source.license).toBe('CC BY-NC-SA 4.0');
  });

  it('is byte-identical when run twice, even from a shuffled input', () => {
    const shuffled = { ...tds, trackers: Object.fromEntries(Object.entries(tds.trackers).reverse()) };
    const a = serializeTrackers(transform(tds));
    expect(serializeTrackers(transform(tds))).toBe(a);
    expect(serializeTrackers(transform(shuffled))).toBe(a);
  });

  it('writes valid JSON with no date or time strings', () => {
    const out = serializeTrackers(snap);
    expect(() => JSON.parse(out)).not.toThrow();
    expect(out).not.toMatch(/\d{4}-\d{2}-\d{2}/);
    expect(out).not.toMatch(/T\d{2}:\d{2}/);
    expect(out.endsWith('\n')).toBe(true);
  });
});

describe('transformPsl', () => {
  const psl = transformPsl(pslText);

  it('keeps only the ICANN section', () => {
    expect(JSON.stringify(psl.rules)).not.toContain('blogspot');
    expect(JSON.stringify(psl.rules)).not.toContain('github');
  });

  it('groups rules by last label and keeps wildcard and exception forms', () => {
    expect(psl.rules.uk).toEqual(['ac', 'co', 'gov', 'org']);
    expect(psl.rules.ck).toEqual(['!www', '*']);
    expect(psl.rules.jp).toEqual(['!city.kobe', '*.kobe', 'tokyo']);
  });

  it('drops bare TLD rules, which equal the default rule', () => {
    expect(psl.rules.com).toBeUndefined();
    expect(Object.values(psl.rules).flat()).not.toContain('');
  });

  it('converts internationalized rules to punycode', () => {
    expect(psl.rules.cn).toEqual(['com', 'xn--55qx5d']);
  });

  it('ignores text after whitespace on a rule line', () => {
    expect(psl.rules.au).toEqual(['com']);
  });

  it('records the upstream commit, version 1 and the license', () => {
    expect(psl.version).toBe(1);
    expect(psl.source.build).toBe('0123456789abcdef0123456789abcdef01234567');
    expect(psl.source.license).toBe('MPL-2.0');
  });

  it('sorts and is deterministic, with no timestamps', () => {
    const out = serializePsl(psl);
    expect(serializePsl(transformPsl(pslText))).toBe(out);
    expect(Object.keys(psl.rules)).toEqual(Object.keys(psl.rules).sort());
    expect(out).not.toMatch(/\d{4}-\d{2}-\d{2}/);
    expect(() => JSON.parse(out)).not.toThrow();
  });

  it('throws when the ICANN markers are missing', () => {
    expect(() => transformPsl('com\nuk\n')).toThrow(/ICANN/);
  });
});
