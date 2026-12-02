import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const text = readFileSync(new URL('../../src/data/ATTRIBUTION.md', import.meta.url), 'utf8');

describe('src/data/ATTRIBUTION.md', () => {
  it.each(['DuckDuckGo', 'CC BY-NC-SA 4.0', 'Public Suffix List', 'MPL-2.0'])('mentions %s', (s) => {
    expect(text).toContain(s);
  });

  it('gives the source URLs, the changes made and the non-commercial note', () => {
    expect(text).toContain('https://staticcdn.duckduckgo.com/trackerblocking/v6/current/extension-tds.json');
    expect(text).toContain('https://publicsuffix.org/list/public_suffix_list.dat');
    expect(text).toMatch(/Changes made/);
    expect(text).toMatch(/Non-commercial/);
  });
});
