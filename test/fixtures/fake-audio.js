// A fake AudioContext that records the nodes it creates, for tests.

class FakeParam {
  constructor(value = 0) {
    this._value = value;
    this.events = [];
    // The highest value the code ever asked for. The default a node starts with does not count.
    this.maxSet = -Infinity;
  }
  get value() { return this._value; }
  set value(v) { this._value = v; this.note(v); }
  note(v) { this.maxSet = Math.max(this.maxSet, v); }
  setValueAtTime(v, t) { this._value = v; this.note(v); this.events.push(['set', v, t]); }
  linearRampToValueAtTime(v, t) { this.note(v); this.events.push(['ramp', v, t]); this._value = v; }
  cancelScheduledValues(t) { this.events.push(['cancel', t]); }
}

class FakeNode {
  constructor(ctx, kind) {
    this.ctx = ctx;
    this.kind = kind;
    this.connections = [];
    this.disconnected = false;
    this.started = false;
    this.stopped = false;
    this.onended = null;
    ctx.nodes.push(this);
  }
  connect(target) { this.connections.push(target); return target; }
  disconnect() { this.disconnected = true; this.connections = []; }
  start(t) { this.started = true; this.startTime = t; }
  stop(t) { this.stopped = true; this.stopTime = t; }
}

/**
 * @param {{state?: string, resumeWorks?: boolean, stereo?: boolean}} [options]
 *   `state` is the starting state ("running" or "suspended"). With `resumeWorks` false, resume() rejects.
 */
export function createFakeAudio(options = {}) {
  const created = [];
  class FakeAudioContext {
    constructor(opts) {
      this.options = opts;
      this.state = options.state ?? 'running';
      this.currentTime = 0;
      this.sampleRate = 8000;
      this.nodes = [];
      this.closed = false;
      this.destination = new FakeNode(this, 'destination');
      created.push(this);
    }
    _gain() { const n = new FakeNode(this, 'gain'); n.gain = new FakeParam(1); return n; }
    createGain() { return this._gain(); }
    createOscillator() { const n = new FakeNode(this, 'oscillator'); n.frequency = new FakeParam(440); n.type = 'sine'; return n; }
    createBiquadFilter() { const n = new FakeNode(this, 'filter'); n.frequency = new FakeParam(350); n.Q = new FakeParam(1); n.type = 'lowpass'; return n; }
    createBufferSource() { const n = new FakeNode(this, 'bufferSource'); n.buffer = null; n.loop = false; return n; }
    createStereoPanner() { if (options.stereo === false) return undefined; const n = new FakeNode(this, 'panner'); n.pan = new FakeParam(0); return n; }
    createBuffer(channels, length, rate) {
      const data = new Float32Array(length);
      return { length, sampleRate: rate, numberOfChannels: channels, getChannelData: () => data };
    }
    resume() {
      if (options.resumeWorks === false) return Promise.reject(new Error('not allowed'));
      this.state = 'running';
      return Promise.resolve();
    }
    close() { this.closed = true; this.state = 'closed'; return Promise.resolve(); }
  }
  if (options.stereo === false) FakeAudioContext.prototype.createStereoPanner = undefined;
  return {
    AudioContextClass: FakeAudioContext,
    created,
    last: () => created[created.length - 1],
    ofKind: (kind) => (created.length ? created[created.length - 1].nodes.filter((n) => n.kind === kind) : [])
  };
}
