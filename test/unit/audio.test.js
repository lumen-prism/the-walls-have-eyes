import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createAmbience, MASTER_MAX } from '../../src/content/audio.js';
import { createFakeAudio } from '../fixtures/fake-audio.js';

let audio;
let fake;
const make = (options) => {
  fake = createFakeAudio(options);
  audio = createAmbience({ AudioContextClass: fake.AudioContextClass });
  return audio;
};

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('while off', () => {
  it('creates nothing until start is called', () => {
    make();
    expect(fake.created).toHaveLength(0);
    audio.breath(0);
    audio.resume();
    audio.fadeOut();
    expect(fake.created).toHaveLength(0);
    expect(audio.state()).toBe('idle');
  });
});

describe('start', () => {
  it('builds the hum: 55 Hz and 110 Hz sines, a 0.07 Hz wobble and a 400 Hz low-pass', () => {
    make();
    audio.start();
    const osc = fake.ofKind('oscillator');
    expect(osc.map((o) => o.frequency.value).sort((a, b) => a - b)).toEqual([0.07, 55, 110]);
    expect(osc.every((o) => o.type === 'sine' && o.started)).toBe(true);
    const lowpass = fake.ofKind('filter').find((f) => f.type === 'lowpass');
    expect(lowpass.frequency.value).toBe(400);
  });

  it('makes the 110 Hz partial quieter than the hum', () => {
    make();
    audio.start();
    const gains = fake.ofKind('gain').map((g) => g.gain.events[0][1]);
    expect(gains).toContain(0.5);
    expect(gains).toContain(0.18);
  });

  it('wires the wobble to the hum gain', () => {
    make();
    audio.start();
    const hum = fake.ofKind('gain').find((g) => g.gain.events[0][1] === 0.5);
    const depth = fake.ofKind('gain').find((g) => g.gain.events[0][1] === 0.2);
    expect(depth.connections).toContain(hum.gain);
  });

  it('keeps the master gain at or below 0.08, always', () => {
    make();
    audio.start();
    const master = fake.ofKind('gain')[0];
    expect(master.connections).toContain(fake.last().destination);
    expect(master.gain.maxSet).toBeLessThanOrEqual(0.08);
    expect(MASTER_MAX).toBe(0.08);
    fake.last().currentTime = 5;
    audio.breath(0);
    audio.fadeOut();
    expect(master.gain.maxSet).toBeLessThanOrEqual(0.08);
    expect(master.gain.events.filter(([kind]) => kind === 'set' || kind === 'ramp').every(([, v]) => v <= 0.08)).toBe(true);
  });

  it('fades in gently instead of starting at full volume', () => {
    make();
    audio.start();
    const master = fake.ofKind('gain')[0];
    expect(master.gain.events[0]).toEqual(['set', 0, 0]);
    expect(master.gain.events.at(-1)[0]).toBe('ramp');
    expect(master.gain.events.at(-1)[2]).toBeGreaterThanOrEqual(1);
  });

  it('starts only once', () => {
    make();
    audio.start();
    audio.start();
    expect(fake.created).toHaveLength(1);
  });

  it('creates noise at run time instead of loading a sample', () => {
    make();
    audio.start();
    audio.breath(0);
    const source = fake.ofKind('bufferSource')[0];
    const data = source.buffer.getChannelData(0);
    expect(data.length).toBeGreaterThan(100);
    expect(data.some((v) => v !== 0)).toBe(true);
    expect(Math.max(...data)).toBeLessThanOrEqual(1);
    expect(Math.min(...data)).toBeGreaterThanOrEqual(-1);
  });

  it('stays silent and quiet when the AudioContext constructor throws', () => {
    audio = createAmbience({ AudioContextClass: class { constructor() { throw new Error('no audio'); } } });
    expect(() => audio.start()).not.toThrow();
    expect(audio.isRunning()).toBe(false);
    expect(() => audio.breath(0)).not.toThrow();
  });
});

describe('suspended contexts', () => {
  it('does not throw, makes no breath, and resumes on request', async () => {
    make({ state: 'suspended', resumeWorks: true });
    expect(() => audio.start()).not.toThrow();
    // start() already asked to resume; the fake resolves it, so the context is running.
    await Promise.resolve();
    expect(fake.last().state).toBe('running');
  });

  it('keeps silent while suspended and retries on the next resume', async () => {
    make({ state: 'suspended', resumeWorks: false });
    audio.start();
    await Promise.resolve();
    expect(audio.isRunning()).toBe(false);
    audio.breath(0);
    expect(fake.ofKind('bufferSource')).toHaveLength(0);
    expect(() => audio.resume()).not.toThrow();
    fake.last().resume = () => { fake.last().state = 'running'; return Promise.resolve(); };
    audio.resume();
    expect(audio.isRunning()).toBe(true);
    audio.breath(0);
    expect(fake.ofKind('bufferSource')).toHaveLength(1);
  });

  it('survives a resume that throws', () => {
    make({ state: 'suspended' });
    audio.start();
    fake.last().state = 'suspended';
    fake.last().resume = () => { throw new Error('boom'); };
    expect(() => audio.resume()).not.toThrow();
  });
});

describe('breath', () => {
  beforeEach(() => { make(); audio.start(); });

  it('is band-passed noise around 1.8 kHz lasting 400 ms with a soft attack and release', () => {
    audio.breath(0);
    const band = fake.ofKind('filter').find((f) => f.type === 'bandpass');
    expect(band.frequency.value).toBe(1800);
    const source = fake.ofKind('bufferSource')[0];
    expect(source.started).toBe(true);
    const env = fake.ofKind('gain').at(-1);
    const ramps = env.gain.events.filter((e) => e[0] === 'ramp');
    expect(ramps[0][2]).toBeGreaterThan(0.05);
    expect(ramps[0][2]).toBeLessThan(0.3);
    expect(ramps.at(-1)).toEqual(['ramp', 0, 0.4]);
    expect(env.gain.events[0]).toEqual(['set', 0, 0]);
  });

  it('pans slightly toward the eye, never hard to one side', () => {
    audio.breath(1);
    audio.breath(-1);
    audio.breath(0);
    audio.breath(5);
    const pans = fake.ofKind('panner').map((p) => p.pan.value);
    expect(pans).toEqual([0.6, -0.6, 0, 0.6]);
  });

  it('works without a stereo panner', () => {
    make({ stereo: false });
    audio.start();
    expect(() => audio.breath(0.5)).not.toThrow();
    expect(fake.ofKind('bufferSource')).toHaveLength(1);
  });

  it('releases its nodes when it ends', () => {
    audio.breath(0);
    const source = fake.ofKind('bufferSource')[0];
    source.onended();
    expect(source.disconnected).toBe(true);
    audio.breath(0);
    expect(fake.ofKind('bufferSource')).toHaveLength(2);
  });

  it('limits how many breaths overlap', () => {
    for (let i = 0; i < 20; i += 1) audio.breath(0);
    expect(fake.ofKind('bufferSource').length).toBeLessThanOrEqual(6);
  });

  it('keeps the filter and the noise out of the hum path', () => {
    audio.breath(0);
    const lowpass = fake.ofKind('filter').find((f) => f.type === 'lowpass');
    const band = fake.ofKind('filter').find((f) => f.type === 'bandpass');
    expect(band.connections).not.toContain(lowpass);
  });
});

describe('fadeOut and dispose', () => {
  beforeEach(() => { make(); audio.start(); });

  it('fades the master gain to zero over 1.5 s and then releases everything', async () => {
    fake.last().currentTime = 10;
    const done = audio.fadeOut();
    const master = fake.ofKind('gain')[0];
    expect(master.gain.events.at(-1)).toEqual(['ramp', 0, 11.5]);
    expect(fake.last().closed).toBe(false);
    await vi.advanceTimersByTimeAsync(1400);
    expect(fake.last().closed).toBe(false);
    await vi.advanceTimersByTimeAsync(300);
    await done;
    expect(fake.last().closed).toBe(true);
    expect(audio.state()).toBe('disposed');
  });

  it('stops and disconnects every node it created, including a running breath', async () => {
    audio.breath(0);
    const done = audio.fadeOut();
    await vi.advanceTimersByTimeAsync(2000);
    await done;
    const real = fake.last().nodes.filter((n) => n.kind !== 'destination');
    expect(real.length).toBeGreaterThan(8);
    for (const n of real) expect(n.disconnected).toBe(true);
    for (const n of real.filter((x) => x.kind === 'oscillator' || x.kind === 'bufferSource')) expect(n.stopped).toBe(true);
  });

  it('is quiet right away for new breaths once fading', () => {
    audio.fadeOut();
    audio.breath(0);
    expect(fake.ofKind('bufferSource')).toHaveLength(0);
  });

  it('returns the same promise when asked twice', () => {
    expect(audio.fadeOut()).toBe(audio.fadeOut());
  });

  it('dispose releases at once and can be called twice', () => {
    audio.dispose();
    audio.dispose();
    expect(fake.last().closed).toBe(true);
    expect(fake.ofKind('oscillator').every((o) => o.stopped && o.disconnected)).toBe(true);
    audio.start();
    expect(fake.created).toHaveLength(1);
  });

  it('can fade out a custom time', async () => {
    fake.last().currentTime = 0;
    audio.fadeOut(0.5);
    expect(fake.ofKind('gain')[0].gain.events.at(-1)).toEqual(['ramp', 0, 0.5]);
  });
});

describe('creak (the whole room opens at once)', () => {
  it('does nothing while off, before start, while suspended and after dispose', () => {
    make();
    expect(() => audio.creak()).not.toThrow();
    expect(fake.created).toHaveLength(0);
    make({ state: 'suspended', resumeWorks: false });
    audio.start();
    const before = fake.ofKind('bufferSource').length;
    audio.creak();
    expect(fake.ofKind('bufferSource')).toHaveLength(before);
    make();
    audio.start();
    audio.dispose();
    expect(() => audio.creak()).not.toThrow();
    expect(fake.ofKind('bufferSource')).toHaveLength(0);
  });

  it('is one band-passed noise swell near 900 Hz under a falling 180 to 120 Hz tone, quieter than a breath', () => {
    make();
    audio.start();
    audio.creak();
    const source = fake.ofKind('bufferSource')[0];
    expect(source.started).toBe(true);
    const band = fake.ofKind('filter').filter((f) => f.type === 'bandpass');
    expect(band).toHaveLength(1);
    expect(band[0].frequency.value).toBe(900);
    const tone = fake.ofKind('oscillator').find((o) => o.events === undefined && o.frequency.events.some((e) => e[1] === 120));
    expect(tone).toBeTruthy();
    expect(tone.frequency.events.map((e) => e[1])).toEqual([180, 120]);
    expect(tone.stopped).toBe(true);
    // The swell peaks at 0.22, below the breath's 0.35, and the master stays under its cap.
    const peaks = fake.ofKind('gain').map((g) => g.gain.maxSet);
    expect(peaks).toContain(0.22);
    expect(fake.ofKind('gain')[0].gain.maxSet).toBeLessThanOrEqual(MASTER_MAX);
  });

  it('releases its nodes when it ends, and dispose stops a creak in progress', () => {
    make();
    audio.start();
    audio.creak();
    const source = fake.ofKind('bufferSource')[0];
    source.onended();
    expect(source.disconnected).toBe(true);
    audio.creak();
    const second = fake.ofKind('bufferSource')[1];
    const tones = fake.ofKind('oscillator');
    audio.dispose();
    expect(second.stopped).toBe(true);
    expect(tones.every((t) => t.stopped)).toBe(true);
    expect(fake.ofKind('gain').every((g) => g.disconnected)).toBe(true);
  });

  it('does not creak while fading out', () => {
    make();
    audio.start();
    audio.fadeOut();
    audio.creak();
    expect(fake.ofKind('bufferSource')).toHaveLength(0);
  });
});
