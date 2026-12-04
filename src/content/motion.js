// The one animation loop. A single requestAnimationFrame callback steps every eye.
//
// Each eye has a small state machine: live (asleep or awake, with blinks), closing, closed (blocked).
// A live eye follows the gaze policy (core/gaze.js): it starts asleep, wakes at the edge of the
// cursor's neighbourhood, snaps shut when the cursor comes near, and all eyes wake together when the
// cursor has been still for 2 s. Waking, resting and attention are timestamps compared with the loop
// clock, so there are no per-eye timers. The clock advances only while the loop runs, so pausing
// freezes every timer and nothing fires in unison when the page comes back.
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
import {
  GAZE,
  gazeZone,
  awakeCap,
  keepers,
  easeOutCubicInverse,
  attentionSpan,
  restSpan,
  drowseMs,
  stillnessWake,
  settleDelay,
  pryOpenness
} from '../core/gaze.js';

export const TIMING = Object.freeze({
  hoverMs: 160,
  reducedFadeMs: 150,
  blinkMs: 140,
  doubleBlinkMs: 220,
  doubleBlinkGapMs: 90,
  closeMs: 400,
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
  maxStepMs: 100,
  /** Least time between two breaths of sound for peripheral wakes. */
  breathGapMs: 1200
});

// Lid progress above which a closing eye still counts as open for the density cap.
const STILL_OPEN_W = 0.2;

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
 * @param {(view: object) => void} [options.onOpenStart] Called when an eye wakes on its own (used for the breath sound, at most one per 1.2 s).
 * @param {() => void} [options.onStillness] Called once when the cursor has been still and every eye wakes together (used for the creak).
 * @returns {object} start, stop, pause, resume, setPointer, setHover, setFocus, poke, release, closeEye, isRunning, debug.
 */
export function createMotion({ views, requestFrame, cancelFrame, rand, reducedMotion, onOpenStart, onStillness }) {
  let anims = [];
  const byView = new Map();
  let clock = 0;
  let lastTs = null;
  let frameId = null;
  let running = false;
  let paused = false;
  let pointer = null;
  let pointerAt = 0;
  let stillActive = false;
  let held = null;
  let scan = 0;
  let lastBreath = -Infinity;
  const blinkLog = [];

  function makeAnim(view, index, rank) {
    const closed = Boolean(view.eye.closed);
    const timing = openingTiming(rank, rand(), rand());
    const a = {
      view,
      index,
      rank,
      mode: closed ? 'closed' : 'live',
      // Lid progress 0..1. The lid openness is easeOutCubic(w), so every direction of travel is continuous.
      w: 0,
      o: 0,
      // What the gaze policy wants: 1 awake, 0 asleep.
      policy: 0,
      riseMs: timing.duration,
      openMs: timing.duration,
      fallMs: drowseMs(rand()),
      wakeAt: null,
      sleepAt: Infinity,
      restUntil: 0,
      stillOpenMs: 600,
      nextBlink: Infinity,
      blink: null,
      closeStart: 0,
      closeFrom: 1,
      closeDuration: reducedMotion ? TIMING.reducedFadeMs : TIMING.closeMs,
      onDone: null,
      settleStart: closed ? -Infinity : 0,
      fade: closed ? 1 : 0,
      dustStart: null,
      hover: 0,
      pointerOver: false,
      focused: false,
      focusParts: false,
      focus: 0,
      near: 0,
      flinch: null,
      pry: null,
      settling: false,
      blood: 0,
      shx: 0,
      shy: 0,
      squeeze: 1,
      lookX: 0,
      lookY: 0,
      phase: rand() * Math.PI * 2
    };
    if (reducedMotion && !closed) a.w = easeOutCubicInverse(GAZE.reducedOpen);
    a.o = reducedMotion && !closed ? GAZE.reducedOpen : easeOutCubic(a.w);
    return a;
  }

  function scheduleBlink(a, from) {
    a.nextBlink = reducedMotion ? Infinity : from + nextBlinkDelay(rand());
  }

  function startBlink(a) {
    const double = isDoubleBlink(rand());
    const first = double ? TIMING.doubleBlinkMs : TIMING.blinkMs;
    // The blink starts at its scheduled time, not at the frame that noticed it, so timings stay exact.
    const start = a.nextBlink;
    blinkLog.push({ index: a.index, at: start });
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

  // The openness the eye is heading for: awake, held open by a label, parted by keyboard focus, or asleep.
  function targetOpenness(a) {
    if (reducedMotion) return GAZE.reducedOpen;
    let t = a.policy;
    if (a === held) t = Math.max(t, GAZE.pryOpen);
    if (a.focusParts) t = Math.max(t, GAZE.focusOpen);
    return t;
  }

  function stepOpenness(a, dt) {
    switch (a.mode) {
      case 'live': {
        if (a.pry) {
          const p = (clock - a.pry.start) / GAZE.pryMs;
          if (p >= 1) {
            const done = a.pry.onDone;
            a.w = easeOutCubicInverse(Math.max(a.pry.from, GAZE.pryOpen));
            a.o = easeOutCubic(a.w);
            a.pry = null;
            a.shx = 0;
            a.shy = 0;
            if (done) done();
          } else {
            // Reluctant and twitchy: three tugs, slipping back in between, with a tiny shudder.
            a.o = Math.max(a.pry.from, pryOpenness(p));
            const sh = shudder(p);
            a.shx = sh.x;
            a.shy = sh.y;
          }
          break;
        }
        const targetW = easeOutCubicInverse(targetOpenness(a));
        if (a.w < targetW) a.w = Math.min(targetW, a.w + dt / a.openMs);
        else if (a.w > targetW) a.w = Math.max(targetW, a.w - dt / a.fallMs);
        const watching = a.w >= GAZE.watchingW;
        if (!reducedMotion) {
          // Only an awake eye blinks.
          if (!watching && !a.blink) a.nextBlink = Infinity;
          if (watching && !a.blink && a.nextBlink === Infinity) scheduleBlink(a, clock);
          if (watching && !a.blink && clock >= a.nextBlink) startBlink(a);
        }
        let o = reducedMotion ? GAZE.reducedOpen : easeOutCubic(a.w);
        if (a.blink) {
          if (clock >= a.blink.end) {
            a.blink = null;
            if (watching) scheduleBlink(a, clock);
          } else {
            o *= blinkOpennessAt(a);
          }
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
            o = Math.min(o, 1 - (1 - FLINCH_OPENNESS) * flinchDepth(p));
            const sh = shudder(p);
            a.shx = sh.x;
            a.shy = sh.y;
          }
        }
        a.o = o;
        break;
      }
      case 'closing': {
        const p = (clock - a.closeStart) / a.closeDuration;
        if (p < 0) break;
        if (p >= 1) {
          a.o = 0;
          a.w = 0;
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
    const dormant = a.mode === 'closed' || a.mode === 'closing' || a.o <= 0;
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
    // A sleeping eye is not redrawn: it is aimed when it wakes (see `aim`).
    if (a.w === 0 && !a.pry && a.mode === 'live') return;
    if (!dormant) {
      // The idle drift is only for a cursor that is not known; a known cursor is stared at.
      const idle = !reducedMotion && !pointer && clock - pointerAt >= TIMING.idleMs;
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

  // Blood creeps in while an eye is pried open or held by its label, and drains more slowly.
  function stepBlood(a, dt) {
    const target = a === held && a.mode === 'live' ? 1 : 0;
    const inMs = reducedMotion ? TIMING.reducedFadeMs : GAZE.bloodInMs;
    const outMs = reducedMotion ? TIMING.reducedFadeMs : GAZE.bloodOutMs;
    a.blood = target > a.blood ? Math.min(target, a.blood + dt / inMs) : Math.max(target, a.blood - dt / outMs);
  }

  // --- the gaze policy ----------------------------------------------------------------------

  const edgeDistance = (a) => (pointer ? Math.hypot(pointer.x - a.view.state.cx, pointer.y - a.view.state.cy) - a.view.state.r : Infinity);

  // Points an eye at the cursor at once. Used when an eye starts to open, so it opens already staring.
  function aim(a) {
    if (!pointer) return;
    const r = a.view.state.r;
    const o = pupilOffset(pointer, { x: a.view.state.cx, y: a.view.state.cy }, r, a.view.traits ? a.view.traits.tilt : 0);
    a.lookX = o.x / r;
    a.lookY = o.y / r;
  }

  function wake(a, together) {
    a.policy = 1;
    a.settling = false;
    a.wakeAt = null;
    a.openMs = together ? a.stillOpenMs : a.riseMs;
    a.sleepAt = together ? Infinity : clock + attentionSpan(rand());
    aim(a);
    if (!together && onOpenStart && clock - lastBreath >= TIMING.breathGapMs) {
      lastBreath = clock;
      onOpenStart(a.view);
    }
  }

  // The eye slams shut, as if it had never been looking.
  function snapShut(a) {
    a.policy = 0;
    a.settling = false;
    a.wakeAt = null;
    a.sleepAt = Infinity;
    a.fallMs = GAZE.snapMs;
    a.blink = null;
  }

  // The eye tires and closes slowly, then rests before it may wake again.
  function drowse(a) {
    a.policy = 0;
    a.wakeAt = null;
    a.sleepAt = Infinity;
    // An eye told to settle after stillness already chose its closing time (see leaveStillness).
    if (a.settling) a.settling = false;
    else a.fallMs = drowseMs(rand());
    a.restUntil = clock + restSpan(rand());
    a.blink = null;
  }

  const isLive = (a) => a.mode === 'live';

  function enterStillness() {
    stillActive = true;
    let woke = false;
    for (const a of anims) {
      if (!isLive(a)) continue;
      a.sleepAt = Infinity;
      if (a.policy === 1) continue;
      const t = stillnessWake(rand(), rand());
      a.wakeAt = clock + t.delay;
      a.stillOpenMs = t.duration;
      woke = true;
    }
    if (woke && onStillness) onStillness();
  }

  // The cursor moved after a still moment: near eyes snap shut, the farthest keep watching, the rest tire.
  function leaveStillness() {
    stillActive = false;
    const live = anims.filter(isLive);
    const watching = [];
    for (const a of live) {
      if (a.policy === 0) {
        a.wakeAt = null;
      } else if (a !== held) {
        if (edgeDistance(a) < GAZE.nearPx) snapShut(a);
        else watching.push(a);
      }
    }
    const room = Math.max(0, awakeCap(live.length) - (held && isLive(held) && held.policy === 1 ? 1 : 0));
    const keep = new Set(keepers(watching.map(edgeDistance), room).map((i) => watching[i]));
    for (const a of watching) {
      if (keep.has(a)) {
        a.sleepAt = clock + attentionSpan(rand());
      } else {
        // The delay and the slow closing together stay within 2.5 s, so the room is at its density cap by then.
        a.fallMs = drowseMs(rand());
        a.settling = true;
        a.sleepAt = clock + Math.min(settleDelay(rand()), GAZE.settleMaxMs - a.fallMs);
      }
    }
  }

  function stepGaze() {
    if (reducedMotion || anims.length === 0) return;
    // Reading a label is not a still moment: while an eye is held open the rest of the room stays asleep.
    if (!stillActive && !held && clock - pointerAt >= GAZE.stillMs) enterStillness();
    if (stillActive) {
      for (const a of anims) if (isLive(a) && a.wakeAt !== null && clock >= a.wakeAt) wake(a, true);
      return;
    }
    let live = 0;
    let awake = 0;
    for (const a of anims) {
      if (!isLive(a)) continue;
      live += 1;
      // An eye that is still closing counts too, so the room never shows more open eyes than the cap.
      if (a.policy === 1 || a.wakeAt !== null || a.w > STILL_OPEN_W) awake += 1;
    }
    const cap = awakeCap(live);
    const n = anims.length;
    scan = (scan + 1) % n;
    for (let k = 0; k < n; k += 1) {
      const a = anims[(scan + k) % n];
      if (!isLive(a) || a === held) continue;
      // An awake eye is "far" until the cursor comes within 220 px; a sleeping one is "near" until it is beyond 260 px.
      const zone = gazeZone(edgeDistance(a), a.policy === 1 ? 'far' : 'near');
      if (a.policy === 1) {
        if (zone === 'near') snapShut(a);
        else if (clock >= a.sleepAt) drowse(a);
      } else if (a.wakeAt !== null) {
        if (zone === 'near') {
          a.wakeAt = null;
          if (a.w <= STILL_OPEN_W) awake -= 1;
        } else if (clock >= a.wakeAt) {
          wake(a, false);
        }
      } else if (zone === 'far' && clock >= a.restUntil && awake < cap) {
        a.wakeAt = clock + openingTiming(a.rank, rand(), 0).delay;
        awake += 1;
      }
    }
  }

  function step(dt) {
    stepGaze();
    for (const a of anims) {
      stepOpenness(a, dt);
      stepFade(a);
      stepHover(a, dt);
      stepNear(a, dt);
      stepLook(a, dt);
      stepBlood(a, dt);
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
        dust,
        blood: Math.round(a.blood * 500) / 500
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
     * Tells the eyes where the cursor is. A move to the same place is ignored (browsers repeat the last
     * position after a layout change), so it does not end a still moment.
     * @param {number} x Viewport x.
     * @param {number} y Viewport y.
     */
    setPointer(x, y) {
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      if (pointer && pointer.x === x && pointer.y === y) return;
      pointer = { x, y };
      pointerAt = clock;
      if (stillActive) leaveStillness();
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
     * Marks an eye as focused with the keyboard. A focused sleeping eye is parted to 60%, so the focus ring surrounds an eye.
     * @param {object} view
     * @param {boolean} on
     * @param {boolean} [parts] Whether the focus came from the keyboard and should part a sleeping eye (default true).
     *   Focus that follows a mouse click does not, so an eye next to the cursor stays shut.
     */
    setFocus(view, on, parts = true) {
      const a = byView.get(view);
      if (!a) return;
      a.focused = on;
      a.focusParts = on && parts;
      if (a.focusParts && a.mode === 'live' && a.w === 0) aim(a);
    },

    /**
     * Pokes an eye. An awake eye flinches (a fast squint and a tiny shudder, about 250 ms); a sleeping
     * eye is pried open (about 700 ms, twitchy and bloodshot). Then `onDone` runs. The eye is held open
     * (and bloodshot) until `release`, so the cursor beside it does not shut it again. A closed eye, or
     * reduced motion, calls `onDone` at once (with reduced motion the eye is still held, for the red cast).
     * @param {object} view The eye view.
     * @param {() => void} onDone Runs when the flinch or prying ends.
     */
    poke(view, onDone) {
      const a = byView.get(view);
      if (!a || a.mode !== 'live') {
        if (onDone) onDone();
        return;
      }
      held = a;
      aim(a);
      // Going for one eye ends a still moment: the rest of the room goes back to the edge of your vision.
      if (stillActive) leaveStillness();
      if (reducedMotion) {
        if (onDone) onDone();
        return;
      }
      const busy = a.flinch || a.pry;
      if (busy) {
        // A second poke during a flinch or prying only replaces what happens afterwards.
        busy.onDone = onDone;
        return;
      }
      if (a.w >= GAZE.watchingW) a.flinch = { start: clock, onDone };
      else a.pry = { start: clock, from: a.o, onDone };
      request();
    },

    /**
     * Lets go of the eye that a poke is holding open. It returns to the normal rules and its blood drains.
     * @param {object} [view] Only release if this is the held eye (default: whichever is held).
     */
    release(view) {
      if (!held || (view && byView.get(view) !== held)) return;
      held.fallMs = drowseMs(rand());
      held = null;
      // The 2 s of stillness start again from here, not from the last cursor move.
      pointerAt = clock;
      request();
    },

    /**
     * Closes an eye (blocks it): the lids squeeze shut in 400 ms, a wisp of dust drifts off the seam,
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
      a.policy = 0;
      a.wakeAt = null;
      a.sleepAt = Infinity;
      a.blink = null;
      a.flinch = null;
      a.pry = null;
      if (held === a) held = null;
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
      get stillActive() { return stillActive; },
      get held() { return held ? held.view : null; },
      /** How many eyes want to be awake (or are waking) right now. */
      awakeCount: () => anims.filter((a) => a.mode === 'live' && (a.policy === 1 || a.wakeAt !== null)).length,
      PUPIL_MAX_X,
      PUPIL_MAX_Y
    }
  };
}
