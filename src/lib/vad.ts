export interface VADOptions {
  onSpeechStart?: () => void;
  onSpeechEnd?: (audio: Float32Array) => void;
  onVADMisfire?: () => void;
  positiveSpeechThreshold?: number;
  negativeSpeechThreshold?: number;
  minSpeechFrames?: number;
}

export interface VADController {
  start: () => Promise<void>;
  pause: () => void;
  destroy: () => void;
}

/**
 * Creates a Voice Activity Detection (VAD) instance using Silero VAD via @ricky0123/vad-web,
 * with fallback to Web Audio API RMS energy detection if WebAssembly/model loading fails.
 */
export function createVAD(options: VADOptions): VADController {
  let activeMicVad: any = null;
  let fallbackStream: MediaStream | null = null;
  let audioContext: AudioContext | null = null;
  let isRunning = false;
  let fallbackInterval: number | null = null;
  let fallbackSpeaking = false;
  let fallbackBuffer: number[] = [];

  async function start() {
    if (isRunning) return;
    isRunning = true;

    try {
      // Attempt to load official Silero VAD via vad-web
      const { MicVAD } = await import('@ricky0123/vad-web');

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: false, // Turn off AGC to avoid amplifying background chatter
          channelCount: 1,
          sampleRate: 16000,
        },
      });

      activeMicVad = await MicVAD.new({
        stream,
        positiveSpeechThreshold: options.positiveSpeechThreshold ?? 0.65, // Tightened from 0.50
        negativeSpeechThreshold: options.negativeSpeechThreshold ?? 0.40, // Tightened from 0.35
        minSpeechFrames: options.minSpeechFrames ?? 5, // Requires sustained intentional speech
        redemptionFrames: 8,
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

      await activeMicVad.start();
      console.log('Silero VAD initialized successfully.');
    } catch (err) {
      console.warn('Silero VAD failed to initialize, switching to WebAudio RMS fallback:', err);
      await startFallbackRMS();
    }
  }

  async function startFallbackRMS() {
    try {
      fallbackStream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: false },
      });
      audioContext = new AudioContext({ sampleRate: 16000 });
      const source = audioContext.createMediaStreamSource(fallbackStream);
      const analyser = audioContext.createAnalyser();
      analyser.fftSize = 512;
      source.connect(analyser);

      const dataArray = new Float32Array(analyser.fftSize);
      let silenceFrames = 0;

      fallbackInterval = window.setInterval(() => {
        if (!isRunning) return;
        analyser.getFloatTimeDomainData(dataArray);

        // Compute RMS
        let sum = 0;
        for (let i = 0; i < dataArray.length; i++) {
          sum += dataArray[i] * dataArray[i];
        }
        const rms = Math.sqrt(sum / dataArray.length);

        if (rms > 0.05) {
          silenceFrames = 0;
          if (!fallbackSpeaking) {
            fallbackSpeaking = true;
            fallbackBuffer = [];
            options.onSpeechStart?.();
          }
          // Collect samples
          for (let i = 0; i < dataArray.length; i++) {
            fallbackBuffer.push(dataArray[i]);
          }
        } else if (fallbackSpeaking) {
          silenceFrames++;
          for (let i = 0; i < dataArray.length; i++) {
            fallbackBuffer.push(dataArray[i]);
          }
          // ~400ms of silence
          if (silenceFrames > 8) {
            fallbackSpeaking = false;
            const floatData = new Float32Array(fallbackBuffer);
            options.onSpeechEnd?.(floatData);
            fallbackBuffer = [];
          }
        }
      }, 50);
    } catch (e) {
      console.error('Microphone access failed completely:', e);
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
    if (fallbackInterval) {
      clearInterval(fallbackInterval);
      fallbackInterval = null;
    }
  }

  function destroy() {
    pause();
    if (activeMicVad) {
      try {
        activeMicVad.destroy();
      } catch (e) {
        console.error(e);
      }
      activeMicVad = null;
    }
    if (fallbackStream) {
      fallbackStream.getTracks().forEach((t) => t.stop());
      fallbackStream = null;
    }
    if (audioContext && audioContext.state !== 'closed') {
      audioContext.close();
      audioContext = null;
    }
  }

  return {
    start,
    pause,
    destroy,
  };
}
