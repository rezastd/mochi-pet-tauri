/**
 * Autonomous Companion Behavior & Music Rhythm Detection
 *
 * Makes the anime companion feel truly alive and autonomous:
 * 1. Music Rhythm Listener: Detects sustained musical beats (60–160 BPM) from ambient audio
 *    via Web Audio API and triggers dynamic dancing to the rhythm!
 * 2. Time & Idle-based Autonomous Gestures:
 *    - When the user works quietly / focuses without clicking for 40–80s,
 *      she naturally rests her chin on her palm (head_on_palm) to daydream and watch you work.
 *    - Spontaneous periodic happy dances when energy & affection are high.
 *    - Time-of-day awareness (afternoon daydream lull, evening cozy study companion).
 */

export interface AutonomousConfig {
  onStartDance: (reason: 'music' | 'spontaneous') => void;
  onStopDance: (reason: 'music_ended' | 'timeout') => void;
  onHeadOnPalm: (reason: 'idle_focus' | 'daydream' | 'afternoon_lull') => void;
  onReturnToIdle: () => void;
  isCompanionSpeaking: () => boolean;
  isUserSpeaking: () => boolean;
}

export class AutonomousCompanion {
  private config: AutonomousConfig;
  private audioContext: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private micStream: MediaStream | null = null;
  private animFrameId: number | null = null;
  private tickerInterval: number | null = null;

  private isRunning = false;
  private lastInteractionTime = Date.now();
  private isDancing = false;
  private isHeadOnPalm = false;

  // Music beat detection state
  private beatTimestamps: number[] = [];
  private lastBeatTime = 0;
  private musicActiveUntil = 0;
  private isMusicPlaying = false;
  private energyHistory: number[] = [];

  constructor(config: AutonomousConfig) {
    this.config = config;
  }

  public async start(sharedStream?: MediaStream | null) {
    if (this.isRunning) return;
    this.isRunning = true;
    this.lastInteractionTime = Date.now();

    // Start idle & ambient behavior clock (checks every 4s)
    this.tickerInterval = window.setInterval(() => this.tickAmbientBehavior(), 4000);

    // Attach shared microphone stream if already available (avoids second getUserMedia in WKWebView)
    if (sharedStream) {
      this.attachStream(sharedStream);
    }
  }

  public attachStream(stream: MediaStream) {
    if (!this.isRunning || this.analyser) return;
    this.initMusicListener(stream);
  }

  public recordInteraction() {
    this.lastInteractionTime = Date.now();
    // If she was daydreaming or dancing autonomously, user interaction returns her to attention
    if (this.isHeadOnPalm) {
      this.isHeadOnPalm = false;
      this.config.onReturnToIdle();
    }
  }

  public notifyManualAction(action: 'dance' | 'head_on_palm' | 'stop') {
    this.lastInteractionTime = Date.now();
    if (action === 'dance') {
      this.isDancing = true;
      this.isHeadOnPalm = false;
    } else if (action === 'head_on_palm') {
      this.isHeadOnPalm = true;
      this.isDancing = false;
    } else {
      this.isDancing = false;
      this.isHeadOnPalm = false;
    }
  }

  /**
   * Evaluates time-based and idle focus conditions to trigger natural autonomous poses
   */
  private tickAmbientBehavior() {
    if (!this.isRunning) return;

    // Suppress autonomous poses while speech is active
    if (this.config.isCompanionSpeaking() || this.config.isUserSpeaking()) {
      return;
    }

    const now = Date.now();
    const idleSeconds = (now - this.lastInteractionTime) / 1000;
    const currentHour = new Date().getHours();

    // 1. Check if autonomous dance has timed out
    if (this.isDancing && !this.isMusicPlaying && now > this.musicActiveUntil) {
      this.isDancing = false;
      this.config.onStopDance('timeout');
      return;
    }

    // 2. Check if autonomous head on palm has rested enough
    if (this.isHeadOnPalm && idleSeconds > 75) {
      this.isHeadOnPalm = false;
      this.config.onReturnToIdle();
      this.lastInteractionTime = now - 20000; // Reset timer so it doesn't immediately re-trigger
      return;
    }

    // Don't interrupt active dancing
    if (this.isDancing) return;

    // 3. Autonomous "Head on Palm" Daydreaming:
    // Triggered when user has been quietly working/typing/reading for 35–65 seconds
    if (!this.isHeadOnPalm && idleSeconds >= 38 && idleSeconds <= 85) {
      // Afternoon lull (13:00 - 17:00) or quiet evening: even higher chance of cozy chin-on-palm
      const isAfternoon = currentHour >= 13 && currentHour <= 17;
      const chance = isAfternoon ? 0.85 : 0.65;

      if (Math.random() < chance) {
        this.isHeadOnPalm = true;
        this.config.onHeadOnPalm(isAfternoon ? 'afternoon_lull' : 'idle_focus');
        return;
      }
    }

    // 4. Spontaneous Happy Dance:
    // Every few minutes of quiet uptime, 15% spontaneous chance to do a quick cute cheer dance
    if (!this.isHeadOnPalm && !this.isDancing && idleSeconds >= 120 && Math.random() < 0.18) {
      this.isDancing = true;
      this.musicActiveUntil = now + 7500; // 7.5 seconds
      this.config.onStartDance('spontaneous');
    }
  }

  /**
   * Sets up real-time Web Audio API frequency analysis on the shared microphone stream
   * (never calls getUserMedia directly, preventing WKWebView from muting VAD's track).
   */
  private initMusicListener(stream: MediaStream) {
    try {
      this.micStream = stream;

      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      this.audioContext = new AudioCtx();
      if (this.audioContext.state === 'suspended') {
        this.audioContext.resume().catch(() => {});
      }
      const source = this.audioContext.createMediaStreamSource(this.micStream);

      this.analyser = this.audioContext.createAnalyser();
      this.analyser.fftSize = 256;
      this.analyser.smoothingTimeConstant = 0.65;
      source.connect(this.analyser);

      this.analyzeAudioFrame();
    } catch (e) {
      console.warn('[AutonomousCompanion] Ambient music listener could not attach stream:', e);
    }
  }

  /**
   * Real-time audio analysis loop for rhythm & beat tracking
   */
  private analyzeAudioFrame = () => {
    if (!this.isRunning) return;

    if (this.analyser && !this.config.isCompanionSpeaking()) {
      const data = new Uint8Array(this.analyser.frequencyBinCount);
      this.analyser.getByteFrequencyData(data);

      // Low frequency rhythmic bands (bass kicks, downbeats: ~60Hz – 250Hz, bins 1 to 5)
      let lowEnergy = 0;
      for (let i = 1; i <= 5; i++) {
        lowEnergy += data[i];
      }
      lowEnergy = lowEnergy / 5;

      // Maintain moving average of recent energy
      this.energyHistory.push(lowEnergy);
      if (this.energyHistory.length > 30) this.energyHistory.shift();

      const avgEnergy = this.energyHistory.reduce((a, b) => a + b, 0) / this.energyHistory.length;
      const now = Date.now();

      // Beat detection: sudden peak 30% higher than average and above noise threshold
      if (lowEnergy > 55 && lowEnergy > avgEnergy * 1.32 && now - this.lastBeatTime > 320) {
        this.lastBeatTime = now;
        this.beatTimestamps.push(now);

        // Keep timestamps within last 3.5 seconds
        this.beatTimestamps = this.beatTimestamps.filter((t) => now - t <= 3500);

        // Music rhythm check: 3 or more periodic beats within a 3.2-second window
        if (this.beatTimestamps.length >= 3 && !this.config.isUserSpeaking()) {
          // Check intervals between beats to confirm tempo consistency (80–160 BPM, 375ms–750ms)
          const intervals: number[] = [];
          for (let i = 1; i < this.beatTimestamps.length; i++) {
            intervals.push(this.beatTimestamps[i] - this.beatTimestamps[i - 1]);
          }

          const hasRhythm = intervals.every((iv) => iv >= 300 && iv <= 950);

          if (hasRhythm) {
            this.musicActiveUntil = now + 4000; // Keep dancing while music continues

            if (!this.isMusicPlaying) {
              this.isMusicPlaying = true;
              this.isDancing = true;
              this.isHeadOnPalm = false;
              this.config.onStartDance('music');
            }
          }
        }
      }

      // If music was playing but no beats detected for 4 seconds, music ended
      if (this.isMusicPlaying && now > this.musicActiveUntil) {
        this.isMusicPlaying = false;
        this.isDancing = false;
        this.config.onStopDance('music_ended');
      }
    }

    this.animFrameId = requestAnimationFrame(this.analyzeAudioFrame);
  };

  public destroy() {
    this.isRunning = false;
    if (this.animFrameId) {
      cancelAnimationFrame(this.animFrameId);
      this.animFrameId = null;
    }
    if (this.tickerInterval) {
      clearInterval(this.tickerInterval);
      this.tickerInterval = null;
    }
    // Do not stop tracks on shared micStream (owned by vadController)
    this.micStream = null;
    this.analyser = null;
    if (this.audioContext && this.audioContext.state !== 'closed') {
      this.audioContext.close().catch(() => {});
      this.audioContext = null;
    }
  }
}
