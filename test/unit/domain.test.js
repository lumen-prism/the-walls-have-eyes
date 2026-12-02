import { describe, it, expect } from 'vitest';
import { normalizeHost, buildPsl, etld1, isThirdParty, isPublicSuffix } from '../../src/core/domain.js';
import { miniPsl as psl } from '../fixtures/psl.js';

describe('normalizeHost', () => {
  it('lowercases, trims and strips trailing dots', () => {
    expect(normalizeHost('WWW.Example.COM.')).toBe('www.example.com');
    expect(normalizeHost('  example.com  ')).toBe('example.com');
    expect(normalizeHost('example.com..')).toBe('example.com');
  });

  it('removes IPv6 brackets', () => {
    expect(normalizeHost('[::1]')).toBe('::1');
  });

  it('returns an empty string for empty or non-string input', () => {
    expect(normalizeHost('')).toBe('');
    expect(normalizeHost(undefined)).toBe('');
    expect(normalizeHost(42)).toBe('');
  });
});

describe('buildPsl', () => {
  it('turns grouped rules into normal, wildcard and exception sets', () => {
    const p = buildPsl({ rules: { uk: ['co'], ck: ['!www', '*'], jp: ['*.kobe', '!city.kobe'] } });
    expect([...p.normal]).toEqual(['co.uk']);
    expect([...p.wildcard].sort()).toEqual(['ck', 'kobe.jp']);
    expect([...p.exception].sort()).toEqual(['city.kobe.jp', 'www.ck']);
  });

  it('tolerates an empty snapshot', () => {
    expect(etld1('a.example.com', buildPsl({ rules: {} }))).toBe('example.com');
    expect(etld1('a.example.com', buildPsl(undefined))).toBe('example.com');
  });
});

describe('etld1', () => {
  it('handles ordinary and multi-label suffixes', () => {
    expect(etld1('example.com', psl)).toBe('example.com');
    expect(etld1('www.example.com', psl)).toBe('example.com');
    expect(etld1('a.b.example.co.uk', psl)).toBe('example.co.uk');
    expect(etld1('example.co.uk', psl)).toBe('example.co.uk');
  });

  it('uses the default rule for unlisted top-level domains', () => {
    expect(etld1('a.b.example.unlisted', psl)).toBe('example.unlisted');
  });

  it('handles wildcard rules', () => {
    // *.ck makes "a.ck" a public suffix, so the registrable domain has one more label.
    expect(etld1('x.a.ck', psl)).toBe('x.a.ck');
    expect(etld1('y.x.a.ck', psl)).toBe('x.a.ck');
    expect(etld1('a.ck', psl)).toBe('a.ck');
  });

  it('handles exception rules', () => {
    // !www.ck makes "www.ck" a registrable domain under the public suffix "ck".
    expect(etld1('www.ck', psl)).toBe('www.ck');
    expect(etld1('sub.www.ck', psl)).toBe('www.ck');
    expect(etld1('city.kobe.jp', psl)).toBe('city.kobe.jp');
    expect(etld1('a.city.kobe.jp', psl)).toBe('city.kobe.jp');
    expect(etld1('a.kobe.jp', psl)).toBe('a.kobe.jp');
  });

  it('handles an internationalized suffix in punycode', () => {
    expect(etld1('shop.xn--55qx5d.cn', psl)).toBe('shop.xn--55qx5d.cn');
    expect(etld1('a.shop.xn--55qx5d.cn', psl)).toBe('shop.xn--55qx5d.cn');
  });

  it('returns IPv4 and IPv6 literals unchanged', () => {
    expect(etld1('192.168.0.1', psl)).toBe('192.168.0.1');
    expect(etld1('[2001:db8::1]', psl)).toBe('2001:db8::1');
    expect(etld1('::1', psl)).toBe('::1');
  });

  it('treats single-label hosts as their own site', () => {
    expect(etld1('localhost', psl)).toBe('localhost');
    expect(etld1('intranet', psl)).toBe('intranet');
  });

  it('handles trailing dots and uppercase', () => {
    expect(etld1('WWW.Example.CO.UK.', psl)).toBe('example.co.uk');
  });

  it('returns an empty string for an empty host', () => {
    expect(etld1('', psl)).toBe('');
  });

  it('returns a public suffix itself', () => {
    expect(etld1('co.uk', psl)).toBe('co.uk');
    expect(etld1('com', psl)).toBe('com');
  });
});

describe('isPublicSuffix', () => {
  it('recognizes suffixes and registrable domains', () => {
    expect(isPublicSuffix('co.uk', psl)).toBe(true);
    expect(isPublicSuffix('com', psl)).toBe(true);
    expect(isPublicSuffix('example.co.uk', psl)).toBe(false);
    expect(isPublicSuffix('a.ck', psl)).toBe(true);
    expect(isPublicSuffix('www.ck', psl)).toBe(false);
    expect(isPublicSuffix('10.0.0.1', psl)).toBe(false);
    expect(isPublicSuffix('', psl)).toBe(false);
  });
});

describe('isThirdParty', () => {
  it('is false for the same site and its subdomains', () => {
    expect(isThirdParty('cdn.example.com', 'www.example.com', psl)).toBe(false);
    expect(isThirdParty('example.com', 'example.com', psl)).toBe(false);
  });

  it('is true for different registrable domains', () => {
    expect(isThirdParty('tracker.example.net', 'www.example.com', psl)).toBe(true);
    expect(isThirdParty('a.example.co.uk', 'b.other.co.uk', psl)).toBe(true);
  });

  it('is false when either host is empty', () => {
    expect(isThirdParty('', 'example.com', psl)).toBe(false);
    expect(isThirdParty('example.com', '', psl)).toBe(false);
  });

  it('counts a wildcard child as a different site (counterexample found by P3)', () => {
    // *.kobe.jp makes "a.kobe.jp" a public suffix, so it is not a subdomain of the site "kobe.jp".
    expect(isPublicSuffix('kobe.jp', psl)).toBe(false);
    expect(isPublicSuffix('a.kobe.jp', psl)).toBe(true);
    expect(isThirdParty('a.kobe.jp', 'kobe.jp', psl)).toBe(true);
  });

  it('compares IP literals as whole sites', () => {
    expect(isThirdParty('10.0.0.1', '10.0.0.2', psl)).toBe(true);
    expect(isThirdParty('10.0.0.1', '10.0.0.1', psl)).toBe(false);
  });
});
