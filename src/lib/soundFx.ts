import { writable, get } from 'svelte/store';

export interface SoundFxSettings {
  enabled: boolean;
  volume: number; // 0.0 to 1.0
}

const SFX_STORAGE_KEY = 'mochi_sfx_settings_v1';

function loadSfxSettings(): SoundFxSettings {
  try {
    const raw = localStorage.getItem(SFX_STORAGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch {}
  return { enabled: true, volume: 0.65 };
}

function createSoundFxStore() {
  const { subscribe, set, update } = writable<SoundFxSettings>(loadSfxSettings());

  return {
    subscribe,
    setVolume: (volume: number) => {
      const v = Math.max(0, Math.min(1, volume));
      update((s) => {
        const next = { ...s, volume: v };
        localStorage.setItem(SFX_STORAGE_KEY, JSON.stringify(next));
        return next;
      });
    },
    toggleEnabled: () => {
      update((s) => {
        const next = { ...s, enabled: !s.enabled };
        localStorage.setItem(SFX_STORAGE_KEY, JSON.stringify(next));
        return next;
      });
    },
    getSnapshot: () => get({ subscribe }),
  };
}

export const soundFxStore = createSoundFxStore();

let audioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!audioCtx) {
    const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
    if (AudioContextClass) {
      audioCtx = new AudioContextClass();
    }
  }
  if (audioCtx && audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

/**
 * Play a cute bubble / spring boing sound when poked
 */
export function playPokeSound() {
  const s = soundFxStore.getSnapshot();
  if (!s.enabled || s.volume <= 0) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = 'sine';
  osc.frequency.setValueAtTime(420, now);
  osc.frequency.exponentialRampToValueAtTime(780, now + 0.08);
  osc.frequency.exponentialRampToValueAtTime(320, now + 0.18);

  gain.gain.setValueAtTime(0.01, now);
  gain.gain.linearRampToValueAtTime(0.35 * s.volume, now + 0.03);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);

  osc.connect(gain);
  gain.connect(ctx.destination);

  osc.start(now);
  osc.stop(now + 0.23);
}

/**
 * Play a warm harmonic chime / purr / pet reaction when petted
 */
export function playPetSound(petType?: string) {
  const s = soundFxStore.getSnapshot();
  if (!s.enabled || s.volume <= 0) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;

  if (petType === 'cat') {
    // Cute kitty meow / purr glide
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(650, now);
    osc.frequency.exponentialRampToValueAtTime(920, now + 0.12);
    osc.frequency.exponentialRampToValueAtTime(600, now + 0.35);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.25 * s.volume, now + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.4);
    return;
  }

  if (petType === 'shiba') {
    // Playful double yip / puppy bark
    [0, 0.12].forEach((delay) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const st = now + delay;
      osc.type = 'sine';
      osc.frequency.setValueAtTime(540, st);
      osc.frequency.exponentialRampToValueAtTime(780, st + 0.05);
      osc.frequency.exponentialRampToValueAtTime(420, st + 0.11);
      gain.gain.setValueAtTime(0.001, st);
      gain.gain.linearRampToValueAtTime(0.3 * s.volume, st + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, st + 0.12);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(st);
      osc.stop(st + 0.13);
    });
    return;
  }

  if (petType === 'bunny') {
    // Soft bunny hop chirp
    const freqs = [620, 880];
    freqs.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const st = now + idx * 0.08;
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, st);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.25, st + 0.12);
      gain.gain.setValueAtTime(0.001, st);
      gain.gain.linearRampToValueAtTime(0.22 * s.volume, st + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, st + 0.22);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(st);
      osc.stop(st + 0.23);
    });
    return;
  }

  if (petType === 'penguin') {
    // Sweet penguin peep
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(820, now);
    osc.frequency.exponentialRampToValueAtTime(1180, now + 0.08);
    osc.frequency.exponentialRampToValueAtTime(950, now + 0.2);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.24 * s.volume, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.26);
    return;
  }

  if (petType === 'dino') {
    // Cute cheerful mini rawr trill
    [0, 0.06, 0.14].forEach((delay, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const st = now + delay;
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(320 + i * 140, st);
      osc.frequency.exponentialRampToValueAtTime(560 + i * 100, st + 0.08);
      gain.gain.setValueAtTime(0.001, st);
      gain.gain.linearRampToValueAtTime(0.24 * s.volume, st + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, st + 0.18);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(st);
      osc.stop(st + 0.19);
    });
    return;
  }

  const freqs = [523.25, 659.25, 783.99]; // C5, E5, G5 chord
  freqs.forEach((freq, idx) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sine';
    const startTime = now + idx * 0.05;
    osc.frequency.setValueAtTime(freq, startTime);
    osc.frequency.exponentialRampToValueAtTime(freq * 1.05, startTime + 0.3);

    gain.gain.setValueAtTime(0.001, startTime);
    gain.gain.linearRampToValueAtTime(0.2 * s.volume, startTime + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + 0.45);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(startTime);
    osc.stop(startTime + 0.46);
  });
}

/**
 * Play cute munch / eat sound
 */
export function playFeedSound() {
  const s = soundFxStore.getSnapshot();
  if (!s.enabled || s.volume <= 0) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  [0, 0.12, 0.24].forEach((delay) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const startTime = now + delay;

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(280 + delay * 80, startTime);
    osc.frequency.exponentialRampToValueAtTime(140, startTime + 0.09);

    gain.gain.setValueAtTime(0.25 * s.volume, startTime);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + 0.1);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(startTime);
    osc.stop(startTime + 0.11);
  });
}

/**
 * Play ascending fanfare for Level-Up or goal completion
 */
export function playLevelUpSound() {
  const s = soundFxStore.getSnapshot();
  if (!s.enabled || s.volume <= 0) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const notes = [523.25, 659.25, 783.99, 1046.5]; // C5, E5, G5, C6
  notes.forEach((freq, idx) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const startTime = now + idx * 0.1;

    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, startTime);

    gain.gain.setValueAtTime(0.001, startTime);
    gain.gain.linearRampToValueAtTime(0.3 * s.volume, startTime + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + 0.35);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(startTime);
    osc.stop(startTime + 0.36);
  });
}

/**
 * Play resonant meditation chime for Pomodoro Focus start
 */
export function playFocusStartSound() {
  const s = soundFxStore.getSnapshot();
  if (!s.enabled || s.volume <= 0) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = 'sine';
  osc.frequency.setValueAtTime(440, now); // A4 singing bowl
  osc.frequency.exponentialRampToValueAtTime(436, now + 1.2);

  gain.gain.setValueAtTime(0.001, now);
  gain.gain.linearRampToValueAtTime(0.4 * s.volume, now + 0.08);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.6);

  osc.connect(gain);
  gain.connect(ctx.destination);

  osc.start(now);
  osc.stop(now + 1.65);
}

/**
 * Play gentle water droplet sound
 */
export function playWaterSound() {
  const s = soundFxStore.getSnapshot();
  if (!s.enabled || s.volume <= 0) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = 'sine';
  osc.frequency.setValueAtTime(800, now);
  osc.frequency.exponentialRampToValueAtTime(1600, now + 0.07);

  gain.gain.setValueAtTime(0.001, now);
  gain.gain.linearRampToValueAtTime(0.35 * s.volume, now + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);

  osc.connect(gain);
  gain.connect(ctx.destination);

  osc.start(now);
  osc.stop(now + 0.15);
}

/**
 * Play a double knock / rap sound on the screen glass
 */
export function playKnockSound() {
  const s = soundFxStore.getSnapshot();
  if (!s.enabled || s.volume <= 0) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  [0, 0.14].forEach((delay) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const startTime = now + delay;

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(180, startTime);
    osc.frequency.exponentialRampToValueAtTime(60, startTime + 0.05);

    gain.gain.setValueAtTime(0.35 * s.volume, startTime);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + 0.06);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(startTime);
    osc.stop(startTime + 0.07);
  });
}
