import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createOverlay } from '../../src/content/overlay.js';
import { createAmbience } from '../../src/content/audio.js';
import { createPage, createOverlayChrome, makeTabData } from '../fixtures/dom.js';
import { createFakeFrames } from '../fixtures/frames.js';
import { createFakeAudio } from '../fixtures/fake-audio.js';

let page;
let chrome;
let overlay;
let frames;
let fake;

const shadow = () => overlay.debug.shadow;
const soundButton = () => shadow().querySelector('.sound');
const settle = () => vi.advanceTimersByTimeAsync(0);
const sentSettings = () => chrome.runtime.sent.filter((m) => m.type === 'setSetting');

async function setup({ sound = false, n = 8, audioOptions, reduced = false, noAudio = false } = {}) {
  page = createPage();
  frames = createFakeFrames();
  fake = createFakeAudio(audioOptions);
  page.window.requestAnimationFrame = frames.requestFrame;
  page.window.cancelAnimationFrame = frames.cancelFrame;
  if (reduced) page.window.matchMedia = (q) => ({ matches: q.includes('reduce'), addEventListener() {}, removeEventListener() {} });
  Object.defineProperty(page.window, 'innerWidth', { value: 1440, configurable: true });
  Object.defineProperty(page.window, 'innerHeight', { value: 900, configurable: true });
  chrome = createOverlayChrome({
    getTabData: makeTabData(n, { sound }),
    block: (m) => ({ results: Object.fromEntries(m.domains.map((d) => [d, true])) }),
    setSetting: { ok: true }
  });
  overlay = createOverlay({
    document: page.document,
    window: page.window,
    chrome,
    random: () => 0.5,
    createAudio: noAudio ? () => null : () => createAmbience({ AudioContextClass: fake.AudioContextClass })
  });
  await overlay.open();
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  overlay && overlay.close();
  vi.useRealTimers();
});

describe('off by default', () => {
  it('says "Sound: off", creates no audio context and makes no sound while the eyes open', async () => {
    await setup({ sound: false });
    expect(soundButton().textContent).toBe('Sound: off');
    frames.advance(8000);
    expect(fake.created).toHaveLength(0);
    shadow().querySelector('.root').dispatchEvent(new page.window.Event('pointerdown', { bubbles: true }));
    page.window.dispatchEvent(new page.window.KeyboardEvent('keydown', { key: 'a' }));
    expect(fake.created).toHaveLength(0);
    expect(chrome.runtime.sent.filter((m) => m.type === 'setSetting')).toEqual([]);
  });
});

describe('turning it on', () => {
  it('persists the choice and starts the sound inside the same click', async () => {
    await setup();
    soundButton().click();
    expect(sentSettings()).toEqual([{ type: 'setSetting', key: 'sound', value: true }]);
    expect(fake.created).toHaveLength(1);
    expect(fake.ofKind('oscillator').length).toBe(3);
    expect(soundButton().textContent).toBe('Sound: on');
    expect(soundButton().getAttribute('aria-pressed')).toBe('true');
  });

  it('plays a breath for an eye that wakes on its own afterwards, panned toward it, at most one per 1.2 s', async () => {
    await setup({ n: 12 });
    soundButton().click();
    const move = (x) => page.window.dispatchEvent(new page.window.MouseEvent('pointermove', { clientX: x, clientY: 880 }));
    // The cursor keeps moving at the bottom left, so there is no still moment and the far eyes wake one by one.
    for (let i = 0; i < 400; i += 1) {
      move(10 + (i % 2));
      frames.advance(100);
      for (const s of fake.ofKind('bufferSource')) if (s.onended) { s.onended(); }
    }
    const total = fake.ofKind('bufferSource').length;
    expect(total).toBeGreaterThan(2);
    expect(total).toBeLessThanOrEqual(Math.ceil(40000 / 1200) + 1);
    const pans = fake.ofKind('panner').map((p) => p.pan.value);
    expect(pans.every((p) => p >= -0.6 && p <= 0.6)).toBe(true);
    expect(new Set(pans).size).toBeGreaterThan(2);
  });

  it('plays one creak, and no breath per eye, when the cursor is still and the whole room opens', async () => {
    await setup({ n: 12 });
    soundButton().click();
    frames.advance(1900);
    const sources = fake.ofKind('bufferSource').length;
    const tones = fake.ofKind('oscillator').length;
    frames.advance(1700);
    // The creak is one noise source and one tone; the 12 eyes add no further breaths.
    expect(fake.ofKind('bufferSource').length).toBe(sources + 1);
    expect(fake.ofKind('oscillator').length).toBe(tones + 1);
    expect(fake.ofKind('gain')[0].gain.maxSet).toBeLessThanOrEqual(0.08);
    expect(overlay.debug.views.every((v) => v.state.openness > 0.99)).toBe(true);
  });

  it('does not breathe for eyes that opened before the sound started', async () => {
    await setup({ n: 5 });
    frames.advance(6000);
    soundButton().click();
    frames.advance(3000);
    expect(fake.ofKind('bufferSource')).toHaveLength(0);
  });

  it('keeps the master gain at or below 0.08 through a whole opening', async () => {
    await setup({ n: 30 });
    soundButton().click();
    frames.advance(8000);
    const master = fake.ofKind('gain')[0];
    expect(master.gain.maxSet).toBeLessThanOrEqual(0.08);
  });

  it('still persists the choice when the sound cannot start', async () => {
    await setup({ noAudio: true });
    soundButton().click();
    expect(sentSettings()).toHaveLength(1);
    expect(soundButton().textContent).toBe('Sound: on');
  });

  it('survives a failing message channel', async () => {
    await setup();
    chrome.runtime.sendMessage = () => Promise.reject(new Error('gone'));
    expect(() => soundButton().click()).not.toThrow();
    await settle();
    expect(fake.created).toHaveLength(1);
  });
});

describe('turning it off', () => {
  it('persists the choice and fades the sound out over 1.5 s before releasing everything', async () => {
    await setup();
    soundButton().click();
    soundButton().click();
    expect(sentSettings().map((m) => m.value)).toEqual([true, false]);
    expect(soundButton().textContent).toBe('Sound: off');
    const master = fake.ofKind('gain')[0];
    expect(master.gain.events.at(-1)[0]).toBe('ramp');
    expect(master.gain.events.at(-1)[1]).toBe(0);
    expect(fake.last().closed).toBe(false);
    await vi.advanceTimersByTimeAsync(1700);
    expect(fake.last().closed).toBe(true);
    expect(fake.last().nodes.filter((n) => n.kind !== 'destination').every((n) => n.disconnected)).toBe(true);
  });

  it('can be turned on again with a fresh context', async () => {
    await setup();
    soundButton().click();
    soundButton().click();
    soundButton().click();
    expect(fake.created).toHaveLength(2);
  });
});

describe('sound that was already on', () => {
  it('shows "Sound: on" but waits for a user gesture before creating the context', async () => {
    await setup({ sound: true });
    expect(soundButton().textContent).toBe('Sound: on');
    frames.advance(3000);
    expect(fake.created).toHaveLength(0);
    shadow().querySelector('.bar').dispatchEvent(new page.window.Event('pointerdown', { bubbles: true }));
    expect(fake.created).toHaveLength(1);
    shadow().querySelector('.bar').dispatchEvent(new page.window.Event('pointerdown', { bubbles: true }));
    expect(fake.created).toHaveLength(1);
  });

  it('also starts on the first key press', async () => {
    await setup({ sound: true });
    page.window.dispatchEvent(new page.window.KeyboardEvent('keydown', { key: 'Tab' }));
    expect(fake.created).toHaveLength(1);
  });

  it('stays silent without errors when the browser keeps the context suspended, and retries on the next press', async () => {
    await setup({ sound: true, audioOptions: { state: 'suspended', resumeWorks: false } });
    const bar = shadow().querySelector('.bar');
    expect(() => bar.dispatchEvent(new page.window.Event('pointerdown', { bubbles: true }))).not.toThrow();
    await settle();
    frames.advance(8000);
    expect(fake.ofKind('bufferSource')).toHaveLength(0);
    let resumes = 0;
    fake.last().resume = () => { resumes += 1; fake.last().state = 'running'; return Promise.resolve(); };
    bar.dispatchEvent(new page.window.Event('pointerdown', { bubbles: true }));
    expect(resumes).toBe(1);
  });
});

describe('ending the sound', () => {
  it('fades out when the overlay closes, even though the overlay is gone at once', async () => {
    await setup();
    soundButton().click();
    overlay.close();
    expect(page.document.querySelector('whe-overlay')).toBeNull();
    const master = fake.ofKind('gain')[0];
    expect(master.gain.events.at(-1)[1]).toBe(0);
    expect(fake.last().closed).toBe(false);
    await vi.advanceTimersByTimeAsync(1700);
    expect(fake.last().closed).toBe(true);
  });

  it('fades out when the last eye shuts', async () => {
    await setup({ n: 3 });
    soundButton().click();
    frames.advance(6000);
    shadow().querySelector('.close-all').click();
    await settle();
    frames.advance(2500);
    expect(shadow().querySelector('.counter').textContent).toBe('All 3 eyes are closed.');
    expect(fake.ofKind('gain')[0].gain.events.at(-1)[1]).toBe(0);
    await vi.advanceTimersByTimeAsync(1700);
    expect(fake.last().closed).toBe(true);
  });

  it('does not start when the overlay was closed before the first gesture', async () => {
    await setup({ sound: true });
    overlay.close();
    expect(fake.created).toHaveLength(0);
  });
});

describe('reduced motion', () => {
  it('keeps the hum but plays no breaths and no creak, because nothing wakes', async () => {
    await setup({ reduced: true, n: 10 });
    soundButton().click();
    frames.advance(5000);
    expect(fake.ofKind('oscillator').length).toBe(3);
    expect(fake.ofKind('bufferSource')).toHaveLength(0);
  });
});
