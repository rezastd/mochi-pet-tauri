/**
 * Real-time Speech-to-Text recognizer using Web Speech Recognition API
 * Includes mute guard to prevent acoustic self-hearing feedback loops.
 */
export function createSpeechRecognizer(callbacks: {
  onTranscript: (text: string) => void;
  onListeningChange?: (listening: boolean) => void;
}) {
  if (typeof window === 'undefined') return null;

  const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
  if (!SpeechRec) {
    console.warn('SpeechRecognition API not available in this browser context.');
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
      if (muted) {
        console.log('[SpeechRecognition] Discarded speech during muted state (echo guard)');
        return;
      }
      for (let i = event.resultIndex; i < event.results.length; i++) {
        if (event.results[i].isFinal) {
          const transcript = event.results[i][0]?.transcript?.trim();
          if (transcript && !muted) {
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
      if (!active || unavailable) return;
      try {
        recognizer.start();
      } catch (e) {
        // Retry with backoff if start failed (e.g. invalid state or window unfocused)
        clearTimeout(restartTimer);
        restartTimer = setTimeout(() => {
          if (active && !unavailable) {
            try {
              recognizer.start();
            } catch {}
          }
        }, 300);
      }
    };

    recognizer.onend = () => {
      // Auto-restart continuous listening if still active
      if (active) {
        safeStart();
      } else {
        callbacks.onListeningChange?.(false);
      }
    };

    return {
      start: () => {
        if (active || unavailable) return;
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
        if (active && !unavailable) {
          safeStart();
        }
      },
      setMuted: (isMuted: boolean) => {
        muted = isMuted;
      },
      isMuted: () => muted,
      isActive: () => active,
      isAvailable: () => !unavailable,
      /** ms timestamp of the last final transcript (used to de-dupe against Whisper). */
      lastResultAt: () => lastResultAt,
    };
  } catch (err) {
    console.warn('Failed to initialize SpeechRecognition:', err);
    return null;
  }
}
