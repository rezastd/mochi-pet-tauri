import { writable, get } from 'svelte/store';

export type SoundscapePreset = 'rain' | 'ocean' | 'lofi_pad';

export interface SoundscapeState {
  isPlaying: boolean;
  preset: SoundscapePreset;
  volume: number;
}

const STORAGE_KEY = 'mochi_soundscape_v1';

function loadSoundscapeState(): SoundscapeState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch {}
  return {
    isPlaying: false,
    preset: 'rain',
    volume: 0.35,
  };
}

let audioCtx: AudioContext | null = null;
let masterGain: GainNode | null = null;
let activeNodes: Array<{ stop?: () => void; disconnect: () => void }> = [];

function getOrCreateContext(): AudioContext {
  if (!audioCtx) {
    const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
    audioCtx = new AudioContextClass();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function stopCurrentSoundscape() {
  activeNodes.forEach((n) => {
    try {
      if (n.stop) n.stop();
      n.disconnect();
    } catch {}
  });
  activeNodes = [];
}

/**
 * Generate 5 seconds of looped pink/white noise in an AudioBuffer
 */
function createNoiseBuffer(ctx: AudioContext): AudioBuffer {
  const bufferSize = ctx.sampleRate * 5;
  const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;

  for (let i = 0; i < bufferSize; i++) {
    const white = Math.random() * 2 - 1;
    // Pink noise Paul Kellet filter
    b0 = 0.99886 * b0 + white * 0.0555179;
    b1 = 0.99332 * b1 + white * 0.0750759;
    b2 = 0.96900 * b2 + white * 0.1538520;
    b3 = 0.86650 * b3 + white * 0.3104856;
    b4 = 0.55000 * b4 + white * 0.5329522;
    b5 = -0.7616 * b5 - white * 0.0168980;
    data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
    b6 = white * 0.115926;
  }
  return buffer;
}

function playRainPreset(ctx: AudioContext, dest: GainNode) {
  const noise = ctx.createBufferSource();
  noise.buffer = createNoiseBuffer(ctx);
  noise.loop = true;

  const lowpass = ctx.createBiquadFilter();
  lowpass.type = 'lowpass';
  lowpass.frequency.setValueAtTime(800, ctx.currentTime);

  const highpass = ctx.createBiquadFilter();
  highpass.type = 'highpass';
  highpass.frequency.setValueAtTime(180, ctx.currentTime);

  noise.connect(lowpass);
  lowpass.connect(highpass);
  highpass.connect(dest);

  noise.start();
  activeNodes.push(noise, lowpass, highpass);
}

function playOceanPreset(ctx: AudioContext, dest: GainNode) {
  const noise = ctx.createBufferSource();
  noise.buffer = createNoiseBuffer(ctx);
  noise.loop = true;

  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(300, ctx.currentTime);

  // LFO to modulate wave swell
  const lfo = ctx.createOscillator();
  lfo.frequency.setValueAtTime(0.12, ctx.currentTime); // ~8s swell

  const lfoGain = ctx.createGain();
  lfoGain.gain.setValueAtTime(250, ctx.currentTime);

  lfo.connect(lfoGain);
  lfoGain.connect(filter.frequency);

  noise.connect(filter);
  filter.connect(dest);

  noise.start();
  lfo.start();
  activeNodes.push(noise, filter, lfo, lfoGain);
}

function playLofiPadPreset(ctx: AudioContext, dest: GainNode) {
  // Cozy ambient pad chords (D minor 9th / F major 7th vibes)
  const notes = [220, 261.63, 329.63, 392.0]; // A3, C4, E4, G4
  notes.forEach((freq, idx) => {
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    // Slight detune for analog warmth
    osc.frequency.setValueAtTime(freq + (idx % 2 === 0 ? 0.4 : -0.4), ctx.currentTime);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(450, ctx.currentTime);

    const padGain = ctx.createGain();
    padGain.gain.setValueAtTime(0.15, ctx.currentTime);

    osc.connect(filter);
    filter.connect(padGain);
    padGain.connect(dest);

    osc.start();
    activeNodes.push(osc, filter, padGain);
  });
}

function createSoundscapeStore() {
  const initial = loadSoundscapeState();
  const { subscribe, set, update } = writable<SoundscapeState>(initial);

  function applyAudio(state: SoundscapeState) {
    if (!state.isPlaying) {
      stopCurrentSoundscape();
      return;
    }

    const ctx = getOrCreateContext();
    if (!masterGain) {
      masterGain = ctx.createGain();
      masterGain.connect(ctx.destination);
    }
    masterGain.gain.setValueAtTime(state.volume, ctx.currentTime);

    stopCurrentSoundscape();

    if (state.preset === 'rain') {
      playRainPreset(ctx, masterGain);
    } else if (state.preset === 'ocean') {
      playOceanPreset(ctx, masterGain);
    } else if (state.preset === 'lofi_pad') {
      playLofiPadPreset(ctx, masterGain);
    }
  }

  return {
    subscribe,
    togglePlay: () => {
      update((s) => {
        const next = { ...s, isPlaying: !s.isPlaying };
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
        applyAudio(next);
        return next;
      });
    },
    setPreset: (preset: SoundscapePreset) => {
      update((s) => {
        const next = { ...s, preset };
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
        if (next.isPlaying) {
          applyAudio(next);
        }
        return next;
      });
    },
    setVolume: (volume: number) => {
      const v = Math.max(0, Math.min(1, volume));
      update((s) => {
        const next = { ...s, volume: v };
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
        if (masterGain && audioCtx) {
          masterGain.gain.setValueAtTime(v, audioCtx.currentTime);
        }
        return next;
      });
    },
    stop: () => {
      update((s) => {
        const next = { ...s, isPlaying: false };
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
        stopCurrentSoundscape();
        return next;
      });
    },
    getSnapshot: () => get({ subscribe }),
  };
}

export const soundscapeStore = createSoundscapeStore();
