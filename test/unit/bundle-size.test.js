import { describe, it, expect } from 'vitest';
import { measureBundles, CODE_BUDGET, DATA_BUDGET } from '../../scripts/check-size.mjs';

// Task 26.2. Code is bundled JavaScript minus the inlined data snapshots (see design 2.5).
describe('bundle size budget', () => {
  it('keeps the bundled code under 150 KB and each data snapshot under 100 KB', async () => {
    const m = await measureBundles();
    expect(m.code).toBeLessThan(CODE_BUDGET);
    for (const s of m.snapshots) expect(s.bytes).toBeLessThan(DATA_BUDGET);
  });

  it('counts the inlined snapshots as data and not as code', async () => {
    const m = await measureBundles();
    const worker = m.files.find((f) => f.file === 'background/service-worker.js');
    expect(worker.data).toBeGreaterThan(100 * 1024);
    expect(worker.code).toBe(worker.total - worker.data);
    expect(worker.code).toBeLessThan(worker.total / 2);
    expect(m.files.find((f) => f.file === 'content/overlay.js').data).toBe(0);
  });

  it('reports every bundle', async () => {
    const m = await measureBundles();
    expect(m.files.map((f) => f.file).sort()).toEqual(['background/service-worker.js', 'content/overlay.js', 'popup/popup.js']);
    expect(m.code).toBe(m.files.reduce((sum, f) => sum + f.code, 0));
  });
});
