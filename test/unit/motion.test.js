import { describe, it, expect, beforeEach } from 'vitest';
import { createMotion, TIMING } from '../../src/content/motion.js';
import { createEyeLayer } from '../../src/content/eyes.js';
import { mulberry32 } from '../../src/core/prng.js';
import { createPage } from '../fixtures/dom.js';
import { createFakeFrames } from '../fixtures/frames.js';
import { svgNamespace } from '../../src/content/dom.js';

let doc;
let svgRoot;
let frames;

beforeEach(() => {
  ({ document: doc } = createPage());
  svgRoot = doc.createElementNS(svgNamespace(doc), 'svg');
  doc.body.append(svgRoot);
  frames = createFakeFrames();
});

/** Builds n real eye views, radii spread from small to large, ready to animate. */
function setup(n, { reduced = false, rand = mulberry32(42), closed = [] } = {}) {
  const eyes = Array.from({ length: n }, (_, i) => ({ id: `e${i}`, displayName: `Eye ${i}`, category: 'advertising', count: i + 1, closed: closed.includes(i), isOthers: false }));
  const placements = eyes.map((_, i) => ({ cx: 100 + (i % 10) * 120, cy: 100 + Math.floor(i / 10) * 120, r: 18 + i * (72 / Math.max(1, n - 1)) }));
  const layer = createEyeLayer({ doc, svgRoot });
  const views = layer.render(eyes, placements, { startClosed: !reduced });
  const motion = createMotion({ views, requestFrame: frames.requestFrame, cancelFrame: frames.cancelFrame, rand, reducedMotion: reduced });
  return { views, motion, layer };
}

describe('the single loop', () => {
  it('uses one requestAnimationFrame callback at a time, however many eyes there are', () => {
    const { motion } = setup(61);
    motion.start();
    expect(frames.pending()).toBe(1);
    for (let i = 0; i < 30; i += 1) {
      frames.step();
      expect(frames.pending()).toBe(1);
    }
    motion.stop();
    expect(frames.pending()).toBe(0);
    expect(motion.isRunning()).toBe(false);
  });

  it('does not start twice', () => {
    const { motion } = setup(3);
    motion.start();
    motion.start();
    expect(frames.pending()).toBe(1);
  });
});

describe('opening', () => {
  it('starts every open eye with shut lids, then opens each within the timing bounds', () => {
    const { views, motion } = setup(20);
    motion.start();
    expect(views.every((v) => v.state.openness === 0)).toBe(true);
    const openedAt = new Array(views.length).fill(null);
    const startedAt = new Array(views.length).fill(null);
    frames.advance(6000, () => {
      const t = motion.debug.clock;
      views.forEach((v, i) => {
        if (startedAt[i] === null && v.state.openness > 0) startedAt[i] = t;
        if (openedAt[i] === null && v.state.openness >= 0.999) openedAt[i] = t;
      });
    });
    for (let i = 0; i < views.length; i += 1) {
      expect(startedAt[i]).toBeLessThanOrEqual(2500 + 40);
      const duration = openedAt[i] - startedAt[i];
      expect(duration).toBeGreaterThan(1000);
      expect(duration).toBeLessThanOrEqual(2400 + 60);
    }
    // Some eye may be mid-blink by now, so check the mode rather than the lid value.
    expect(motion.debug.anims.every((a) => a.mode === 'open')).toBe(true);
  });

  it('opens with ease-out: more than half open after a third of the time', () => {
    const { views, motion } = setup(1, { rand: () => 0 });
    motion.start();
    // A single eye has size rank 0.5, so rand 0 gives a delay of 750 ms and a duration of 1200 ms.
    frames.advance(750 + 400);
    expect(views[0].state.openness).toBeGreaterThan(0.6);
    expect(views[0].state.openness).toBeLessThan(1);
  });

  it('lets the biggest eyes open last, so the crowd builds', () => {
    const { views, motion } = setup(40);
    motion.start();
    const firstSeen = new Array(40).fill(null);
    frames.advance(5000, () => views.forEach((v, i) => { if (firstSeen[i] === null && v.state.openness > 0) firstSeen[i] = motion.debug.clock; }));
    const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
    expect(mean(firstSeen.slice(30))).toBeGreaterThan(mean(firstSeen.slice(0, 10)) + 500);
  });

  it('keeps closed eyes as a seam and never opens them', () => {
    const { views, motion } = setup(3, { closed: [1] });
    motion.start();
    frames.advance(8000);
    expect(views[1].state.openness).toBe(0);
    expect(views[1].state.fade).toBe(1);
    expect(views[0].state.openness).toBeGreaterThan(0.99);
  });
});

describe('blinking', () => {
  it('blinks each eye every 3 to 9 seconds, and never at the same moment as another eye', () => {
    const { views, motion } = setup(20);
    motion.start();
    frames.advance(60000);
    const log = motion.debug.blinkLog;
    const perEye = new Map();
    for (const { index, at } of log) {
      if (!perEye.has(index)) perEye.set(index, []);
      perEye.get(index).push(at);
    }
    expect(perEye.size).toBe(views.length);
    for (const times of perEye.values()) {
      expect(times.length).toBeGreaterThanOrEqual(4);
      for (let i = 1; i < times.length; i += 1) {
        const gap = times[i] - times[i - 1];
        // The gap includes the blink itself (140 ms, or up to about 530 ms for a double blink).
        expect(gap).toBeGreaterThanOrEqual(3000);
        expect(gap).toBeLessThanOrEqual(9000 + 540);
      }
    }
    const all = log.map((e) => e.at);
    expect(new Set(all).size).toBe(all.length);
  });

  it('shuts the lids during a blink for about 140 ms and opens them again', () => {
    const { views, motion } = setup(1, { rand: () => 0.3 });
    motion.start();
    const trace = [];
    // Open at about 2.3 s, then the first blink at about 7.1 s. Stop before the second one.
    frames.advance(9000, () => trace.push([motion.debug.clock, views[0].state.openness]));
    const shut = trace.filter(([t, o]) => t > 4000 && o < 0.5);
    expect(shut.length).toBeGreaterThan(0);
    expect(shut.length * (1000 / 60)).toBeLessThan(140);
    expect(views[0].state.openness).toBeGreaterThan(0.99);
  });

  it('does a slow double blink when the dice say so', () => {
    // rand 0.05 gives a double blink (below 1/8) and a delay of 3300 ms.
    const { views, motion } = setup(1, { rand: () => 0.05 });
    motion.start();
    const trace = [];
    frames.advance(9000, () => trace.push(views[0].state.openness));
    let dips = 0;
    for (let i = 1; i < trace.length; i += 1) if (trace[i - 1] >= 0.3 && trace[i] < 0.3) dips += 1;
    // Open at about 2.0 s, double blink at about 5.3 s, and the next one is more than 3 s later.
    expect(dips).toBe(2);
  });
});

describe('closing', () => {
  it('squeezes the lids shut in 400 ms, calls onDone once, then settles to half opacity with a wisp of dust', () => {
    const { views, motion } = setup(1, { rand: () => 0 });
    motion.start();
    frames.advance(2000);
    expect(views[0].state.openness).toBeGreaterThan(0.99);
    let done = 0;
    motion.closeEye(views[0], { onDone: () => { done += 1; } });
    frames.advance(200);
    expect(done).toBe(0);
    expect(views[0].state.openness).toBeLessThan(0.9);
    frames.advance(260);
    expect(done).toBe(1);
    expect(views[0].state.openness).toBe(0);
    expect(motion.isClosed(views[0])).toBe(true);
    let sawDust = false;
    frames.advance(1600, () => { if (views[0].state.dust >= 0) sawDust = true; });
    expect(sawDust).toBe(true);
    expect(views[0].state.fade).toBe(1);
    expect(views[0].state.dust).toBe(-1);
    frames.advance(20000);
    expect(views[0].state.openness).toBe(0);
    expect(done).toBe(1);
  });

  it('honors a start delay', () => {
    const { views, motion } = setup(2, { rand: () => 0 });
    motion.start();
    frames.advance(2000);
    motion.closeEye(views[0]);
    motion.closeEye(views[1], { delay: 120 });
    frames.advance(150);
    expect(views[0].state.openness).toBeLessThan(views[1].state.openness);
    frames.advance(600);
    expect(views.map((v) => v.state.openness)).toEqual([0, 0]);
  });

  it('calls onDone at once for an eye that is already closed', () => {
    const { views, motion } = setup(1, { closed: [0] });
    motion.start();
    let done = false;
    motion.closeEye(views[0], { onDone: () => { done = true; } });
    expect(done).toBe(true);
  });

  it('stops blinking once closing starts', () => {
    const { views, motion } = setup(1, { rand: () => 0.3 });
    motion.start();
    frames.advance(2000);
    motion.closeEye(views[0]);
    const trace = [];
    frames.advance(30000, () => trace.push(views[0].state.openness));
    expect(Math.max(...trace.slice(40))).toBe(0);
  });
});

describe('pausing', () => {
  it('stops the loop and freezes every timer while hidden, and resumes without a jump', () => {
    const { views, motion } = setup(5);
    motion.start();
    frames.advance(1000);
    const clockBefore = motion.debug.clock;
    const stateBefore = views.map((v) => v.state.openness);
    motion.pause();
    expect(frames.pending()).toBe(0);
    expect(motion.isRunning()).toBe(false);
    frames.advance(60000);
    expect(motion.debug.clock).toBe(clockBefore);
    expect(views.map((v) => v.state.openness)).toEqual(stateBefore);
    motion.resume();
    expect(frames.pending()).toBe(1);
    frames.step(60000);
    // The first frame after a pause adds no time, however long the page was hidden.
    expect(motion.debug.clock).toBe(clockBefore);
    frames.step();
    expect(motion.debug.clock).toBeGreaterThan(clockBefore);
  });

  it('caps a long frame so a stalled tab does not jump the animation', () => {
    const { motion } = setup(2);
    motion.start();
    frames.step();
    const before = motion.debug.clock;
    frames.step(10000);
    expect(motion.debug.clock - before).toBeLessThanOrEqual(TIMING.maxStepMs);
  });

  it('does not restart after stop', () => {
    const { motion } = setup(2);
    motion.start();
    motion.stop();
    motion.pause();
    motion.resume();
    expect(frames.pending()).toBe(0);
  });
});
