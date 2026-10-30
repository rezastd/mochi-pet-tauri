export interface VADOptions {
  onSpeechStart?: () => void;
  onSpeechEnd?: (audio: Float32Array) => void;
  onVADMisfire?: () => void;
  onStreamReady?: (stream: MediaStream) => void;
  positiveSpeechThreshold?: number;
  negativeSpeechThreshold?: number;
  minSpeechFrames?: number;
}

export interface VADController {
  start: () => Promise<void>;
  pause: () => void;
  destroy: () => void;
  getStream: () => MediaStream | null;
}

const TARGET_SAMPLE_RATE = 16000;

/**
 * Downsample Float32 PCM from native AudioContext sampleRate (e.g. 44.1kHz / 48kHz)
 * to 16kHz mono with box-averaging anti-alias filter so Whisper receives clean speech.
 */
function downsampleTo16k(input: Float32Array, inputSampleRate: number): Float32Array {
  if (inputSampleRate === TARGET_SAMPLE_RATE || inputSampleRate <= 0) {
    return input.slice();
  }
  const ratio = inputSampleRate / TARGET_SAMPLE_RATE;
  const outputLength = Math.max(1, Math.round(input.length / ratio));
  const output = new Float32Array(outputLength);
  for (let i = 0; i < outputLength; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(input.length, Math.max(start + 1, Math.floor((i + 1) * ratio)));
    let sum = 0;
    for (let j = start; j < end; j++) {
      sum += input[j];
    }
    output[i] = sum / (end - start);
  }
  return output;
}

/**
 * Creates a Voice Activity Detection (VAD) instance using Silero VAD via @ricky0123/vad-web
 * (served locally from /vad/), with a gapless 16kHz-resampled Web Audio fallback.
 */
export function createVAD(options: VADOptions): VADController {
  let activeMicVad: any = null;
  let sharedStream: MediaStream | null = null;
  let audioContext: AudioContext | null = null;
  let scriptProcessor: ScriptProcessorNode | null = null;
  let sourceNode: MediaStreamAudioSourceNode | null = null;
  let silentGain: GainNode | null = null;
  let isRunning = false;
  let unlockCleanup: (() => void) | null = null;

  function ensureContextUnlocked(ctx: AudioContext | null | undefined) {
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    if (!unlockCleanup && typeof window !== 'undefined') {
      const resume = () => {
        const target = activeMicVad?.audioContext || audioContext;
        if (target && target.state === 'suspended') {
          target.resume().catch(() => {});
        }
      };
      window.addEventListener('pointerdown', resume, { passive: true });
      window.addEventListener('keydown', resume, { passive: true });
      unlockCleanup = () => {
        window.removeEventListener('pointerdown', resume);
        window.removeEventListener('keydown', resume);
      };
    }
  }

  async function acquireMicStream(): Promise<MediaStream> {
    if (sharedStream && sharedStream.active) {
      const liveTrack = sharedStream.getAudioTracks().find((t) => t.readyState === 'live' && !t.muted);
      if (liveTrack) return sharedStream;
      sharedStream.getTracks().forEach((t) => t.stop());
      sharedStream = null;
    }

    sharedStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        channelCount: 1,
      },
    });
    options.onStreamReady?.(sharedStream);
    return sharedStream;
  }

  async function start() {
    if (isRunning) return;
    isRunning = true;

    // Resume existing Silero VAD instance if already initialized
    if (activeMicVad) {
      try {
        ensureContextUnlocked(activeMicVad.audioContext);
        await activeMicVad.start();
        return;
      } catch (err) {
        console.warn('[VAD] Failed to resume existing MicVAD, reinitializing:', err);
        activeMicVad = null;
      }
    }

    // Resume existing fallback AudioContext if already initialized
    if (audioContext && scriptProcessor) {
      ensureContextUnlocked(audioContext);
      return;
    }

    let stream: MediaStream;
    try {
      stream = await acquireMicStream();
    } catch (err) {
      console.error('[VAD] Microphone permission/access failed:', err);
      isRunning = false;
      return;
    }

    try {
      const { MicVAD } = await import('@ricky0123/vad-web');

      activeMicVad = await MicVAD.new({
        getStream: async () => stream,
        baseAssetPath: '/vad/',
        onnxWASMBasePath: '/vad/',
        ortConfig: (ort: any) => {
          if (ort?.env?.wasm) {
            ort.env.wasm.numThreads = 1;
          }
        },
        positiveSpeechThreshold: options.positiveSpeechThreshold ?? 0.5,
        negativeSpeechThreshold: options.negativeSpeechThreshold ?? 0.35,
        minSpeechMs: options.minSpeechFrames ? options.minSpeechFrames * 32 : 100,
        preSpeechPadMs: 320,
        redemptionMs: 400,
        onSpeechStart: () => {
          if (isRunning) {
            options.onSpeechStart?.();
          }
        },
        onSpeechEnd: (audio: Float32Array) => {
          if (isRunning) {
            options.onSpeechEnd?.(audio);
          }
        },
        onVADMisfire: () => {
          options.onVADMisfire?.();
        },
      });

      ensureContextUnlocked(activeMicVad.audioContext);
      await activeMicVad.start();
      console.log('[VAD] Silero VAD initialized locally and listening.');
    } catch (err) {
      console.warn('[VAD] Silero VAD failed to initialize, switching to gapless 16kHz WebAudio VAD:', err);
      await startFallbackRMS(stream);
    }
  }

  async function startFallbackRMS(stream: MediaStream) {
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      audioContext = new AudioCtx();
      ensureContextUnlocked(audioContext);

      const nativeRate = audioContext.sampleRate || 48000;
      sourceNode = audioContext.createMediaStreamSource(stream);
      scriptProcessor = audioContext.createScriptProcessor(4096, 1, 1);
      silentGain = audioContext.createGain();
      silentGain.gain.value = 0;

      // Keep ~400ms pre-roll at 16kHz so initial syllables ("Hey") are never clipped
      const maxPreRollSamples = Math.round(TARGET_SAMPLE_RATE * 0.4);
      let preRoll = new Float32Array(0);
      let speechChunks: Float32Array[] = [];
      let speaking = false;
      let silenceMs = 0;
      let speechMs = 0;
      let noiseFloor = 0.006;

      scriptProcessor.onaudioprocess = (event: AudioProcessingEvent) => {
        if (!isRunning) return;
        const input = event.inputBuffer.getChannelData(0);
        const chunk16k = downsampleTo16k(input, nativeRate);
        const chunkDurationMs = (chunk16k.length / TARGET_SAMPLE_RATE) * 1000;

        let sum = 0;
        for (let i = 0; i < chunk16k.length; i++) {
          sum += chunk16k[i] * chunk16k[i];
        }
        const rms = Math.sqrt(sum / Math.max(1, chunk16k.length));

        // Adaptive noise floor when idle so normal speech at desk distance triggers cleanly
        if (!speaking) {
          noiseFloor = noiseFloor * 0.95 + Math.min(rms, 0.03) * 0.05;
        }
        const startThreshold = Math.max(0.014, noiseFloor * 2.4);
        const holdThreshold = Math.max(0.009, noiseFloor * 1.6);

        if (!speaking) {
          if (rms >= startThreshold) {
            speaking = true;
            silenceMs = 0;
            speechMs = chunkDurationMs;
            speechChunks = preRoll.length > 0 ? [preRoll, chunk16k] : [chunk16k];
            preRoll = new Float32Array(0);
            options.onSpeechStart?.();
          } else {
            const combined = new Float32Array(preRoll.length + chunk16k.length);
            combined.set(preRoll, 0);
            combined.set(chunk16k, preRoll.length);
            preRoll =
              combined.length > maxPreRollSamples
                ? combined.slice(combined.length - maxPreRollSamples)
                : combined;
          }
        } else {
          speechChunks.push(chunk16k);
          speechMs += chunkDurationMs;
          if (rms >= holdThreshold) {
            silenceMs = 0;
          } else {
            silenceMs += chunkDurationMs;
          }

          // End utterance after ~700ms of trailing silence (or 15s max cap)
          if (silenceMs >= 700 || speechMs >= 15000) {
            speaking = false;
            const totalLen = speechChunks.reduce((acc, c) => acc + c.length, 0);
            const fullAudio = new Float32Array(totalLen);
            let offset = 0;
            for (const c of speechChunks) {
              fullAudio.set(c, offset);
              offset += c.length;
            }
            speechChunks = [];
            silenceMs = 0;
            speechMs = 0;

            if (totalLen >= TARGET_SAMPLE_RATE * 0.25) {
              options.onSpeechEnd?.(fullAudio);
            } else {
              options.onVADMisfire?.();
            }
          }
        }
      };

      sourceNode.connect(scriptProcessor);
      scriptProcessor.connect(silentGain);
      silentGain.connect(audioContext.destination);
      console.log(`[VAD] Gapless WebAudio VAD active (native ${nativeRate}Hz -> 16000Hz).`);
    } catch (e) {
      console.error('[VAD] Fallback WebAudio capture failed:', e);
    }
  }

  function pause() {
    isRunning = false;
    if (activeMicVad) {
      try {
        activeMicVad.pause();
      } catch (e) {
        console.error(e);
      }
    }
  }

  function destroy() {
    pause();
    unlockCleanup?.();
    unlockCleanup = null;

    if (activeMicVad) {
      try {
        activeMicVad.destroy();
      } catch (e) {
        console.error(e);
      }
      activeMicVad = null;
    }
    if (scriptProcessor) {
      try {
        scriptProcessor.disconnect();
      } catch {}
      scriptProcessor.onaudioprocess = null;
      scriptProcessor = null;
    }
    if (sourceNode) {
      try {
        sourceNode.disconnect();
      } catch {}
      sourceNode = null;
    }
    if (silentGain) {
      try {
        silentGain.disconnect();
      } catch {}
      silentGain = null;
    }
    if (sharedStream) {
      sharedStream.getTracks().forEach((t) => t.stop());
      sharedStream = null;
    }
    if (audioContext && audioContext.state !== 'closed') {
      audioContext.close().catch(() => {});
      audioContext = null;
    }
  }

  return {
    start,
    pause,
    destroy,
    getStream: () => sharedStream,
  };
}
