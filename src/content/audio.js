// Ambient sound, made with WebAudio only: no files, no samples.
//
// A 55 Hz hum with a slow gain wobble and a quieter 110 Hz partial, through a
// low-pass filter, plus a soft band-passed noise "breath" when an eye opens.
// Nothing is created until `start()`, which must run inside a user gesture.

/** The master gain never goes above this (requirement R7.4). */
export const MASTER_MAX = 0.08;
export const FADE_OUT_SECONDS = 1.5;
const FADE_IN_SECONDS = 2;
const BREATH_SECONDS = 0.4;
const MAX_BREATHS = 6;
const CREAK_SECONDS = 0.9;

const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);

/**
 * Creates the ambience controller. No audio object exists until `start()` is called.
 * @param {object} options
 * @param {new () => AudioContext} options.AudioContextClass The AudioContext constructor (a fake in tests).
 * @param {(fn: () => void, ms: number) => unknown} [options.schedule] setTimeout, for tests.
 * @returns {{start: Function, resume: Function, breath: Function, creak: Function, fadeOut: Function, dispose: Function, isRunning: Function, state: Function}}
 */
export function createAmbience({ AudioContextClass, schedule = (fn, ms) => setTimeout(fn, ms) }) {
  let ctx = null;
  let master = null;
  let noise = null;
  let disposed = false;
  let fading = false;
  const nodes = []; // everything to stop and disconnect on dispose
  const sources = new Map(); // running one-shot noise sources, each with the nodes of its chain

  function track(node) {
    nodes.push(node);
    return node;
  }

  function setMaster(value, atTime, ramp) {
    const v = clamp(value, 0, MASTER_MAX);
    if (ramp) master.gain.linearRampToValueAtTime(v, atTime);
    else master.gain.setValueAtTime(v, atTime);
  }

  function buildGraph() {
    const t = ctx.currentTime;
    master = track(ctx.createGain());
    // A gain node starts at 1: silence it before anything is connected to it.
    master.gain.value = 0;
    master.gain.setValueAtTime(0, t);
    master.connect(ctx.destination);

    // The low-pass keeps the hum soft and takes the edge off the breath.
    const lowpass = track(ctx.createBiquadFilter());
    lowpass.type = 'lowpass';
    lowpass.frequency.setValueAtTime(400, t);
    lowpass.connect(master);

    const hum = track(ctx.createGain());
    hum.gain.setValueAtTime(0.5, t);
    hum.connect(lowpass);

    const base = track(ctx.createOscillator());
    base.type = 'sine';
    base.frequency.setValueAtTime(55, t);
    base.connect(hum);

    const partial = track(ctx.createOscillator());
    partial.type = 'sine';
    partial.frequency.setValueAtTime(110, t);
    const partialGain = track(ctx.createGain());
    partialGain.gain.setValueAtTime(0.18, t);
    partial.connect(partialGain);
    partialGain.connect(lowpass);

    // A very slow wobble of the hum's loudness (0.07 Hz).
    const lfo = track(ctx.createOscillator());
    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(0.07, t);
    const lfoDepth = track(ctx.createGain());
    lfoDepth.gain.setValueAtTime(0.2, t);
    lfo.connect(lfoDepth);
    lfoDepth.connect(hum.gain);

    base.start(t);
    partial.start(t);
    lfo.start(t);

    // Noise made at run time: half a second is enough, it is looped through a band-pass.
    const length = Math.max(1, Math.floor(ctx.sampleRate * 0.5));
    noise = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < length; i += 1) data[i] = Math.random() * 2 - 1;

    setMaster(MASTER_MAX, t + FADE_IN_SECONDS, true);
  }

  const api = {
    /**
     * Creates the audio graph and starts the hum. Call it inside a click or key press.
     * If the browser keeps the context suspended, the sound stays silent until `resume()`.
     */
    start() {
      if (ctx || disposed) return;
      try {
        ctx = new AudioContextClass({ latencyHint: 'playback' });
        buildGraph();
      } catch {
        api.dispose();
        return;
      }
      api.resume();
    },

    /** Tries to resume a suspended context. Safe to call at any time; failures are ignored. */
    resume() {
      if (!ctx || disposed || ctx.state === 'running') return;
      try {
        const result = ctx.resume();
        if (result && typeof result.catch === 'function') result.catch(() => {});
      } catch {
        // Stay silent and try again on the next gesture.
      }
    },

    /**
     * A short breath of filtered noise, panned a little toward the eye.
     * @param {number} pan -1 for the far left of the screen, 1 for the far right.
     */
    breath(pan = 0) {
      if (!ctx || disposed || fading || ctx.state !== 'running' || sources.size >= MAX_BREATHS) return;
      try {
        const t = ctx.currentTime;
        const source = ctx.createBufferSource();
        source.buffer = noise;
        source.loop = true;
        const band = ctx.createBiquadFilter();
        band.type = 'bandpass';
        band.frequency.setValueAtTime(1800, t);
        band.Q.setValueAtTime(1.2, t);
        const env = ctx.createGain();
        env.gain.setValueAtTime(0, t);
        env.gain.linearRampToValueAtTime(0.35, t + 0.14);
        env.gain.linearRampToValueAtTime(0, t + BREATH_SECONDS);
        source.connect(band);
        band.connect(env);
        let tail = env;
        let panner = null;
        if (typeof ctx.createStereoPanner === 'function') {
          panner = ctx.createStereoPanner();
          panner.pan.setValueAtTime(clamp(pan, -1, 1) * 0.6, t);
          env.connect(panner);
          tail = panner;
        }
        tail.connect(master);
        const chain = [source, band, env, panner].filter(Boolean);
        sources.set(source, chain);
        source.onended = () => {
          sources.delete(source);
          for (const n of chain) n.disconnect();
        };
        source.start(t);
        source.stop(t + BREATH_SECONDS + 0.05);
      } catch {
        // A failed breath is not worth an error.
      }
    },

    /**
     * One soft, wet creak for the moment the whole room opens at once: a low swell of band-passed noise
     * with a short falling tone under it, quieter than a breath.
     */
    creak() {
      if (!ctx || disposed || fading || ctx.state !== 'running' || sources.size >= MAX_BREATHS) return;
      try {
        const t = ctx.currentTime;
        const source = ctx.createBufferSource();
        source.buffer = noise;
        source.loop = true;
        const band = ctx.createBiquadFilter();
        band.type = 'bandpass';
        band.frequency.setValueAtTime(900, t);
        band.Q.setValueAtTime(4, t);
        const env = ctx.createGain();
        env.gain.setValueAtTime(0, t);
        env.gain.linearRampToValueAtTime(0.22, t + 0.35);
        env.gain.linearRampToValueAtTime(0, t + CREAK_SECONDS);
        source.connect(band);
        band.connect(env);
        env.connect(master);
        // A short falling tone, 180 Hz to 120 Hz: the wet part of the sound.
        const tone = ctx.createOscillator();
        tone.type = 'sine';
        tone.frequency.setValueAtTime(180, t);
        tone.frequency.linearRampToValueAtTime(120, t + 0.6);
        const toneGain = ctx.createGain();
        toneGain.gain.setValueAtTime(0, t);
        toneGain.gain.linearRampToValueAtTime(0.14, t + 0.25);
        toneGain.gain.linearRampToValueAtTime(0, t + 0.7);
        tone.connect(toneGain);
        toneGain.connect(master);
        const chain = [source, band, env, tone, toneGain];
        sources.set(source, chain);
        source.onended = () => {
          sources.delete(source);
          for (const n of chain) n.disconnect();
        };
        source.start(t);
        tone.start(t);
        tone.stop(t + 0.75);
        source.stop(t + CREAK_SECONDS + 0.05);
      } catch {
        // A failed creak is not worth an error.
      }
    },

    /**
     * Fades the sound out and then releases every node.
     * @param {number} [seconds] Fade length, 1.5 s by default.
     * @returns {Promise<void>} Resolves when everything has been released.
     */
    fadeOut(seconds = FADE_OUT_SECONDS) {
      if (!ctx || disposed) return Promise.resolve();
      if (fading) return fading;
      const t = ctx.currentTime;
      try {
        master.gain.cancelScheduledValues(t);
        master.gain.setValueAtTime(clamp(master.gain.value, 0, MASTER_MAX), t);
        master.gain.linearRampToValueAtTime(0, t + seconds);
      } catch {
        // Fall through to the timed release.
      }
      fading = new Promise((resolve) => {
        schedule(() => {
          api.dispose();
          resolve();
        }, seconds * 1000 + 50);
      });
      return fading;
    },

    /** Stops and disconnects every node and closes the context. */
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const [source, chain] of sources) {
        for (const n of chain) {
          try {
            if (typeof n.stop === 'function') n.stop();
          } catch {
            // Already stopped.
          }
          n.disconnect();
        }
      }
      sources.clear();
      for (const n of nodes) {
        try {
          if (typeof n.stop === 'function') n.stop();
        } catch {
          // Already stopped.
        }
        try {
          n.disconnect();
        } catch {
          // Already disconnected.
        }
      }
      nodes.length = 0;
      if (ctx) {
        try {
          const closing = ctx.close();
          if (closing && typeof closing.catch === 'function') closing.catch(() => {});
        } catch {
          // Closing twice throws in some browsers.
        }
      }
    },

    isRunning: () => Boolean(ctx) && !disposed && ctx.state === 'running',
    state: () => (disposed ? 'disposed' : ctx ? ctx.state : 'idle')
  };
  return api;
}
