import { writable, get } from 'svelte/store';

export const isSpeaking = writable<boolean>(false);
/** Smoothed normalized speech volume (0..1) from active Web Audio analyser. */
export const speechLevel = writable<number>(0);
/** True while an AnalyserNode is attached to currently playing TTS audio. */
export const speechLevelLive = writable<boolean>(false);

let meterCtx: AudioContext | null = null;
let meterRaf = 0;
let activeAnalyser: AnalyserNode | null = null;
let smoothedLevel = 0;
let lastEmittedLevel = -1;

function startMeter(analyser: AnalyserNode) {
  if (activeAnalyser === analyser && meterRaf) return;
  if (meterRaf) {
    cancelAnimationFrame(meterRaf);
    meterRaf = 0;
  }
  activeAnalyser = analyser;
  smoothedLevel = 0;
  lastEmittedLevel = -1;
  speechLevelLive.set(true);

  const buf = new Float32Array(analyser.fftSize);
  const tick = () => {
    if (activeAnalyser !== analyser) return;
    analyser.getFloatTimeDomainData(buf);
    let sum = 0;
    for (let i = 0; i < buf.length; i++) {
      sum += buf[i] * buf[i];
    }
    const rms = Math.sqrt(sum / buf.length);
    const raw = Math.min(1, rms * 5);
    const coeff = raw > smoothedLevel ? 0.5 : 0.15;
    smoothedLevel = smoothedLevel + (raw - smoothedLevel) * coeff;
    if (Math.abs(smoothedLevel - lastEmittedLevel) > 0.02) {
      lastEmittedLevel = smoothedLevel;
      speechLevel.set(smoothedLevel);
    }
    meterRaf = requestAnimationFrame(tick);
  };
  meterRaf = requestAnimationFrame(tick);
}

function stopMeter() {
  if (meterRaf) {
    cancelAnimationFrame(meterRaf);
    meterRaf = 0;
  }
  activeAnalyser = null;
  smoothedLevel = 0;
  lastEmittedLevel = -1;
  speechLevel.set(0);
  speechLevelLive.set(false);
}

/** Incremented on every speakText() call so stale watchdogs don't reset newer speech. */
let speakToken = 0;

const VALID_NEURAL_VOICES = ['Ana', 'Maisie', 'Ava', 'Aria', 'Jenny'];
const storedVoice = typeof window !== 'undefined' ? localStorage.getItem('mochi_voice') || 'Ana' : 'Ana';
const initialVoice = VALID_NEURAL_VOICES.includes(storedVoice) ? storedVoice : 'Ana';

export const companionVoiceName = writable<string>(initialVoice);

if (typeof window !== 'undefined') {
  companionVoiceName.subscribe((val) => {
    try {
      localStorage.setItem('mochi_voice', val);
    } catch {}
  });
}

export interface CompanionVoiceOption {
  id: string;
  label: string;
}

export const COMPANION_VOICE_OPTIONS: CompanionVoiceOption[] = [
  { id: 'Ana', label: 'Ana ✨ (Adorable & Cute Companion)' },
  { id: 'Maisie', label: 'Maisie 🌸 (Sweet British Girl)' },
  { id: 'Ava', label: 'Ava 🎀 (Cheerful & Expressive)' },
  { id: 'Aria', label: 'Aria ☀️ (Playful & Bubbly)' },
  { id: 'Jenny', label: 'Jenny 🍵 (Warm & Cozy)' },
];

const NOVELTY_VOICES = new Set([
  'albert',
  'bad news',
  'bahh',
  'bells',
  'boing',
  'bubbles',
  'cellos',
  'deranged',
  'fred',
  'good news',
  'hysterical',
  'jester',
  'junior',
  'organ',
  'superstar',
  'ralph',
  'trinoids',
  'whisper',
  'wobble',
  'zarvox',
  'sin-ji',
  'yuna',
]);

let cachedVoices: SpeechSynthesisVoice[] = [];
let currentHtmlAudio: HTMLAudioElement | null = null;

function loadSystemVoices(): SpeechSynthesisVoice[] {
  if (typeof window === 'undefined' || !window.speechSynthesis) return [];
  const list = window.speechSynthesis.getVoices();
  if (list && list.length > 0) {
    cachedVoices = list;
  }
  return cachedVoices;
}

if (typeof window !== 'undefined' && window.speechSynthesis) {
  loadSystemVoices();
  window.speechSynthesis.onvoiceschanged = () => {
    loadSystemVoices();
  };
}

export function getNaturalVoicesList(): SpeechSynthesisVoice[] {
  const all = loadSystemVoices();
  return all.filter((v) => {
    const nameLower = v.name.toLowerCase();
    const isEnglish = v.lang.startsWith('en');
    const isNovelty = NOVELTY_VOICES.has(nameLower);
    return isEnglish && !isNovelty;
  });
}

function selectWebFallbackProfile(voiceId: string): {
  voice: SpeechSynthesisVoice | null;
  pitch: number;
  rate: number;
} {
  const voices = loadSystemVoices();
  const findFirstByName = (...subs: string[]): SpeechSynthesisVoice | null => {
    for (const sub of subs) {
      const match = voices.find((v) => v.name.toLowerCase().includes(sub.toLowerCase()));
      if (match) return match;
    }
    return null;
  };

  switch (voiceId) {
    case 'Maisie':
      return { voice: findFirstByName('moira', 'samantha', 'zira'), pitch: 1.32, rate: 1.04 };
    case 'Ava':
      return { voice: findFirstByName('eva', 'samantha', 'karen', 'zira'), pitch: 1.25, rate: 1.05 };
    case 'Aria':
      return { voice: findFirstByName('aria', 'karen', 'samantha', 'zira'), pitch: 1.35, rate: 1.08 };
    case 'Jenny':
      return { voice: findFirstByName('jenny', 'tessa', 'samantha', 'zira'), pitch: 1.16, rate: 1.0 };
    case 'Ana':
    default:
      return { voice: findFirstByName('ana', 'zira', 'samantha') || voices[0] || null, pitch: 1.42, rate: 1.06 };
  }
}

class MochiAudioPlayer {
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private queue: Float32Array[] = [];
  private currentSource: AudioBufferSourceNode | null = null;
  private isPlaying = false;
  private nextPlayTime = 0;
  private readonly sampleRate = 24000;

  private initContext(): AudioContext {
    if (!this.ctx || this.ctx.state === 'closed') {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      this.ctx = new AudioCtx({ sampleRate: this.sampleRate });
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 1024;
      this.analyser.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
    return this.ctx;
  }

  public enqueueChunk(buffer: ArrayBuffer) {
    if (!buffer || buffer.byteLength === 0) return;
    const floatSamples = new Float32Array(buffer);
    this.queue.push(floatSamples);

    if (!this.isPlaying) {
      this.playNext();
    }
  }

  public bargeIn(ws?: WebSocket | null) {
    this.queue = [];
    if (this.currentSource) {
      try {
        this.currentSource.stop();
        this.currentSource.disconnect();
      } catch {}
      this.currentSource = null;
    }
    this.isPlaying = false;
    this.nextPlayTime = 0;

    stopSpeech();

    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'barge_in' }));
    }
  }

  private playNext() {
    const ctx = this.initContext();
    this.scheduleNext(ctx);
  }

  private scheduleNext(ctx: AudioContext) {
    if (this.queue.length === 0) {
      if (!this.currentSource) {
        this.isPlaying = false;
        stopMeter();
        isSpeaking.set(false);
      }
      return;
    }

    this.isPlaying = true;
    isSpeaking.set(true);

    const samples = this.queue.shift()!;
    const buffer = ctx.createBuffer(1, samples.length, this.sampleRate);
    buffer.getChannelData(0).set(samples);

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(this.analyser ?? ctx.destination);
    if (this.analyser) {
      startMeter(this.analyser);
    }

    const currentTime = ctx.currentTime;
    const startTime = Math.max(currentTime, this.nextPlayTime);
    source.start(startTime);
    this.currentSource = source;
    this.nextPlayTime = startTime + buffer.duration;

    source.onended = () => {
      if (this.currentSource === source) {
        this.currentSource = null;
      }
      if (this.queue.length > 0) {
        this.scheduleNext(ctx);
      } else {
        this.isPlaying = false;
        stopMeter();
        isSpeaking.set(false);
      }
    };
  }

  public stop() {
    this.bargeIn();
    if (this.ctx && this.ctx.state !== 'closed') {
      this.ctx.close();
      this.ctx = null;
      this.analyser = null;
    }
  }
}

export const audioPlayer = new MochiAudioPlayer();

export async function getAvailableVoiceNames(): Promise<string[]> {
  return COMPANION_VOICE_OPTIONS.map((v) => v.id);
}

export async function stopSpeech() {
  if (currentHtmlAudio) {
    try {
      currentHtmlAudio.pause();
      currentHtmlAudio.src = '';
    } catch {}
    currentHtmlAudio = null;
  }
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('stop_macos_native');
  } catch {}
  if (typeof window !== 'undefined' && window.speechSynthesis) {
    try {
      window.speechSynthesis.cancel();
    } catch {}
  }
  stopMeter();
  isSpeaking.set(false);
}

/**
 * Natural, cute companion speech synthesis:
 * 1. Neural TTS via Mochi Server (/api/tts with edge-tts Ana/Maisie/Ava/Aria/Jenny)
 * 2. Native Tauri Rust edge-tts + afplay
 * 3. Distinct pitch-tuned Web Speech API fallback
 */
export async function speakText(text: string, onEnd?: () => void) {
  const cleanText = text
    .replace(/\[ACTION:[\s\S]*?\]/gi, '')
    .replace(/[\uD800-\uDBFF\uDC00-\uDFFF\u2600-\u27BF]/g, '')
    .replace(/[*_#~`]/g, '')
    .trim();

  if (!cleanText) return;

  await stopSpeech();

  // Watchdog: some playback paths (WKWebView autoplay, Web Speech onend) may never
  // report completion. A stuck `isSpeaking` would make the echo guard drop every
  // user message, so force-reset it after a generous estimate.
  const wordCount = cleanText.split(/\s+/).filter(Boolean).length;
  const maxSpeakMs = Math.max(4000, Math.round((wordCount / 2.0) * 1000) + 3000);
  const watchdogToken = ++speakToken;
  setTimeout(() => {
    if (speakToken === watchdogToken && get(isSpeaking)) {
      console.warn('[Audio] Speech watchdog reset isSpeaking');
      stopMeter();
      isSpeaking.set(false);
    }
  }, maxSpeakMs);

  let currentVoice = 'Ana';
  companionVoiceName.subscribe((val) => {
    if (val) currentVoice = val;
  })();

  // 1. Try Neural TTS endpoint on Mochi Server (http://localhost:8765/api/tts)
  try {
    const resp = await fetch('http://localhost:8765/api/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: cleanText, voice: currentVoice }),
    });
    if (resp.ok) {
      const blob = await resp.blob();
      if (blob.size > 256) {
        const url = URL.createObjectURL(blob);
        const audio = new Audio(url);
        currentHtmlAudio = audio;
        isSpeaking.set(true);

        try {
          const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
          if (AudioCtx) {
            if (!meterCtx || meterCtx.state === 'closed') {
              meterCtx = new AudioCtx();
            }
            if (meterCtx.state === 'suspended') {
              await meterCtx.resume();
            }
            const src = meterCtx.createMediaElementSource(audio);
            const an = meterCtx.createAnalyser();
            an.fftSize = 1024;
            src.connect(an);
            an.connect(meterCtx.destination);
            startMeter(an);
          }
        } catch {}

        audio.onended = () => {
          URL.revokeObjectURL(url);
          if (currentHtmlAudio === audio) currentHtmlAudio = null;
          stopMeter();
          isSpeaking.set(false);
          onEnd?.();
        };
        audio.onerror = () => {
          URL.revokeObjectURL(url);
          if (currentHtmlAudio === audio) currentHtmlAudio = null;
          stopMeter();
          isSpeaking.set(false);
        };

        try {
          await audio.play();
          return;
        } catch (playErr) {
          // Autoplay blocked or decode failed: reset state and fall through to native playback
          console.warn('[Audio] HTML audio play() failed, falling back:', playErr);
          URL.revokeObjectURL(url);
          if (currentHtmlAudio === audio) currentHtmlAudio = null;
          stopMeter();
          isSpeaking.set(false);
        }
      }
    }
  } catch {}

  // 2. Try Tauri native Rust edge-tts + afplay
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('speak_macos_native', {
      text: cleanText,
      voice: currentVoice,
      rate: 195,
    });

    isSpeaking.set(true);
    const words = cleanText.split(/\s+/).filter(Boolean).length;
    const estMs = Math.max(1500, Math.round((words / 2.6) * 1000) + 600);

    setTimeout(() => {
      stopMeter();
      isSpeaking.set(false);
      onEnd?.();
    }, estMs);
    return;
  } catch {}

  // 3. Distinct Web Speech API fallback
  if (typeof window === 'undefined' || !window.speechSynthesis) return;

  try {
    window.speechSynthesis.cancel();
    const profile = selectWebFallbackProfile(currentVoice);
    const utterance = new SpeechSynthesisUtterance(cleanText);
    utterance.rate = profile.rate;
    utterance.pitch = profile.pitch;
    if (profile.voice) {
      utterance.voice = profile.voice;
    }

    isSpeaking.set(true);
    utterance.onend = () => {
      stopMeter();
      isSpeaking.set(false);
      onEnd?.();
    };
    utterance.onerror = () => {
      stopMeter();
      isSpeaking.set(false);
    };

    window.speechSynthesis.speak(utterance);
  } catch (err) {
    console.warn('Speech synthesis error:', err);
  }
}
