import type { SttEngine } from './profile';

/**
 * Returns true when running on Windows (where WebView2 lacks usable Web Speech dictation).
 */
export function isWindowsPlatform(): boolean {
  if (typeof navigator === 'undefined') return false;
  const platform = `${navigator.platform || ''} ${navigator.userAgent || ''}`;
  return /Win(dows|32|64|CE)/i.test(platform);
}

/**
 * Determines whether browser Web Speech API should be armed alongside Silero VAD + Whisper.
 */
export function shouldUseWebSpeech(sttEngine: SttEngine = 'auto'): boolean {
  if (sttEngine === 'whisper') return false;
  if (sttEngine === 'webspeech') return true;
  // 'auto': skip broken WebView2 Web Speech on Windows, keep Apple Dictation on macOS
  return !isWindowsPlatform();
}

/**
 * Real-time Speech-to-Text recognizer using Web Speech Recognition API
 * Includes mute guard to prevent acoustic self-hearing feedback loops.
 */
export function createSpeechRecognizer(callbacks: {
  onTranscript: (text: string) => void;
  onListeningChange?: (listening: boolean) => void;
  sttEngine?: SttEngine;
}) {
  if (typeof window === 'undefined') return null;

  let enabled = shouldUseWebSpeech(callbacks.sttEngine ?? 'auto');
  if (!enabled) {
    console.log('[SpeechRecognition] Disabled for current platform/setting; using Silero VAD + faster-whisper.');
  }

  const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
  if (!SpeechRec) {
    console.warn('SpeechRecognition API not available in this browser context; using Whisper via VAD.');
    return null;
  }

  try {
    const recognizer = new SpeechRec();
    recognizer.continuous = true;
    recognizer.interimResults = false;
    recognizer.lang = 'en-US';

    let active = false;
    let muted = false;
    let unavailable = false;
    let lastResultAt = 0;

    recognizer.onresult = (event: any) => {
      if (muted || !enabled) {
        console.log('[SpeechRecognition] Discarded speech during muted/disabled state');
        return;
      }
      for (let i = event.resultIndex; i < event.results.length; i++) {
        if (event.results[i].isFinal) {
          const transcript = event.results[i][0]?.transcript?.trim();
          if (transcript && !muted && enabled) {
            console.log('[SpeechRecognition] Transcribed speech:', transcript);
            lastResultAt = Date.now();
            callbacks.onTranscript(transcript);
          }
        }
      }
    };

    recognizer.onerror = (e: any) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed' || e.error === 'audio-capture' || e.error === 'network') {
        // Fatal in this WebView (e.g. Tauri/WKWebView without Siri dictation permission, or Windows WebView2).
        // Stop auto-restarting; the VAD + server-side Whisper path takes over.
        console.warn('[SpeechRecognition] unavailable:', e.error, '→ using Whisper via VAD');
        unavailable = true;
        active = false;
        return;
      }
      if (e.error !== 'no-speech' && e.error !== 'aborted') {
        console.warn('[SpeechRecognition] error:', e.error);
      }
    };

    let restartTimer: any = null;
    const safeStart = () => {
      if (!active || unavailable || !enabled) return;
      try {
        recognizer.start();
      } catch (e) {
        // Retry with backoff if start failed (e.g. invalid state or window unfocused)
        clearTimeout(restartTimer);
        restartTimer = setTimeout(() => {
          if (active && !unavailable && enabled) {
            try {
              recognizer.start();
            } catch {}
          }
        }, 300);
      }
    };

    recognizer.onend = () => {
      // Auto-restart continuous listening if still active
      if (active && enabled) {
        safeStart();
      } else {
        callbacks.onListeningChange?.(false);
      }
    };

    return {
      start: () => {
        if (active || unavailable || !enabled) return;
        active = true;
        safeStart();
      },
      stop: () => {
        if (!active) return;
        active = false;
        clearTimeout(restartTimer);
        try {
          recognizer.stop();
          callbacks.onListeningChange?.(false);
        } catch (e) {}
      },
      ensureActive: () => {
        if (active && !unavailable && enabled) {
          safeStart();
        }
      },
      setEnabled: (nextEnabled: boolean) => {
        enabled = nextEnabled;
        if (!enabled && active) {
          active = false;
          clearTimeout(restartTimer);
          try {
            recognizer.stop();
            callbacks.onListeningChange?.(false);
          } catch {}
        } else if (enabled && !active && !unavailable) {
          active = true;
          safeStart();
        }
      },
      setMuted: (isMuted: boolean) => {
        muted = isMuted;
      },
      isMuted: () => muted,
      isActive: () => active,
      isAvailable: () => !unavailable && enabled,
      /** ms timestamp of the last final transcript (used to de-dupe against Whisper). */
      lastResultAt: () => lastResultAt,
    };
  } catch (err) {
    console.warn('Failed to initialize SpeechRecognition:', err);
    return null;
  }
}
