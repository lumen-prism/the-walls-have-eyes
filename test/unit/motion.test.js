import { describe, it, expect, beforeEach, vi } from 'vitest';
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
function setup(n, { reduced = false, rand = mulberry32(42), closed = [], flat = false, callbacks = {} } = {}) {
  const eyes = Array.from({ length: n }, (_, i) => ({ id: `e${i}`, displayName: `Eye ${i}`, category: 'advertising', count: i + 1, closed: closed.includes(i), isOthers: false }));
  const placements = eyes.map((_, i) => ({ cx: 100 + (i % 10) * 120, cy: 100 + Math.floor(i / 10) * 120, r: 18 + i * (72 / Math.max(1, n - 1)) }));
  const layer = createEyeLayer({ doc, svgRoot });
  const views = layer.render(eyes, placements, { startClosed: !reduced });
  // `flat` removes each eye's own tilt and follow speed, for tests that check exact numbers.
  if (flat) for (const v of views) Object.assign(v.traits, { tilt: 0, followLerp: 0.12 });
  const motion = createMotion({ views, requestFrame: frames.requestFrame, cancelFrame: frames.cancelFrame, rand, reducedMotion: reduced, ...callbacks });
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

describe('opening (the room sleeps)', () => {
  it('starts every eye asleep, with shut lids', () => {
    const { views, motion } = setup(20);
    motion.start();
    expect(views.every((v) => v.state.openness === 0)).toBe(true);
    expect(motion.debug.anims.every((a) => a.mode === 'live' && a.policy === 0)).toBe(true);
  });

  it('wakes eyes one at a time before the still moment, never more than 28% of them, each with its own delay', () => {
    const { views, motion } = setup(40, { rand: mulberry32(7) });
    motion.start();
    const firstSeen = new Array(40).fill(null);
    let most = 0;
    frames.advance(1900, () => {
      views.forEach((v, i) => { if (firstSeen[i] === null && v.state.openness > 0) firstSeen[i] = motion.debug.clock; });
      most = Math.max(most, motion.debug.awakeCount());
    });
    const woke = firstSeen.filter((t) => t !== null);
    expect(woke.length).toBeGreaterThan(3);
    expect(most).toBeLessThanOrEqual(Math.floor(40 * 0.28));
    expect(new Set(woke.map((t) => Math.round(t / 20))).size).toBeGreaterThan(woke.length / 2);
  });

  it('opens slowly: an eye needs 1.2 to 2.4 s from the first sliver to fully open, with ease-out', () => {
    const { views, motion } = setup(1, { rand: () => 0.5 });
    motion.start();
    let started = null;
    let opened = null;
    frames.advance(4500, () => {
      const t = motion.debug.clock;
      if (started === null && views[0].state.openness > 0) started = t;
      if (opened === null && views[0].state.openness >= 0.999) opened = t;
    });
    expect(started).not.toBeNull();
    expect(opened - started).toBeGreaterThan(1150);
    expect(opened - started).toBeLessThan(2500);
  });

  it('lets the biggest eyes wake last, so the crowd builds', () => {
    const { views, motion } = setup(40, { rand: mulberry32(3) });
    motion.start();
    const firstSeen = new Array(40).fill(null);
    frames.advance(1950, () => views.forEach((v, i) => { if (firstSeen[i] === null && v.state.openness > 0) firstSeen[i] = motion.debug.clock; }));
    const small = firstSeen.slice(0, 20).filter((t) => t !== null);
    const big = firstSeen.slice(20).filter((t) => t !== null);
    const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
    expect(small.length).toBeGreaterThan(0);
    // Delays lean on size: the large half starts later on average, or has not started at all yet.
    expect(big.length === 0 || mean(big) > mean(small)).toBe(true);
  });

  it('keeps closed (blocked) eyes as a bare seam and never wakes them', () => {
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
  }, 60000);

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
  }, 60000);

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
      f.advance(3500);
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

  it('keeps staring at a cursor it can see, however long it is still (no drift)', () => {
    const { views, motion } = setup(1, { rand: () => 0, flat: true });
    motion.start();
    frames.advance(3000);
    motion.setPointer(100000, views[0].state.cy);
    frames.advance(2900);
    expect(views[0].state.lookX).toBeCloseTo(0.32, 2);
    frames.advance(30000);
    expect(views[0].state.lookX).toBeCloseTo(0.32, 2);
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
  it('shows every eye half open from the first frame, with no stagger and no waking', () => {
    const { views, motion } = setup(30, { reduced: true });
    motion.start();
    expect(views.every((v) => v.state.openness === 0.5)).toBe(true);
    frames.advance(30000);
    expect(views.every((v) => v.state.openness === 0.5)).toBe(true);
    expect(motion.debug.stillActive).toBe(false);
  });

  it('keeps a closed (blocked) eye shut', () => {
    const { views, motion } = setup(3, { reduced: true, closed: [1] });
    motion.start();
    expect(views.map((v) => v.state.openness)).toEqual([0.5, 0, 0.5]);
  });

  it('does not snap eyes near the cursor shut', () => {
    const { views, motion } = setup(3, { reduced: true });
    motion.start();
    motion.setPointer(views[1].state.cx, views[1].state.cy);
    frames.advance(1000);
    expect(views.every((v) => v.state.openness === 0.5)).toBe(true);
  });

  it('never blinks', () => {
    const { views, motion } = setup(10, { reduced: true, rand: () => 0.3 });
    motion.start();
    let min = 1;
    frames.advance(120000, () => { for (const v of views) min = Math.min(min, v.state.openness); });
    expect(min).toBe(0.5);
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
    // A held eye (its label is open) stays open however near the cursor is.
    motion.poke(views[0], () => {});
    frames.advance(400);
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

  it('pries a sleeping eye open instead (see the prying tests) and calls back when it is done', () => {
    const { views, motion } = setup(1, { rand: () => 0.9 });
    motion.start();
    let calls = 0;
    motion.poke(views[0], () => { calls += 1; });
    expect(calls).toBe(0);
    frames.advance(720);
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

// --- the haunt: the room sleeps and watches from the edge -----------------------------------------

const edge = (v, p) => Math.hypot(p.x - v.state.cx, p.y - v.state.cy) - v.state.r;
const awakeNow = (views) => views.filter((v) => v.state.openness > 0.5).length;
// A cursor that keeps moving by a pixel, so there is never a still moment (the same place twice is not a move).
const wiggler = (motion, x, y) => {
  let tick = 0;
  return (dx = 0, dy = 0) => motion.setPointer(x + dx + (tick++ % 2), y + dy);
};

describe('peripheral gaze', () => {
  it('snaps the eyes near the cursor shut within about 140 ms, and leaves the far ones watching', () => {
    const { views, motion } = setup(40, { rand: mulberry32(11) });
    motion.start();
    frames.advance(3600); // the still moment has woken every eye
    expect(views.every((v) => v.state.openness > 0.99)).toBe(true);
    const p = { x: 640, y: 280 };
    motion.setPointer(p.x, p.y);
    frames.advance(200);
    const near = views.filter((v) => edge(v, p) < 220);
    const far = views.filter((v) => edge(v, p) >= 220);
    expect(near.length).toBeGreaterThan(3);
    expect(far.length).toBeGreaterThan(3);
    expect(near.every((v) => v.state.openness === 0)).toBe(true);
    expect(far.some((v) => v.state.openness > 0.5)).toBe(true);
  });

  it('takes about 140 ms: half way after about 70 ms, not instant, not slow', () => {
    const { views, motion } = setup(1, { rand: () => 0 });
    motion.start();
    frames.advance(3600);
    motion.setPointer(views[0].state.cx, views[0].state.cy);
    frames.advance(50);
    expect(views[0].state.openness).toBeGreaterThan(0.1);
    expect(views[0].state.openness).toBeLessThan(0.99);
    frames.advance(130);
    expect(views[0].state.openness).toBe(0);
  });

  it('keeps wherever the cursor is shut, and wakes eyes only at the edge, never more than 28% at once, over a long run', () => {
    const { views, motion } = setup(40, { rand: mulberry32(2) });
    motion.start();
    const p = { x: 640, y: 280 };
    const cap = Math.floor(40 * 0.28);
    const jiggle = wiggler(motion, p.x, p.y);
    let most = 0;
    let anyAwake = false;
    const everAwake = new Set();
    frames.advance(90000, (i) => {
      // The cursor keeps moving a little, so there is never a still moment.
      if (i % 20 === 0) jiggle(((i / 20) % 7) * 3, ((i / 20) % 5) * 2);
      if (motion.debug.clock < 8000) return;
      most = Math.max(most, awakeNow(views));
      views.forEach((v, k) => {
        if (v.state.openness > 0.5) { anyAwake = true; everAwake.add(k); }
        if (edge(v, p) < 190) expect(v.state.openness).toBeLessThan(0.05);
      });
    });
    expect(motion.debug.stillActive).toBe(false);
    expect(anyAwake).toBe(true);
    expect(most).toBeLessThanOrEqual(cap);
    // The watchers change over time: more eyes than the cap have had their turn.
    expect(everAwake.size).toBeGreaterThan(cap);
  }, 60000);

  it('does not wake a sleeping eye between 220 and 260 px, and does not shut an awake one there', () => {
    const { views, motion } = setup(1, { rand: () => 0, flat: true });
    motion.start();
    const { cx, cy, r } = views[0].state;
    const at = (d) => motion.setPointer(cx + r + d, cy);
    // Asleep, with the cursor at 240 px: it stays asleep.
    for (let i = 0; i < 90; i += 1) {
      at(240 + (i % 2));
      frames.advance(20);
    }
    expect(views[0].state.openness).toBe(0);
    // At 300 px it wakes.
    for (let i = 0; i < 200; i += 1) {
      at(300 + (i % 2));
      frames.advance(20);
    }
    expect(views[0].state.openness).toBeGreaterThan(0.9);
    // Back at 240 px it keeps watching (it may blink, so look at the best of a second).
    let best = 0;
    for (let i = 0; i < 100; i += 1) {
      at(240 + (i % 2));
      frames.advance(20);
      if (i > 40) best = Math.max(best, views[0].state.openness);
    }
    expect(best).toBeGreaterThan(0.9);
    // Inside 220 px it snaps shut.
    at(200);
    frames.advance(200);
    expect(views[0].state.openness).toBe(0);
  });

  it('lets an awake eye tire after 6 to 14 s, close slowly and rest at least 4 s before waking again', () => {
    const { views, motion } = setup(1, { rand: mulberry32(4), flat: true });
    motion.start();
    const { cx, cy, r } = views[0].state;
    const jiggle = wiggler(motion, cx + r + 400, cy);
    const trace = [];
    frames.advance(120000, (i) => {
      if (i % 20 === 0) jiggle();
      trace.push([motion.debug.clock, views[0].state.openness]);
    });
    // Each time the lids start to part, then fall shut.
    const wakes = [];
    const shuts = [];
    for (let i = 1; i < trace.length; i += 1) {
      if (trace[i - 1][1] === 0 && trace[i][1] > 0) wakes.push(trace[i][0]);
      if (trace[i - 1][1] > 0 && trace[i][1] === 0) shuts.push(trace[i][0]);
    }
    expect(wakes.length).toBeGreaterThanOrEqual(4);
    for (let k = 0; k < shuts.length; k += 1) {
      const awakeFor = shuts[k] - wakes[k];
      expect(awakeFor).toBeGreaterThanOrEqual(6000);
      expect(awakeFor).toBeLessThanOrEqual(14000 + 1200 + 100);
      if (wakes[k + 1] !== undefined) expect(wakes[k + 1] - shuts[k]).toBeGreaterThanOrEqual(4000 - 100);
    }
  });

  it('aims a sleeping eye when it wakes, so it opens already staring at the cursor', () => {
    const { views, motion } = setup(1, { rand: () => 0, flat: true });
    motion.start();
    const { cx, cy, r } = views[0].state;
    for (let i = 0; i < 60; i += 1) {
      motion.setPointer(cx + r + 500 + (i % 2), cy);
      frames.advance(20);
    }
    // The eye woke at 750 ms; its pupil is already at the right-hand clamp as soon as the lids part.
    expect(views[0].state.openness).toBeGreaterThan(0);
    expect(views[0].state.lookX).toBeGreaterThan(0.2);
  });

  it('never blinks while asleep', () => {
    const { views, motion } = setup(3, { rand: mulberry32(1) });
    motion.start();
    const p = { x: 220, y: 100 };
    const jiggle = wiggler(motion, p.x, p.y);
    frames.advance(40000, (i) => { if (i % 30 === 0) jiggle(); });
    expect(views.every((v) => v.state.openness === 0)).toBe(true);
    expect(motion.debug.blinkLog).toEqual([]);
    expect(motion.debug.awakeCount()).toBe(0);
  });
});

describe('stillness', () => {
  it('wakes every eye together after 2 s without movement, each a beat apart, and turns them to the cursor', () => {
    const { views, motion } = setup(40, { rand: mulberry32(9) });
    motion.start();
    motion.setPointer(1500, 700);
    const first = new Array(40).fill(null);
    frames.advance(3500, () => views.forEach((v, i) => { if (first[i] === null && v.state.openness > 0) first[i] = motion.debug.clock; }));
    expect(motion.debug.stillActive).toBe(true);
    expect(views.every((v) => v.state.openness > 0.99)).toBe(true);
    const together = first.filter((t) => t >= 1990);
    expect(together.length).toBeGreaterThan(20);
    expect(Math.max(...together) - Math.min(...together)).toBeLessThanOrEqual(300 + 40);
    expect(new Set(together.map((t) => Math.round(t / 10))).size).toBeGreaterThan(5);
    // They stare at the cursor (to the lower right of every eye).
    expect(views.every((v) => v.state.lookX > 0)).toBe(true);
  });

  it('waits for the 2 s: a cursor that keeps moving never triggers it', () => {
    const { views, motion } = setup(20);
    motion.start();
    frames.advance(20000, (i) => { if (i % 60 === 0) motion.setPointer(100 + i, 300); });
    expect(motion.debug.stillActive).toBe(false);
    expect(awakeNow(views)).toBeLessThanOrEqual(Math.floor(20 * 0.28));
  });

  it('ignores a pointer event with the same coordinates (browsers repeat them after a layout change)', () => {
    const { views, motion } = setup(10);
    motion.start();
    motion.setPointer(500, 300);
    frames.advance(1500, (i) => { if (i % 6 === 0) motion.setPointer(500, 300); });
    frames.advance(700);
    expect(motion.debug.stillActive).toBe(true);
    motion.setPointer(500, 300);
    expect(motion.debug.stillActive).toBe(true);
    motion.setPointer(Number.NaN, 4);
    expect(motion.debug.stillActive).toBe(true);
    expect(views.length).toBe(10);
  });

  it('plays one creak for the whole room, not a breath per eye', () => {
    const creaks = vi.fn();
    const breaths = [];
    const { motion } = setup(30, { callbacks: { onStillness: creaks, onOpenStart: (v) => breaths.push(motion.debug.clock) } });
    motion.start();
    motion.setPointer(900, 600);
    frames.advance(1990);
    expect(creaks).not.toHaveBeenCalled();
    const before = breaths.length;
    frames.advance(3000);
    expect(creaks).toHaveBeenCalledTimes(1);
    expect(breaths.length).toBe(before);
    // A second still moment gives a second creak.
    motion.setPointer(100, 100);
    frames.advance(1500);
    motion.setPointer(1200, 500);
    frames.advance(3000);
    expect(creaks).toHaveBeenCalledTimes(2);
  });

  it('breathes for peripheral wakes at most once per 1.2 s', () => {
    const breaths = [];
    const { motion } = setup(40, { rand: mulberry32(5), callbacks: { onOpenStart: () => breaths.push(motion.debug.clock) } });
    motion.start();
    const jiggle = wiggler(motion, 640, 280);
    frames.advance(60000, (i) => { if (i % 20 === 0) jiggle(); });
    expect(breaths.length).toBeGreaterThan(5);
    for (let i = 1; i < breaths.length; i += 1) expect(breaths[i] - breaths[i - 1]).toBeGreaterThanOrEqual(1200 - 20);
  });

  it('shuts the near eyes at once when the cursor moves again, then tires the rest down to the density cap', () => {
    const { views, motion } = setup(40, { rand: mulberry32(21) });
    motion.start();
    frames.advance(3600);
    expect(awakeNow(views)).toBe(40);
    const p = { x: 640, y: 280 };
    motion.setPointer(p.x, p.y);
    expect(motion.debug.stillActive).toBe(false);
    frames.advance(200);
    expect(views.filter((v) => edge(v, p) < 220).every((v) => v.state.openness === 0)).toBe(true);
    // Delay and closing together take at most 2.5 s; a little slack for the frame step.
    const jiggle = wiggler(motion, p.x, p.y);
    frames.advance(2700, (i) => { if (i % 30 === 0) jiggle(); });
    const cap = Math.floor(40 * 0.28);
    expect(awakeNow(views)).toBeLessThanOrEqual(cap);
    expect(awakeNow(views)).toBeGreaterThan(0);
    // The ones that are still watching are among the farthest from the cursor.
    const ranked = views.map((v, i) => [edge(v, p), i]).sort((a, b) => b[0] - a[0]).slice(0, cap + 4).map((e) => e[1]);
    views.forEach((v, i) => { if (v.state.openness > 0.5) expect(ranked).toContain(i); });
  });

  it('has the room down to the density cap within 2.5 s of the cursor moving again, delay and closing together', () => {
    for (const seed of [21, 22]) {
      const { views, motion } = setup(133, { rand: mulberry32(seed) });
      motion.start();
      frames.advance(4500);
      expect(awakeNow(views)).toBe(133);
      const p = { x: 640, y: 280 };
      motion.setPointer(p.x, p.y);
      const jiggle = wiggler(motion, p.x, p.y);
      // 2.5 s plus one frame of slack. Before the fix the delay (up to 2.5 s) and the closing (up to 1.2 s) added up to 3.7 s.
      frames.advance(2520, (i) => { if (i % 30 === 0) jiggle(); });
      expect(awakeNow(views), `seed ${seed}`).toBeLessThanOrEqual(Math.floor(133 * 0.28));
    }
  });

  it('wakes eyes while the cursor position is unknown, and drifts instead of staring', () => {
    const { views, motion } = setup(4, { rand: mulberry32(6) });
    motion.start();
    frames.advance(3500);
    expect(views.every((v) => v.state.openness > 0.99)).toBe(true);
    frames.advance(4000);
    expect(views.some((v) => v.state.lookX !== 0)).toBe(true);
  });

  it('does nothing under reduced motion', () => {
    const creaks = vi.fn();
    const { views, motion } = setup(10, { reduced: true, callbacks: { onStillness: creaks } });
    motion.start();
    frames.advance(10000);
    expect(creaks).not.toHaveBeenCalled();
    expect(motion.debug.stillActive).toBe(false);
    expect(views.every((v) => v.state.openness === 0.5)).toBe(true);
  });
});

describe('prying a sleeping eye open', () => {
  it('lurches open in tugs that slip back, never past 85%, bloodshot, and calls back after about 700 ms', () => {
    const { views, motion } = setup(1, { rand: () => 0 });
    motion.start();
    const v = views[0];
    expect(v.state.openness).toBe(0);
    let done = 0;
    motion.poke(v, () => { done += 1; });
    const trace = [];
    let maxShudder = 0;
    frames.advance(640, () => {
      trace.push(v.state.openness);
      maxShudder = Math.max(maxShudder, Math.abs(v.state.shx), Math.abs(v.state.shy));
    });
    expect(done).toBe(0);
    expect(Math.max(...trace)).toBeLessThanOrEqual(0.85 + 1e-9);
    expect(Math.max(...trace)).toBeGreaterThan(0.5);
    let slips = 0;
    let falling = false;
    for (let i = 1; i < trace.length; i += 1) {
      const down = trace[i] < trace[i - 1] - 1e-9;
      if (down && !falling) slips += 1;
      falling = down;
    }
    expect(slips).toBeGreaterThanOrEqual(2);
    expect(maxShudder).toBeGreaterThan(0);
    expect(maxShudder).toBeLessThanOrEqual(0.04 + 1e-9);
    expect(v.state.blood).toBeGreaterThan(0.5);
    frames.advance(100);
    expect(done).toBe(1);
    expect(v.state.openness).toBeCloseTo(0.85, 2);
    expect(v.state.blood).toBe(1);
    expect(v.state.shx).toBe(0);
  });

  it('keeps the pried eye open and bloodshot while its label is held, even with the cursor on it', () => {
    const { views, motion } = setup(3, { rand: () => 0 });
    motion.start();
    motion.poke(views[1], () => {});
    frames.advance(800);
    motion.setPointer(views[1].state.cx, views[1].state.cy);
    const jiggle = wiggler(motion, views[1].state.cx, views[1].state.cy);
    frames.advance(20000, (i) => { if (i % 30 === 0) jiggle(); });
    expect(views[1].state.openness).toBeCloseTo(0.85, 2);
    expect(views[1].state.blood).toBe(1);
    expect(motion.debug.held).toBe(views[1]);
    // The neighbours near the cursor are shut.
    expect(views[0].state.openness).toBe(0);
  });

  it('lets go on release: the eye returns to the normal rules and the blood drains in about 900 ms', () => {
    const { views, motion } = setup(1, { rand: () => 0 });
    motion.start();
    motion.poke(views[0], () => {});
    frames.advance(800);
    motion.setPointer(views[0].state.cx, views[0].state.cy);
    motion.release(views[0]);
    expect(motion.debug.held).toBeNull();
    frames.advance(300);
    expect(views[0].state.blood).toBeGreaterThan(0.4);
    expect(views[0].state.blood).toBeLessThan(0.9);
    frames.advance(800);
    expect(views[0].state.blood).toBe(0);
    expect(views[0].state.openness).toBe(0);
  });

  it('holds only one eye at a time, and only the held one can be released', () => {
    const { views, motion } = setup(3, { rand: () => 0 });
    motion.start();
    motion.poke(views[0], () => {});
    motion.poke(views[1], () => {});
    expect(motion.debug.held).toBe(views[1]);
    motion.release(views[0]);
    expect(motion.debug.held).toBe(views[1]);
    motion.release();
    expect(motion.debug.held).toBeNull();
  });

  it('still flinches an awake eye first, and holds it afterwards', () => {
    const { views, motion } = setup(1, { rand: () => 0 });
    motion.start();
    frames.advance(3600);
    let done = 0;
    motion.poke(views[0], () => { done += 1; });
    let minOpen = 1;
    frames.advance(200, () => { minOpen = Math.min(minOpen, views[0].state.openness); });
    expect(minOpen).toBeLessThan(0.5);
    frames.advance(100);
    expect(done).toBe(1);
    motion.setPointer(views[0].state.cx, views[0].state.cy);
    frames.advance(1000);
    expect(views[0].state.openness).toBeGreaterThan(0.8);
    expect(views[0].state.blood).toBe(1);
  });

  it('pries a partly open eye from where it is, without closing it first', () => {
    const { views, motion } = setup(1, { rand: () => 0 });
    motion.start();
    frames.advance(1500); // waking: the lids are part way
    const before = views[0].state.openness;
    expect(before).toBeGreaterThan(0.1);
    expect(before).toBeLessThan(0.95);
    motion.poke(views[0], () => {});
    let min = 1;
    frames.advance(700, () => { min = Math.min(min, views[0].state.openness); });
    expect(min).toBeGreaterThanOrEqual(before - 0.05);
  });

  it('answers a second poke during the prying by changing only what happens afterwards', () => {
    const { views, motion } = setup(1, { rand: () => 0 });
    motion.start();
    const calls = [];
    motion.poke(views[0], () => calls.push('first'));
    frames.advance(300);
    motion.poke(views[0], () => calls.push('second'));
    frames.advance(500);
    expect(calls).toEqual(['second']);
  });

  it('lets a pried eye be closed (blocked) from its label: it shuts, the hold is dropped, and no blood is left', () => {
    const { views, motion } = setup(1, { rand: () => 0 });
    motion.start();
    motion.poke(views[0], () => {});
    frames.advance(800);
    let done = 0;
    motion.closeEye(views[0], { onDone: () => { done += 1; } });
    expect(motion.debug.held).toBeNull();
    frames.advance(500);
    expect(done).toBe(1);
    expect(views[0].state.openness).toBe(0);
    expect(motion.isClosed(views[0])).toBe(true);
    frames.advance(1500);
    expect(views[0].state.blood).toBe(0);
    expect(views[0].state.fade).toBe(1);
  });

  it('reduced motion: no prying, the label at once, the eye stays half open, the red cast fades in over 150 ms', () => {
    const { views, motion } = setup(1, { reduced: true });
    motion.start();
    let done = 0;
    motion.poke(views[0], () => { done += 1; });
    expect(done).toBe(1);
    frames.advance(160);
    expect(views[0].state.openness).toBe(0.5);
    expect(views[0].state.blood).toBe(1);
    motion.release(views[0]);
    frames.advance(160);
    expect(views[0].state.blood).toBe(0);
  });
});

describe('reading a label', () => {
  it('is not stillness: the room stays asleep while an eye is held, and the 2 s start again on release', () => {
    const { views, motion } = setup(12, { rand: mulberry32(13) });
    motion.start();
    const jiggle = wiggler(motion, views[5].state.cx, views[5].state.cy);
    jiggle();
    frames.advance(500);
    motion.poke(views[5], () => {});
    frames.advance(20000);
    expect(motion.debug.stillActive).toBe(false);
    expect(awakeNow(views)).toBeLessThanOrEqual(Math.floor(12 * 0.28) + 1);
    motion.release(views[5]);
    frames.advance(1800);
    expect(motion.debug.stillActive).toBe(false);
    frames.advance(400);
    expect(motion.debug.stillActive).toBe(true);
  });
});

describe('poking during stillness', () => {
  it('sends the rest of the room back to the edge of your vision, and keeps the poked eye', () => {
    const { views, motion } = setup(40, { rand: mulberry32(17) });
    motion.start();
    motion.setPointer(640, 280);
    frames.advance(3600);
    expect(awakeNow(views)).toBe(40);
    motion.poke(views[7], () => {});
    expect(motion.debug.stillActive).toBe(false);
    frames.advance(4500);
    expect(awakeNow(views)).toBeLessThanOrEqual(Math.floor(40 * 0.28) + 1);
    expect(views[7].state.openness).toBeGreaterThan(0.8);
  });
});

describe('keyboard focus on a sleeping eye', () => {
  it('parts a sleeping eye to 60% so the focus ring surrounds an eye, and lets it sleep again on blur', () => {
    const { views, motion } = setup(3, { rand: () => 0 });
    motion.start();
    motion.setPointer(views[1].state.cx, views[1].state.cy);
    frames.advance(300);
    expect(views[1].state.openness).toBe(0);
    motion.setFocus(views[1], true);
    frames.advance(1500);
    expect(views[1].state.openness).toBeCloseTo(0.6, 2);
    expect(views[0].state.openness).toBe(0);
    motion.setFocus(views[1], false);
    const jiggle = wiggler(motion, views[1].state.cx, views[1].state.cy);
    frames.advance(1800, (i) => { if (i % 30 === 0) jiggle(); });
    expect(views[1].state.openness).toBe(0);
  });
});

describe('cost', () => {
  it('uses no timers: one frame request at a time, and setTimeout is never called, with 61 eyes through waking, stillness and prying', () => {
    const timeout = vi.spyOn(globalThis, 'setTimeout');
    const interval = vi.spyOn(globalThis, 'setInterval');
    const { views, motion } = setup(61, { rand: mulberry32(8) });
    motion.start();
    motion.setPointer(640, 300);
    frames.advance(5000);
    motion.poke(views[10], () => {});
    for (let i = 0; i < 300; i += 1) {
      if (i % 40 === 0) motion.setPointer(100 + i * 3, 200);
      frames.step();
      expect(frames.pending()).toBe(1);
    }
    expect(timeout).not.toHaveBeenCalled();
    expect(interval).not.toHaveBeenCalled();
    timeout.mockRestore();
    interval.mockRestore();
  });

  it('writes nothing to eyes that stay asleep (they are not dirty)', () => {
    const { views, motion } = setup(3, { rand: () => 0.99 });
    motion.start();
    frames.advance(100);
    const writes = vi.fn();
    for (const v of views) {
      const original = v.flush.bind(v);
      v.flush = () => { if (v.dirty) writes(); return original(); };
    }
    const jiggle = wiggler(motion, 220, 100);
    frames.advance(200, (i) => { if (i % 5 === 0) jiggle(); });
    expect(writes).not.toHaveBeenCalled();
  });

  it('freezes the whole policy while the page is hidden: the still moment does not arrive', () => {
    const { views, motion } = setup(5);
    motion.start();
    frames.advance(500);
    motion.pause();
    frames.advance(60000);
    expect(motion.debug.stillActive).toBe(false);
    expect(views.every((v) => v.state.openness < 0.1)).toBe(true);
    motion.resume();
    frames.advance(1000);
    expect(motion.debug.stillActive).toBe(false);
  });
});
