// Builds a prepared suffix list from the small fixture file, for tests.
import { readFileSync } from 'node:fs';
import { transformPsl } from '../../scripts/build-trackers.mjs';
import { buildPsl } from '../../src/core/domain.js';

export const miniPslSnapshot = transformPsl(
  readFileSync(new URL('./psl.mini.dat', import.meta.url), 'utf8')
);
export const miniPsl = buildPsl(miniPslSnapshot);
