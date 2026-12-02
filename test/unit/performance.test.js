import { describe, it, expect } from 'vitest';
import { createPage, makeTabData } from '../fixtures/dom.js';
import { layoutProblems, barRect } from '../fixtures/layout-check.js';
import { buildScene } from '../../src/core/scene.js';
import { layoutEyes } from '../../src/core/layout.js';
import { createEyeLayer } from '../../src/content/eyes.js';
import { svgNamespace } from '../../src/content/dom.js';

// Task 26.1. The scene with the most eyes: 60 trackers plus the "others" eye.
const scene61 = () => buildScene(makeTabData(70));
const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

describe('performance budget, 61 eyes', () => {
  it('builds a scene of exactly 61 eyes', () => {
    const scene = scene61();
    expect(scene.eyes).toHaveLength(61);
    expect(scene.eyes.filter((e) => e.isOthers)).toHaveLength(1);
  });

  it.each([
    [1440, 900],
    [1024, 640]
  ])('lays out 61 eyes in under 50 ms at %i x %i (median of 7 runs)', (width, height) => {
    const scene = scene61();
    const items = scene.eyes.map((e) => ({ id: e.id, count: e.count }));
    const viewport = { width, height };
    const bar = barRect(viewport);
    layoutEyes(items, viewport, bar, 1); // warm-up: the first call pays for JIT compilation
    const times = [];
    let result;
    for (let seed = 2; seed < 9; seed += 1) {
      const start = performance.now();
      result = layoutEyes(items, viewport, bar, seed);
      times.push(performance.now() - start);
    }
    expect(median(times)).toBeLessThan(50);
    expect(result.eyes).toHaveLength(61);
    expect(layoutProblems(result, viewport, bar)).toEqual([]);
  });

  it('draws fewer than 40 SVG nodes per eye, group included', () => {
    const { document: doc } = createPage();
    const svgRoot = doc.createElementNS(svgNamespace(doc), 'svg');
    doc.body.append(svgRoot);
    const scene = scene61();
    const viewport = { width: 1440, height: 900 };
    const placements = layoutEyes(scene.eyes.map((e) => ({ id: e.id, count: e.count })), viewport, barRect(viewport), 1).eyes;
    const layer = createEyeLayer({ doc, svgRoot });
    const views = layer.render(scene.eyes, placements);
    expect(views).toHaveLength(61);
    for (const view of views) {
      expect(view.node.querySelectorAll('*').length + 1).toBeLessThan(40);
    }
  });
});
