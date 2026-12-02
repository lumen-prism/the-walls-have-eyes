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
function setup(n, { reduced = false, rand = mulberry32(42), closed = [], flat = false } = {}) {
  const eyes = Array.from({ length: n }, (_, i) => ({ id: `e${i}`, displayName: `Eye ${i}`, category: 'advertising', count: i + 1, closed: closed.includes(i), isOthers: false }));
  const placements = eyes.map((_, i) => ({ cx: 100 + (i % 10) * 120, cy: 100 + Math.floor(i / 10) * 120, r: 18 + i * (72 / Math.max(1, n - 1)) }));
  const layer = createEyeLayer({ doc, svgRoot });
  const views = layer.render(eyes, placements, { startClosed: !reduced });
  // `flat` removes each eye's own tilt and follow speed, for tests that check exact numbers.
  if (flat) for (const v of views) Object.assign(v.traits, { tilt: 0, followLerp: 0.12 });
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
    frames.advance(3000);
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

const inEllipse = (v) => (v.state.lookX / 0.32) ** 2 + (v.state.lookY / 0.18) ** 2 <= 1 + 1e-9;

describe('pupil tracking', () => {
  it('keeps every pupil inside its ellipse for synthetic pointer events', () => {
    const { views, motion } = setup(20, { rand: mulberry32(5) });
    motion.start();
    const pointerRand = mulberry32(99);
    frames.advance(2500);
    frames.advance(20000, (i) => {
      // A new pointer position every few frames, some very far away and some on top of an eye.
      if (i % 3 === 0) {
        const far = pointerRand() < 0.2;
        const x = far ? (pointerRand() - 0.5) * 1e6 : pointerRand() * 1500;
        const y = far ? (pointerRand() - 0.5) * 1e6 : pointerRand() * 900;
        motion.setPointer(x, y);
      }
      for (const v of views) expect(inEllipse(v)).toBe(true);
    });
  });

  it('moves toward the cursor by about 12% per frame, and settles at the clamp', () => {
    const { views, motion } = setup(1, { rand: () => 0, flat: true });
    motion.start();
    frames.advance(3000);
    motion.setPointer(100000, views[0].state.cy);
    const before = views[0].state.lookX;
    frames.step();
    const afterOne = views[0].state.lookX;
    expect(afterOne - before).toBeCloseTo((0.32 - before) * 0.12, 2);
    frames.advance(1500);
    expect(views[0].state.lookX).toBeCloseTo(0.32, 2);
    expect(views[0].state.lookY).toBeCloseTo(0, 2);
  });

  it('keeps the same speed at a different frame rate', () => {
    const lookAfter = (frameMs) => {
      const f = createFakeFrames(frameMs);
      const layer = createEyeLayer({ doc, svgRoot: doc.createElementNS(svgNamespace(doc), 'svg') });
      const eye = { id: 'a', displayName: 'A', category: 'social', count: 1, closed: false };
      const views = layer.render([eye], [{ cx: 100, cy: 100, r: 50 }]);
      Object.assign(views[0].traits, { tilt: 0, followLerp: 0.12 });
      const m = createMotion({ views, requestFrame: f.requestFrame, cancelFrame: f.cancelFrame, rand: () => 0, reducedMotion: false });
      m.start();
      m.setPointer(100000, 100);
      f.advance(200);
      return views[0].state.lookX;
    };
    expect(lookAfter(1000 / 60)).toBeGreaterThan(0.1);
    expect(Math.abs(lookAfter(1000 / 60) - lookAfter(1000 / 30))).toBeLessThan(0.015);
  });

  it('looks straight ahead until the cursor moves, then drifts slowly after 3 s of stillness', () => {
    const { views, motion } = setup(3, { rand: mulberry32(8) });
    motion.start();
    frames.advance(2900);
    expect(views.every((v) => v.state.lookX === 0 && v.state.lookY === 0)).toBe(true);
    frames.advance(5000);
    expect(views.some((v) => v.state.lookX !== 0)).toBe(true);
    // The eyes do not drift in unison.
    expect(new Set(views.map((v) => `${v.state.lookX},${v.state.lookY}`)).size).toBe(3);
    for (const v of views) expect(inEllipse(v)).toBe(true);
  });

  it('follows the cursor while it moves and starts to drift 3 s after it stops', () => {
    const { views, motion } = setup(1, { rand: () => 0, flat: true });
    motion.start();
    frames.advance(3000);
    motion.setPointer(100000, views[0].state.cy);
    frames.advance(2900);
    expect(views[0].state.lookX).toBeCloseTo(0.32, 2);
    frames.advance(3000);
    expect(views[0].state.lookX).toBeLessThan(0.2);
  });

  it('keeps a closed eye looking straight ahead', () => {
    const { views, motion } = setup(2, { closed: [0], rand: () => 0.5 });
    motion.start();
    motion.setPointer(100000, 100000);
    frames.advance(6000);
    expect(views[0].state.lookX).toBe(0);
    expect(views[1].state.lookX).not.toBe(0);
  });
});

describe('pupil quantization', () => {
  it('never pushes a pupil outside its ellipse (counterexample from the overlay wiring test)', () => {
    // A pupil resting at the clamp: rounding to the nearest step could overshoot it, truncation cannot.
    const { views, motion } = setup(1, { rand: () => 0 });
    motion.start();
    frames.advance(3000);
    motion.setPointer(1400, 20);
    frames.advance(3000, () => expect(inEllipse(views[0])).toBe(true));
  });
});

describe('hover and focus', () => {
  it('widens the eye by 12% and the pupil by 15% in 160 ms, and eases back', () => {
    const { views, motion } = setup(1, { rand: () => 0 });
    motion.start();
    frames.advance(3000);
    motion.setHover(views[0], true);
    frames.advance(80);
    expect(views[0].state.scale).toBeGreaterThan(1.05);
    expect(views[0].state.scale).toBeLessThan(1.12);
    frames.advance(100);
    expect(views[0].state.scale).toBeCloseTo(1.12, 5);
    // The pointer's nearness, not the hover, decides the pupil (see below); keyboard focus dilates it.
    expect(views[0].state.dilate).toBe(1);
    motion.setHover(views[0], false);
    frames.advance(200);
    expect(views[0].state.scale).toBe(1);
    expect(views[0].state.dilate).toBe(1);
  });

  it('treats keyboard focus the same as hover, and keeps both until both are gone', () => {
    const { views, motion } = setup(1, { rand: () => 0 });
    motion.start();
    frames.advance(3000);
    motion.setFocus(views[0], true);
    motion.setHover(views[0], true);
    frames.advance(200);
    expect(views[0].state.scale).toBeCloseTo(1.12, 5);
    motion.setHover(views[0], false);
    frames.advance(200);
    expect(views[0].state.scale).toBeCloseTo(1.12, 5);
    motion.setFocus(views[0], false);
    frames.advance(200);
    expect(views[0].state.scale).toBe(1);
  });

  it('does not widen a closed eye', () => {
    const { views, motion } = setup(1, { closed: [0] });
    motion.start();
    motion.setHover(views[0], true);
    frames.advance(300);
    expect(views[0].state.scale).toBe(1);
  });

  it('ignores unknown views', () => {
    const { motion } = setup(1);
    motion.start();
    expect(() => { motion.setHover({}, true); motion.setFocus({}, true); motion.closeEye({}); }).not.toThrow();
  });
});

describe('reduced motion', () => {
  it('opens every eye at once, with no stagger', () => {
    const { views, motion } = setup(30, { reduced: true });
    motion.start();
    expect(views.every((v) => v.state.openness === 1)).toBe(true);
    expect(motion.debug.anims.every((a) => a.mode === 'open')).toBe(true);
  });

  it('never blinks', () => {
    const { views, motion } = setup(10, { reduced: true, rand: () => 0.3 });
    motion.start();
    let min = 1;
    frames.advance(120000, () => { for (const v of views) min = Math.min(min, v.state.openness); });
    expect(min).toBe(1);
    expect(motion.debug.blinkLog).toEqual([]);
  });

  it('does not drift when the cursor is still', () => {
    const { views, motion } = setup(5, { reduced: true });
    motion.start();
    frames.advance(30000);
    expect(views.every((v) => v.state.lookX === 0 && v.state.lookY === 0)).toBe(true);
  });

  it('moves pupils directly to the cursor without easing', () => {
    const { views, motion } = setup(1, { reduced: true, flat: true });
    motion.start();
    motion.setPointer(100000, views[0].state.cy);
    frames.step();
    expect(views[0].state.lookX).toBeCloseTo(0.32, 3);
  });

  it('closes with a short fade and no dust', () => {
    const { views, motion } = setup(1, { reduced: true });
    motion.start();
    motion.closeEye(views[0]);
    let sawDust = false;
    frames.advance(150 + 20);
    expect(views[0].state.openness).toBe(0);
    frames.advance(1800, () => { if (views[0].state.dust >= 0) sawDust = true; });
    expect(sawDust).toBe(false);
    expect(views[0].state.fade).toBe(1);
  });

  it('uses a 150 ms fade for state changes such as hover', () => {
    const { views, motion } = setup(1, { reduced: true });
    motion.start();
    motion.setHover(views[0], true);
    frames.advance(160);
    expect(views[0].state.scale).toBeCloseTo(1.12, 5);
  });
});

describe('pupil in a tilted eye', () => {
  it('looks along the eye\'s own axes: a cursor straight right of a tilted eye still keeps the pupil in its ellipse', () => {
    const { views, motion } = setup(1, { rand: () => 0 });
    Object.assign(views[0].traits, { tilt: 12, followLerp: 0.14 });
    motion.start();
    frames.advance(3000);
    motion.setPointer(100000, views[0].state.cy);
    frames.advance(2000);
    const { lookX, lookY } = views[0].state;
    // The screen direction "right" is 12 degrees off the eye's axis, so the pupil sits a little off its own horizontal.
    expect(lookY).toBeLessThan(0);
    expect(lookX).toBeGreaterThan(0.25);
    expect(inEllipse(views[0])).toBe(true);
  });

  it('gives every eye its own lag, so the crowd turns a beat apart', () => {
    const { views, motion } = setup(8, { rand: () => 0 });
    motion.start();
    frames.advance(3000);
    motion.setPointer(100000, 100);
    frames.advance(150);
    // Same distance to travel in the eye's own frame, different speeds.
    const lerps = new Set(views.map((v) => v.traits.followLerp));
    expect(lerps.size).toBe(8);
    const progress = views.map((v) => v.state.lookX / (0.32 * Math.cos((v.traits.tilt * Math.PI) / 180)));
    expect(new Set(progress.map((p) => p.toFixed(2))).size).toBeGreaterThan(4);
  });
});

describe('nearness', () => {
  it('constricts the pupil and widens the eye a little when the cursor is within 2r, and relaxes when it leaves', () => {
    const { views, motion } = setup(1, { rand: () => 0, flat: true });
    motion.start();
    frames.advance(3000);
    const { cx, cy, r } = views[0].state;
    motion.setPointer(cx + 3 * r, cy);
    frames.advance(300);
    expect(views[0].state.dilate).toBe(1);
    expect(views[0].state.scale).toBe(1);
    motion.setPointer(cx + 1.5 * r, cy);
    frames.advance(300);
    expect(views[0].state.dilate).toBeLessThan(1);
    expect(views[0].state.dilate).toBeGreaterThan(0.72);
    expect(views[0].state.scale).toBeGreaterThan(1);
    expect(views[0].state.scale).toBeLessThan(1.06);
    motion.setPointer(cx + 0.2 * r, cy);
    frames.advance(300);
    expect(views[0].state.dilate).toBeCloseTo(0.72, 5);
    expect(views[0].state.scale).toBeCloseTo(1.06, 5);
    motion.setPointer(cx + 5 * r, cy);
    frames.advance(400);
    expect(views[0].state.dilate).toBe(1);
    expect(views[0].state.scale).toBe(1);
  });

  it('does not constrict a closed eye', () => {
    const { views, motion } = setup(1, { closed: [0], flat: true });
    motion.start();
    motion.setPointer(views[0].state.cx, views[0].state.cy);
    frames.advance(400);
    expect(views[0].state.dilate).toBe(1);
  });

  it('dilates the pupil by 15% for keyboard focus', () => {
    const { views, motion } = setup(1, { rand: () => 0 });
    motion.start();
    frames.advance(3000);
    motion.setFocus(views[0], true);
    frames.advance(300);
    expect(views[0].state.dilate).toBeCloseTo(1.15, 5);
    expect(views[0].state.scale).toBeCloseTo(1.12, 5);
  });
});

describe('poke', () => {
  it('squints fast, shudders a little and calls back after about 250 ms', () => {
    const { views, motion } = setup(1, { rand: () => 0 });
    motion.start();
    frames.advance(3000);
    let done = 0;
    motion.poke(views[0], () => { done += 1; });
    expect(done).toBe(0);
    let minOpen = 1;
    let maxShudder = 0;
    frames.advance(240, () => {
      minOpen = Math.min(minOpen, views[0].state.openness);
      maxShudder = Math.max(maxShudder, Math.abs(views[0].state.shx), Math.abs(views[0].state.shy));
    });
    expect(done).toBe(0);
    frames.advance(40);
    expect(done).toBe(1);
    expect(minOpen).toBeLessThan(0.4);
    expect(minOpen).toBeGreaterThanOrEqual(0.3 - 0.01);
    expect(maxShudder).toBeGreaterThan(0);
    expect(maxShudder).toBeLessThanOrEqual(0.04 + 1e-9);
    frames.advance(500);
    expect(views[0].state.openness).toBe(1);
    expect(views[0].state.shx).toBe(0);
    expect(done).toBe(1);
  });

  it('calls back at once for a closed eye and in reduced motion', () => {
    let calls = 0;
    const a = setup(1, { closed: [0] });
    a.motion.start();
    a.motion.poke(a.views[0], () => { calls += 1; });
    const b = setup(1, { reduced: true });
    b.motion.start();
    b.motion.poke(b.views[0], () => { calls += 1; });
    expect(calls).toBe(2);
  });

  it('calls back at once for an eye that is still opening', () => {
    const { views, motion } = setup(1, { rand: () => 0.9 });
    motion.start();
    let calls = 0;
    motion.poke(views[0], () => { calls += 1; });
    expect(calls).toBe(1);
  });
});

describe('squeeze when closing', () => {
  it('presses the whole eye in by at most 6% while the lids meet, then settles at full size', () => {
    const { views, motion } = setup(1, { rand: () => 0 });
    motion.start();
    frames.advance(3000);
    motion.closeEye(views[0]);
    let minScale = 1;
    let maxShudder = 0;
    frames.advance(400, () => {
      minScale = Math.min(minScale, views[0].state.scale);
      maxShudder = Math.max(maxShudder, Math.abs(views[0].state.shx));
    });
    expect(minScale).toBeLessThan(0.97);
    expect(minScale).toBeGreaterThanOrEqual(0.94 - 1e-9);
    expect(maxShudder).toBeLessThanOrEqual(0.04 + 1e-9);
    frames.advance(300);
    expect(views[0].state.scale).toBe(1);
    expect(views[0].state.shx).toBe(0);
    expect(views[0].state.openness).toBe(0);
  });
});
