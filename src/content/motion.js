// The one animation loop. A single requestAnimationFrame callback steps every eye.
//
// Each eye has a small state machine: opening, open (with blinks), closing, closed.
// The loop keeps its own clock that advances only while it runs, so pausing freezes
// every timer and nothing fires in unison when the page comes back.
//
// Only transform, opacity and lid-path values are written, and only for eyes whose
// values changed (see eyes.js).

import {
  pupilOffset,
  nextBlinkDelay,
  isDoubleBlink,
  easeOutCubic,
  driftOffset,
  openingTiming,
  blinkOpenness,
  easeInOutCubic,
  nearness,
  flinchDepth,
  shudder,
  FLINCH_MS,
  FLINCH_OPENNESS,
  PUPIL_MAX_X,
  PUPIL_MAX_Y
} from '../core/eye-math.js';

export const TIMING = Object.freeze({
  hoverMs: 160,
  reducedFadeMs: 150,
  blinkMs: 140,
  doubleBlinkMs: 220,
  doubleBlinkGapMs: 90,
  closeMs: 400,
  closeStaggerMs: 120,
  settleMs: 300,
  dustDelayMs: 250,
  dustMs: 1400,
  idleMs: 3000,
  pupilLerp: 0.12,
  hoverScale: 0.12,
  hoverDilate: 0.15,
  nearScale: 0.06,
  nearConstrict: 0.28,
  squeeze: 0.06,
  maxStepMs: 100
});

// Truncating toward zero (not rounding) keeps a quantized pupil position inside its ellipse.
const quantize = (v) => Math.trunc(v * 2000) / 2000 + 0;

/**
 * Creates the motion controller.
 * @param {object} options
 * @param {object[]} options.views Eye views from `createEyeLayer().render`.
 * @param {(cb: (ts: number) => void) => number} options.requestFrame requestAnimationFrame.
 * @param {(id: number) => void} options.cancelFrame cancelAnimationFrame.
 * @param {() => number} options.rand A [0, 1) generator, for opening and blink timing.
 * @param {boolean} options.reducedMotion Whether the user prefers reduced motion.
 * @param {(view: object) => void} [options.onOpenStart] Called when an eye's lids start to part (used for the breath sound).
 * @returns {object} start, stop, pause, resume, setPointer, setHover, setFocus, poke, closeEye, isRunning, debug.
 */
export function createMotion({ views, requestFrame, cancelFrame, rand, reducedMotion, onOpenStart }) {
  let anims = [];
  const byView = new Map();
  let clock = 0;
  let lastTs = null;
  let frameId = null;
  let running = false;
  let paused = false;
  let pointer = null;
  let pointerAt = 0;
  const blinkLog = [];

  function makeAnim(view, index, rank) {
    const closed = Boolean(view.eye.closed);
    const timing = openingTiming(rank, rand(), rand());
    const a = {
      view,
      index,
      mode: closed ? 'closed' : 'opening',
      o: closed ? 0 : view.state.openness,
      openStart: reducedMotion ? 0 : timing.delay,
      openDuration: timing.duration,
      nextBlink: Infinity,
      blink: null,
      closeStart: 0,
      closeFrom: 1,
      closeDuration: reducedMotion ? TIMING.reducedFadeMs : TIMING.closeMs,
      onDone: null,
      started: false,
      settleStart: closed ? -Infinity : 0,
      fade: closed ? 1 : 0,
      dustStart: null,
      hover: 0,
      pointerOver: false,
      focused: false,
      focus: 0,
      near: 0,
      flinch: null,
      shx: 0,
      shy: 0,
      squeeze: 1,
      lookX: 0,
      lookY: 0,
      phase: rand() * Math.PI * 2
    };
    if (reducedMotion && !closed) {
      a.mode = 'open';
      a.o = 1;
    }
    return a;
  }

  function scheduleBlink(a, from) {
    if (reducedMotion) {
      a.nextBlink = Infinity;
      return;
    }
    a.nextBlink = from + nextBlinkDelay(rand());
    blinkLog.push({ index: a.index, at: a.nextBlink });
  }

  function startBlink(a) {
    const double = isDoubleBlink(rand());
    const first = double ? TIMING.doubleBlinkMs : TIMING.blinkMs;
    // The blink starts at its scheduled time, not at the frame that noticed it, so timings stay exact.
    const start = a.nextBlink;
    a.blink = double
      ? { start, parts: [[0, first], [first + TIMING.doubleBlinkGapMs, first]], end: start + 2 * first + TIMING.doubleBlinkGapMs }
      : { start, parts: [[0, first]], end: start + first };
  }

  function blinkOpennessAt(a) {
    const t = clock - a.blink.start;
    for (const [offset, duration] of a.blink.parts) {
      if (t >= offset && t < offset + duration) return blinkOpenness((t - offset) / duration);
    }
    return 1;
  }

  function stepOpenness(a) {
    switch (a.mode) {
      case 'opening': {
        const t = clock - a.openStart;
        if (t < 0) {
          a.o = 0;
        } else {
          if (!a.started) {
            a.started = true;
            if (onOpenStart) onOpenStart(a.view);
          }
          const p = Math.min(1, t / a.openDuration);
          a.o = easeOutCubic(p);
          if (p >= 1) {
            a.mode = 'open';
            scheduleBlink(a, clock);
          }
        }
        break;
      }
      case 'open': {
        if (!a.blink && clock >= a.nextBlink) startBlink(a);
        if (a.blink) {
          if (clock >= a.blink.end) {
            a.blink = null;
            scheduleBlink(a, clock);
            a.o = 1;
          } else {
            a.o = blinkOpennessAt(a);
          }
        } else {
          a.o = 1;
        }
        if (a.flinch) {
          const p = (clock - a.flinch.start) / FLINCH_MS;
          if (p >= 1) {
            const done = a.flinch.onDone;
            a.flinch = null;
            a.shx = 0;
            a.shy = 0;
            if (done) done();
          } else {
            a.o = Math.min(a.o, 1 - (1 - FLINCH_OPENNESS) * flinchDepth(p));
            const sh = shudder(p);
            a.shx = sh.x;
            a.shy = sh.y;
          }
        }
        break;
      }
      case 'closing': {
        const p = (clock - a.closeStart) / a.closeDuration;
        if (p < 0) break;
        if (p >= 1) {
          a.o = 0;
          a.squeeze = 1;
          a.shx = 0;
          a.shy = 0;
          a.mode = 'closed';
          a.settleStart = clock;
          if (!reducedMotion) a.dustStart = a.closeStart + TIMING.dustDelayMs;
          const done = a.onDone;
          a.onDone = null;
          if (done) done();
        } else {
          a.o = a.closeFrom * (1 - easeInOutCubic(p));
          if (!reducedMotion) {
            // The whole eye presses in as the lids meet, then shudders once, very slightly.
            a.squeeze = 1 - TIMING.squeeze * Math.sin(Math.PI * p);
            const sh = p > 0.75 ? shudder((p - 0.75) / 0.25) : { x: 0, y: 0 };
            a.shx = sh.x;
            a.shy = sh.y;
          }
        }
        break;
      }
      default:
        break;
    }
  }

  function stepFade(a) {
    if (a.mode !== 'closed') return;
    const ms = reducedMotion ? TIMING.reducedFadeMs : TIMING.settleMs;
    a.fade = Math.min(1, Math.max(0, (clock - a.settleStart) / ms));
  }

  function stepDust(a) {
    if (a.dustStart === null) return -1;
    const p = (clock - a.dustStart) / TIMING.dustMs;
    if (p < 0) return -1;
    if (p >= 1) {
      a.dustStart = null;
      return -1;
    }
    return p;
  }

  function stepHover(a, dt) {
    const target = (a.pointerOver || a.focused) && a.mode !== 'closed' && a.mode !== 'closing' ? 1 : 0;
    const ms = reducedMotion ? TIMING.reducedFadeMs : TIMING.hoverMs;
    const delta = dt / ms;
    a.hover = target > a.hover ? Math.min(target, a.hover + delta) : Math.max(target, a.hover - delta);
    // Keyboard focus dilates the pupil; the pointer's nearness constricts it instead (see stepNear).
    const focusTarget = a.focused && target === 1 ? 1 : 0;
    a.focus = focusTarget > a.focus ? Math.min(focusTarget, a.focus + delta) : Math.max(focusTarget, a.focus - delta);
  }

  // How near the cursor is, eased so a jump of the cursor does not pop.
  function stepNear(a, dt) {
    const dormant = a.mode === 'closed' || a.mode === 'closing';
    let target = 0;
    if (pointer && !dormant) {
      const v = a.view.state;
      target = nearness(Math.hypot(pointer.x - v.cx, pointer.y - v.cy), v.r);
    }
    const delta = dt / (reducedMotion ? TIMING.reducedFadeMs : TIMING.hoverMs);
    a.near = target > a.near ? Math.min(target, a.near + delta) : Math.max(target, a.near - delta);
  }

  function stepLook(a, dt) {
    const r = a.view.state.r;
    const tilt = a.view.traits ? a.view.traits.tilt : 0;
    const lerpK = a.view.traits ? a.view.traits.followLerp : TIMING.pupilLerp;
    let tx = 0;
    let ty = 0;
    const dormant = a.mode === 'closed' || a.mode === 'closing';
    if (!dormant) {
      const idle = !reducedMotion && clock - pointerAt >= TIMING.idleMs;
      if (idle) {
        const d = driftOffset(clock, a.phase);
        tx = d.x;
        ty = d.y;
      } else if (pointer) {
        const o = pupilOffset(pointer, { x: a.view.state.cx, y: a.view.state.cy }, r, tilt);
        tx = o.x / r;
        ty = o.y / r;
      }
    }
    if (reducedMotion) {
      a.lookX = tx;
      a.lookY = ty;
    } else {
      // A per-frame lerp at 60 fps (each eye has its own, so the crowd turns a beat apart),
      // kept the same at other frame rates.
      const k = 1 - Math.pow(1 - lerpK, dt / (1000 / 60));
      a.lookX += (tx - a.lookX) * k;
      a.lookY += (ty - a.lookY) * k;
    }
  }

  function step(dt) {
    for (const a of anims) {
      stepOpenness(a);
      stepFade(a);
      stepHover(a, dt);
      stepNear(a, dt);
      stepLook(a, dt);
      const dust = stepDust(a);
      const widen = Math.max(TIMING.hoverScale * easeOutCubic(a.hover), TIMING.nearScale * a.near);
      a.view.set({
        openness: a.o,
        scale: (1 + widen) * a.squeeze,
        dilate: 1 + TIMING.hoverDilate * a.focus - TIMING.nearConstrict * a.near,
        shx: quantize(a.shx),
        shy: quantize(a.shy),
        lookX: quantize(a.lookX),
        lookY: quantize(a.lookY),
        fade: a.fade,
        dust
      });
      a.view.flush();
    }
  }

  function frame(ts) {
    frameId = null;
    if (!running || paused) return;
    const dt = lastTs === null ? 0 : Math.min(Math.max(ts - lastTs, 0), TIMING.maxStepMs);
    lastTs = ts;
    clock += dt;
    step(dt);
    frameId = requestFrame(frame);
  }

  function request() {
    if (frameId === null && running && !paused) frameId = requestFrame(frame);
  }

  return {
    /** Begins the opening and the loop. */
    start() {
      if (running) return;
      running = true;
      const order = views.map((v, i) => i).sort((x, y) => views[x].state.r - views[y].state.r || x - y);
      const rankOf = new Map(order.map((i, k) => [i, views.length > 1 ? k / (views.length - 1) : 0.5]));
      anims = views.map((v, i) => makeAnim(v, i, rankOf.get(i)));
      anims.forEach((a) => byView.set(a.view, a));
      pointerAt = 0;
      if (reducedMotion) {
        for (const a of anims) if (a.mode === 'open') a.view.set({ openness: 1 });
      }
      // Draw the first state at once, then step on every frame.
      step(0);
      request();
    },

    /** Stops the loop for good. */
    stop() {
      running = false;
      if (frameId !== null) cancelFrame(frameId);
      frameId = null;
    },

    /** Freezes the loop (the page is hidden). Timers stand still too. */
    pause() {
      paused = true;
      if (frameId !== null) cancelFrame(frameId);
      frameId = null;
    },

    /** Continues after a pause without a jump in time. */
    resume() {
      if (!paused) return;
      paused = false;
      lastTs = null;
      request();
    },

    isRunning: () => running && !paused,

    /**
     * Tells the eyes where the cursor is.
     * @param {number} x Viewport x.
     * @param {number} y Viewport y.
     */
    setPointer(x, y) {
      pointer = { x, y };
      pointerAt = clock;
    },

    /**
     * Marks an eye as hovered.
     * @param {object} view
     * @param {boolean} on
     */
    setHover(view, on) {
      const a = byView.get(view);
      if (a) a.pointerOver = on;
    },

    /**
     * Marks an eye as focused with the keyboard.
     * @param {object} view
     * @param {boolean} on
     */
    setFocus(view, on) {
      const a = byView.get(view);
      if (a) a.focused = on;
    },

    /**
     * Pokes an eye: it flinches (a fast squint and a tiny shudder, about 250 ms) and then `onDone` runs.
     * An eye that is not fully open, or reduced motion, calls `onDone` at once.
     * @param {object} view The eye view.
     * @param {() => void} onDone Runs when the flinch ends.
     */
    poke(view, onDone) {
      const a = byView.get(view);
      if (!a || reducedMotion || a.mode !== 'open') {
        if (onDone) onDone();
        return;
      }
      if (a.flinch) {
        // A second poke during a flinch only replaces what happens afterwards.
        a.flinch.onDone = onDone;
        return;
      }
      a.flinch = { start: clock, onDone };
      request();
    },

    /**
     * Closes an eye: the lids squeeze shut in 400 ms, a wisp of dust drifts off the seam,
     * and the eye settles to a seam at half opacity.
     * @param {object} view The eye view.
     * @param {{delay?: number, onDone?: () => void}} [options] `delay` in ms; `onDone` runs when the lids are shut.
     */
    closeEye(view, options = {}) {
      const a = byView.get(view);
      if (!a) return;
      if (a.mode === 'closed') {
        if (options.onDone) options.onDone();
        return;
      }
      a.mode = 'closing';
      a.blink = null;
      a.flinch = null;
      a.closeStart = clock + (options.delay || 0);
      a.closeFrom = a.o;
      a.onDone = options.onDone || null;
      request();
    },

    /** Whether an eye has finished closing. */
    isClosed(view) {
      const a = byView.get(view);
      return Boolean(a) && a.mode === 'closed';
    },

    debug: {
      get clock() { return clock; },
      get blinkLog() { return blinkLog; },
      get anims() { return anims; },
      PUPIL_MAX_X,
      PUPIL_MAX_Y
    }
  };
}
