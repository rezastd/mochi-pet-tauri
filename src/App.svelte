<script lang="ts">
  import { onMount, onDestroy } from 'svelte';
  import PetCanvas from './PetCanvas.svelte';
  import AnimeGirlCanvas from './AnimeGirlCanvas.svelte';
  import Vrm3DCanvas from './Vrm3DCanvas.svelte';
  import type { Gesture } from './lib/vrm/animator';
  import OnboardingModal from './components/OnboardingModal.svelte';
  import AssistantDrawer from './components/AssistantDrawer.svelte';
  import MoodCheckinModal from './components/MoodCheckinModal.svelte';
  import MorningBriefingModal from './components/MorningBriefingModal.svelte';
  import { mood } from './lib/mood';
  import { get } from 'svelte/store';
  import { feedReaction, petReaction } from './lib/reactions';
  import { profileStore } from './lib/profile';
  import {
    wellnessStore,
    processAssistantIntent,
    executeAssistantAction,
  } from './lib/assistant';
  import { focusStore } from './lib/focus';
  import { fetchMorningBriefing, shouldOfferMorningBriefing, type MorningBriefingData } from './lib/morningBriefing';
  import { createVAD, type VADController } from './lib/vad';
  import { createSpeechRecognizer } from './lib/speechRecognition';
  import { audioPlayer, isSpeaking, speakText, stopSpeech, companionVoiceName } from './lib/audio';
  import {
    fixSelfAddressing,
    safeUserName,
    queryLMStudioBackend,
    queryVisionBackend,
    checkLMStudioStatus,
  } from './lib/lmStudio';
  import { gamificationStore } from './lib/gamification';
  import {
    searchAndSynthesizeAnswer,
    fetchAndSummarizePage,
  } from './lib/webSearch';
  import { AutonomousCompanion } from './lib/autonomousCompanion';
  import { evaluateWakeWord } from './lib/wakeWord';
  import { activeAppStore } from './lib/osContext';
  import { soundscapeStore } from './lib/soundscape';
  import {
    soundFxStore,
    playPokeSound,
    playPetSound,
    playFeedSound,
    playLevelUpSound,
    playFocusStartSound,
    playWaterSound,
    playKnockSound,
  } from './lib/soundFx';
  import { analyzeClipboardWithAI } from './lib/clipboard';
  import { memoryStore } from './lib/memory';

  let ws: WebSocket | null = null;
  let isListening = false;
  let micEnabled = true;
  let autonomousCompanion: AutonomousCompanion | null = null;
  /** Compact mode: hide bubble, chat bar, hints and docks so only the companion shows. */
  let uiHidden = typeof localStorage !== 'undefined' && localStorage.getItem('mochi_ui_hidden') === '1';
  $: persistUiHidden(uiHidden);
  function persistUiHidden(hidden: boolean) {
    try {
      localStorage.setItem('mochi_ui_hidden', hidden ? '1' : '0');
    } catch {}
  }

  /** Fullscreen height mode: companion window spans the full height of the desktop screen. */
  let isFullscreenHeight = typeof localStorage !== 'undefined' && localStorage.getItem('mochi_fullscreen_height') === '1';

  async function toggleFullscreenHeight() {
    isFullscreenHeight = !isFullscreenHeight;
    try {
      localStorage.setItem('mochi_fullscreen_height', isFullscreenHeight ? '1' : '0');
    } catch {}
    await invokeTauri('set_fullscreen_height', { enable: isFullscreenHeight });
  }

  function handleGlobalKeydown(e: KeyboardEvent) {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f' && !e.shiftKey) {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }
      e.preventDefault();
      toggleFullscreenHeight();
    }
  }
  let statusText = '';
  let isConnected = false;
  let vadController: VADController | null = null;
  let speechRecognizer: any = null;
  let idleSeconds = 0;
  let showStats = false;
  let showAssistantDrawer = false;
  let showMoodCheckin = false;
  let showMorningBriefing = false;
  let morningBriefingData: MorningBriefingData | null = null;
  let isBriefingLoading = false;
  let activeAssistantTab: 'notes' | 'tasks' | 'focus' | 'wardrobe' | 'wellness' | 'ideate' | 'web' | 'mood' | 'memory' | 'settings' = 'notes';
  let pendingVisionImage: string | null = null;
  let isCapturingScreen = false;
  let isVisionAnalyzing = false;
  let wellnessInterval: number | null = null;
  let voiceHint = `Say "Hey ${$profileStore?.petName || 'Mochi'}" (or "Hey Matcha") or type below!`;
  let userChatText = '';
  let lastModelSource = 'Local LM Studio';

  // Drag-and-scroll tracking for top actions menu
  let topActionsTrack: HTMLElement | null = null;
  let isDraggingActions = false;
  let startActionsX = 0;
  let scrollActionsStart = 0;

  function handleActionsWheel(e: WheelEvent) {
    if (!topActionsTrack) return;
    topActionsTrack.scrollLeft += e.deltaY || e.deltaX;
  }

  function handleActionsMouseDown(e: MouseEvent) {
    if (!topActionsTrack) return;
    isDraggingActions = true;
    startActionsX = e.pageX - topActionsTrack.offsetLeft;
    scrollActionsStart = topActionsTrack.scrollLeft;
  }

  function handleActionsMouseMove(e: MouseEvent) {
    if (!isDraggingActions || !topActionsTrack) return;
    const x = e.pageX - topActionsTrack.offsetLeft;
    const walk = (x - startActionsX) * 1.4;
    topActionsTrack.scrollLeft = scrollActionsStart - walk;
  }

  function handleActionsMouseUp() {
    isDraggingActions = false;
  }

  // Conversational state for Wake-Word gate & Active Turn Window
  let isAwake = false;
  let awakeTimer: number | null = null;

  function wakeUp(initialSpeech?: string) {
    isAwake = true;
    resetAwakeTimer();
    mood.setExcited();
    if (initialSpeech) {
      statusText = initialSpeech;
      speakCompanion(initialSpeech);
    }
  }

  function resetAwakeTimer(overrideSeconds?: number) {
    if (awakeTimer) {
      clearTimeout(awakeTimer);
      awakeTimer = null;
    }
    const timeoutSec = overrideSeconds || $profileStore.wakeWordTimeoutSeconds || 10;
    awakeTimer = window.setTimeout(() => {
      putToSleep(false);
    }, timeoutSec * 1000);
  }

  function putToSleep(notifyUser = true) {
    if (awakeTimer) {
      clearTimeout(awakeTimer);
      awakeTimer = null;
    }
    isAwake = false;
    const wakeHintName =
      $profileStore.petName.toLowerCase() === 'mochi'
        ? 'Mochi" (or "Hey Matcha'
        : $profileStore.petName;
    voiceHint = `Say "Hey ${wakeHintName}" or type below!`;
    if (notifyUser) {
      const farewell = `Going to sleep! Say "Hey ${$profileStore.petName}" whenever you need me. 💤`;
      statusText = farewell;
      speakCompanion(`Going to sleep! Say Hey ${$profileStore.petName} whenever you need me.`);
    } else {
      statusText = `${$profileStore.petName} is resting • Say "Hey ${$profileStore.petName}" to talk! 🌸`;
    }
  }

  function handleVoiceBadgeClick() {
    if (!micEnabled) {
      toggleListening();
      return;
    }
    if (isAwake) {
      putToSleep(true);
    } else {
      const targetUser = safeUserName($profileStore.userName, $profileStore.petName);
      wakeUp(`Yes, ${targetUser}? I'm listening! 🌸`);
    }
  }

  async function handleCaptureScreen(interactive = false, promptToAnalyze?: string) {
    if (isCapturingScreen) return;
    isCapturingScreen = true;
    isAwake = true;
    resetAwakeTimer(35);
    statusText = interactive
      ? 'Click and drag on your screen to select an area... 📸'
      : (promptToAnalyze ? 'Capturing screen to inspect... 📸' : 'Capturing screen... 📸');
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      if (!interactive) {
        await invoke('hide_pet_window');
        await new Promise((r) => setTimeout(r, 220));
      }
      const dataUrl = await invoke<string>('capture_screen', { interactive });
      await invoke('show_pet_window');
      if (dataUrl) {
        pendingVisionImage = dataUrl;
        isAwake = true;
        resetAwakeTimer(35);
        if (promptToAnalyze) {
          await handleVisionSubmit(promptToAnalyze);
        } else {
          statusText = `Captured screen! What should I analyze for you? 📸`;
          speakCompanion(statusText);
        }
      }
    } catch (err) {
      console.warn('Screen capture cancelled or failed:', err);
      const { invoke } = await import('@tauri-apps/api/core');
      await invoke('show_pet_window');
    } finally {
      isCapturingScreen = false;
    }
  }

  async function handleVisionSubmit(customPrompt?: string) {
    if (!pendingVisionImage || isVisionAnalyzing) return;
    isVisionAnalyzing = true;
    isAwake = true;
    resetAwakeTimer(35);
    const prompt = customPrompt || userChatText.trim() || 'Look at this screenshot and explain any errors, bugs, or key details.';
    userChatText = '';
    statusText = `Inspecting image with vision model... 🔍`;
    mood.setExcited();

    try {
      const res = await queryVisionBackend(
        prompt,
        pendingVisionImage,
        $profileStore.petName,
        $profileStore.userName
      );
      if (res.ok && res.text) {
        lastModelSource = res.model;
        statusText = res.text;
        speakCompanion(statusText);
        gamificationStore.awardExpAndCoins(20, 5, 'Vision inspection');
        pendingVisionImage = null;
      } else {
        statusText = res.text || `I couldn't analyze the image. Please verify your LLM model supports vision or configure an API key in Settings!`;
        speakCompanion(statusText);
        pendingVisionImage = null;
      }
    } catch (err) {
      statusText = `Vision request failed: ${err}`;
      pendingVisionImage = null;
    } finally {
      isVisionAnalyzing = false;
      isAwake = true;
      resetAwakeTimer(25);
    }
  }

  function downscaleImageDataUrl(dataUrl: string, maxDim = 1280): Promise<string> {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        const w = img.width;
        const h = img.height;
        if (w <= maxDim && h <= maxDim) {
          resolve(dataUrl);
          return;
        }
        const scale = Math.min(maxDim / w, maxDim / h);
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(w * scale);
        canvas.height = Math.round(h * scale);
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(dataUrl);
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.85));
      };
      img.onerror = () => resolve(dataUrl);
      img.src = dataUrl;
    });
  }

  function handleWindowPaste(e: ClipboardEvent) {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (let i = 0; i < items.length; i++) {
      if (items[i].type.indexOf('image') !== -1) {
        const file = items[i].getAsFile();
        if (file) {
          const reader = new FileReader();
          reader.onload = async (event) => {
            const raw = event.target?.result as string;
            if (raw) {
              pendingVisionImage = await downscaleImageDataUrl(raw);
              statusText = `Pasted screenshot from clipboard! What should I analyze? 📋✨`;
              speakCompanion(statusText);
            }
          };
          reader.readAsDataURL(file);
          break;
        }
      }
    }
  }

  function handleFocus() {
    speechRecognizer?.ensureActive?.();
  }

  function handleTextChatSubmit() {
    if (pendingVisionImage) {
      handleVisionSubmit(userChatText);
      return;
    }
    const text = userChatText.trim();
    if (!text) return;
    userChatText = '';
    autonomousCompanion?.recordInteraction();
    // Typed input is never an acoustic echo: skip the echo guards entirely and
    // interrupt any ongoing speech so the user always gets an answer.
    if ($isSpeaking) {
      stopSpeech();
      audioPlayer.bargeIn(ws);
    }
    lastHandledTranscript = text;
    lastTranscriptTime = Date.now();
    voiceHint = `You: "${text}"`;
    if ($profileStore.wakeWordEnabled) {
      isAwake = true;
      resetAwakeTimer();
    }
    dispatchToBrain(text);
  }

  // Reply watchdog: if the WebSocket server doesn't answer in time, retry over HTTP
  let pendingReplyTimer: number | null = null;
  function clearPendingReply() {
    if (pendingReplyTimer) {
      clearTimeout(pendingReplyTimer);
      pendingReplyTimer = null;
    }
  }

  // Echo guard state to prevent acoustic self-hearing feedback loops
  let isCompanionSpeaking = false;
  let prevCompanionSpeaking = false;
  let lastCompanionSpokeTime = 0;
  let recentMochiUtterances: { text: string; at: number }[] = [];
  let lastHandledTranscript = '';
  let lastTranscriptTime = 0;
  let lastAcceptedWebSpeechAt = 0;
  let isDestroyed = false;
  let wsReconnectTimer: number | null = null;
  let speechStartedAsBargeIn = false;

  let isDancing = false;
  let isHeadOnPalm = false;
  let petSignal = 0;
  let feedSignal = 0;
  let gestureSeq = 0;
  let gestureCmd: { id: number; gesture: Gesture } | null = null;
  let danceTimer: number | undefined;
  let headOnPalmTimer: number | undefined;

  function triggerVrmGesture(gesture: Gesture) {
    gestureCmd = { id: ++gestureSeq, gesture };
  }

  function handleDance() {
    if (danceTimer) {
      clearTimeout(danceTimer);
      danceTimer = undefined;
    }
    if (isHeadOnPalm) {
      isHeadOnPalm = false;
      if (headOnPalmTimer) {
        clearTimeout(headOnPalmTimer);
        headOnPalmTimer = undefined;
      }
    }
    isDancing = !isDancing;
    autonomousCompanion?.notifyManualAction(isDancing ? 'dance' : 'stop');
    if (isDancing) {
      mood.setExcited();
      mood.addAffection(15);
      const msg = `Yay! Let's dance together, ${$profileStore.userName}! 🎶💃`;
      statusText = msg;
      speakCompanion(msg);
      danceTimer = window.setTimeout(() => {
        isDancing = false;
        danceTimer = undefined;
        autonomousCompanion?.notifyManualAction('stop');
        statusText = `Phew! That was so much fun dancing with you, ${$profileStore.userName}! ✨`;
      }, 9500);
    } else {
      statusText = `Dancing paused! 🌸`;
    }
  }

  function handleHeadOnPalm() {
    if (headOnPalmTimer) {
      clearTimeout(headOnPalmTimer);
      headOnPalmTimer = undefined;
    }
    if (isDancing) {
      isDancing = false;
      if (danceTimer) {
        clearTimeout(danceTimer);
        danceTimer = undefined;
      }
    }
    isHeadOnPalm = !isHeadOnPalm;
    autonomousCompanion?.notifyManualAction(isHeadOnPalm ? 'head_on_palm' : 'stop');
    if (isHeadOnPalm) {
      mood.setHappy();
      mood.addAffection(10);
      const msg = `Hehe, I love resting my chin and watching you work, ${$profileStore.userName}! 💕`;
      statusText = msg;
      speakCompanion(msg);
      headOnPalmTimer = window.setTimeout(() => {
        isHeadOnPalm = false;
        headOnPalmTimer = undefined;
        autonomousCompanion?.notifyManualAction('stop');
      }, 15000);
    } else {
      statusText = `Ready for whatever you need, ${$profileStore.userName}! 🌸`;
    }
  }

  $: if ($isSpeaking !== prevCompanionSpeaking) {
    prevCompanionSpeaking = $isSpeaking;
    isCompanionSpeaking = $isSpeaking;
    lastCompanionSpokeTime = Date.now();
    if ($isSpeaking) {
      speechRecognizer?.setMuted(true);
    } else {
      // Keep recognizer muted briefly after speech to let speaker echo fade
      setTimeout(() => {
        if (!$isSpeaking) {
          speechRecognizer?.setMuted(false);
        }
      }, 350);
      // Give user the full active conversation window to respond after companion finishes speaking
      if (isAwake && $profileStore.wakeWordEnabled) {
        resetAwakeTimer();
      }
    }
  }

  function recordMochiUtterance(text: string) {
    const now = Date.now();
    lastCompanionSpokeTime = now;
    const clean = text.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
    if (clean) {
      recentMochiUtterances = [
        ...recentMochiUtterances.filter((u) => now - u.at < 10000),
        { text: clean, at: now },
      ].slice(-10);
    }
  }

  function isEchoOfMochi(transcript: string): boolean {
    const now = Date.now();
    const speaking = isCompanionSpeaking || $isSpeaking;
    // Acoustic speaker echo can only occur while speaking or within ~1.2s after TTS ends
    if (!speaking && now - lastCompanionSpokeTime > 1200) {
      return false;
    }

    const cleanUser = transcript.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!cleanUser) return true;

    const userWords = cleanUser.split(/\s+/).filter(Boolean);
    if (userWords.length === 0) return true;

    for (const item of recentMochiUtterances) {
      if (now - item.at > 3000 && !speaking) continue;
      const mochiUtterance = item.text;

      // Exact full match is always an echo
      if (cleanUser === mochiUtterance) {
        return true;
      }

      // If companion is actively speaking out loud, drop utterances that are substrings of Mochi's words
      if (speaking) {
        if (mochiUtterance.includes(cleanUser) || cleanUser.includes(mochiUtterance)) {
          return true;
        }
        const mochiWords = new Set(mochiUtterance.split(/\s+/).filter(Boolean));
        let matchCount = 0;
        for (const w of userWords) {
          if (mochiWords.has(w)) matchCount++;
        }
        const overlap = matchCount / Math.max(userWords.length, 1);
        if (overlap >= 0.75 && userWords.length >= 3) {
          return true;
        }
      } else {
        // Once speech has ended, only filter if the user's utterance is substantial (>= 4 words)
        // and is mostly an exact subset of what Mochi said. Never drop short queries (1-3 words)!
        if (userWords.length >= 4 && mochiUtterance.includes(cleanUser)) {
          return true;
        }
      }
    }
    return false;
  }

  function speakCompanion(text: string) {
    const clean = fixSelfAddressing(text, $profileStore.petName, $profileStore.userName);
    recordMochiUtterance(clean);
    speakText(clean);
  }

  function getActiveModelConfig() {
    const p = $profileStore;
    if (p.modelMode === 'api') {
      return {
        mode: 'api',
        base_url: p.apiBaseUrl,
        api_key: p.apiKey,
        model: p.apiModel,
      };
    }
    return {
      mode: 'local',
      base_url: p.localUrl,
      api_key: '',
      model: p.localModel,
    };
  }

  const LFM3_WS_URL = 'ws://localhost:8765';

  function connectLFM3() {
    if (isDestroyed) return;
    if (wsReconnectTimer) {
      clearTimeout(wsReconnectTimer);
      wsReconnectTimer = null;
    }
    if (ws) {
      try {
        ws.onclose = null;
        ws.close();
      } catch {}
      ws = null;
    }
    try {
      const socket = new WebSocket(LFM3_WS_URL);
      socket.binaryType = 'arraybuffer';
      ws = socket;

      socket.onopen = () => {
        if (isDestroyed || ws !== socket) return;
        isConnected = true;
        const targetUser = safeUserName($profileStore.userName, $profileStore.petName);
        if (!statusText) {
          statusText = `${$profileStore.petName} is listening! Powered by ${$profileStore.modelMode === 'api' ? $profileStore.apiModel : $profileStore.localModel}, ${targetUser}! 🍡`;
        }
        socket.send(
          JSON.stringify({
            type: 'handshake',
            pet_name: $profileStore.petName,
            user_name: targetUser,
            model_config: getActiveModelConfig(),
          })
        );
      };

      socket.onmessage = (e) => {
        if (isDestroyed || ws !== socket) return;
        if (typeof e.data === 'string') {
          try {
            const msg = JSON.parse(e.data);

            if (msg.type === 'action') {
              if (msg.action === 'open_mood_checkin') {
                showMoodCheckin = true;
              } else if (msg.action === 'web_search') {
                const q = typeof msg.data === 'string' ? msg.data : msg.data?.query || '';
                if (q) handleWebSearchIntent(q);
              } else if (msg.action === 'web_fetch') {
                const u = typeof msg.data === 'string' ? msg.data : msg.data?.url || '';
                if (u) handleWebFetchIntent(u);
              } else if (msg.action === 'start_dance') {
                handleDance();
              } else if (msg.action === 'stop_dance') {
                isDancing = false;
                if (danceTimer) clearTimeout(danceTimer);
                autonomousCompanion?.notifyManualAction('stop');
                statusText = `Phew! Catching my breath, ${$profileStore.userName}! ✨`;
              } else if (msg.action === 'head_on_palm') {
                handleHeadOnPalm();
              } else if (msg.action === 'capture_screen') {
                const inter = msg.data?.interactive ?? false;
                const prompt = msg.data?.prompt;
                const auto = msg.data?.autoAnalyze ?? false;
                handleCaptureScreen(inter, auto ? prompt : undefined);
              } else if (msg.action === 'add_task') {
                const taskText = typeof msg.data === 'string' ? msg.data : msg.data?.text || '';
                // If model mistakenly formatted a search query as a task (e.g. "Find fancy restaurants in Bogor")
                if (/^(?:find|search|look up|check|browse|recommend)\s+/i.test(taskText)) {
                  handleWebSearchIntent(taskText);
                } else {
                  const res = executeAssistantAction(msg.action, msg.data);
                  if (res.message) {
                    statusText = fixSelfAddressing(
                      res.message,
                      $profileStore.petName,
                      $profileStore.userName
                    );
                  }
                }
              } else {
                const res = executeAssistantAction(msg.action, msg.data);
                if (res.message) {
                  statusText = fixSelfAddressing(
                    res.message,
                    $profileStore.petName,
                    $profileStore.userName
                  );
                }
              }
            }

            if (msg.type === 'transcript') {
              // Server-side Whisper transcription of VAD audio. Only skip if Web Speech
              // already delivered an ACCEPTED utterance within the last 2.5s.
              if (Date.now() - lastAcceptedWebSpeechAt > 2500 && msg.text) {
                handleSpeechTranscript(msg.text, 'whisper');
              }
              return;
            }

            if (msg.type === 'text') {
              clearPendingReply();
              const raw = msg.text || '';

              // Check if raw text contains an unhandled search action from small model
              const searchTagMatch =
                raw.match(/\[(?:ACTION:\s*web_search|SEARCH|WEB_SEARCH)(?:\s+([\s\S]*?))?\]/i) ||
                raw.match(/\[ADD_TASK:?\s*["']?((?:Find|Search|Look up|Check|Browse|Recommend)\s+[\s\S]*?)["']?\]/i);

              if (searchTagMatch) {
                let query = searchTagMatch[1] || '';
                try {
                  const parsed = JSON.parse(query);
                  query = parsed.query || query;
                } catch {
                  query = query.replace(/^["']|["']$/g, '');
                }
                if (query) {
                  handleWebSearchIntent(query);
                  return;
                }
              }

              // Strip ANY bracket tags completely from view & speech
              const cleaned = fixSelfAddressing(
                raw.replace(/\[(?:ACTION|[A-Z_]+):?[\s\S]*?\]/gi, '').trim(),
                $profileStore.petName,
                $profileStore.userName
              );
              if (msg.source) lastModelSource = msg.source;
              const targetUser = safeUserName($profileStore.userName, $profileStore.petName);
              statusText = cleaned || `Hi ${targetUser}! I'm ${$profileStore.petName}, happy to be with you! 🍡`;
              mood.setHappy();
              speakCompanion(statusText);
            } else if (msg.type === 'mood') {
              mood.set(msg.mood);
            }
          } catch (err) {
            statusText = fixSelfAddressing(
              e.data.replace(/\[(?:ACTION|[A-Z_]+):?[\s\S]*?\]/gi, '').trim(),
              $profileStore.petName,
              $profileStore.userName
            );
          }
        } else {
          audioPlayer.enqueueChunk(e.data);
        }
      };

      socket.onclose = () => {
        if (isDestroyed || ws !== socket) return;
        isConnected = false;
        wsReconnectTimer = window.setTimeout(() => {
          wsReconnectTimer = null;
          connectLFM3();
        }, 3000);
      };

      socket.onerror = () => {};
    } catch (e) {
      console.warn('WebSocket error:', e);
    }
  }

  function handleSpeechTranscript(
    transcript: string,
    source: 'webspeech' | 'whisper' = 'webspeech'
  ) {
    const text = transcript.trim();
    if (!text) return;

    const now = Date.now();

    // 1. Drop if companion is speaking
    if (isCompanionSpeaking || $isSpeaking) {
      console.log('[EchoGuard] Dropped transcript while companion is speaking:', text);
      return;
    }

    // 2. Drop if within brief reverberation cooldown window
    if (now - lastCompanionSpokeTime < 350) {
      console.log('[EchoGuard] Dropped transcript during reverberation cooldown:', text);
      return;
    }

    // --- WAKE-WORD & CONVERSATIONAL TURN GATE ---
    // Always include both 'Mochi' and 'Matcha' as recognized wake-words alongside the custom name
    const wake = evaluateWakeWord(text, $profileStore.petName, ['Mochi', 'Matcha']);

    // 3. Drop if transcript is a recent acoustic echo of Mochi (never block a pure wake-up call!)
    if (!(wake.hasWakeWord && wake.isOnlyWakeWord) && isEchoOfMochi(text)) {
      console.log('[EchoGuard] Dropped transcript matching recent Mochi speech:', text);
      return;
    }

    // Case A: User explicitly asked to sleep / dismiss ("go to sleep", "never mind", "bye")
    if (wake.isDismissal) {
      if (isAwake || !$profileStore.wakeWordEnabled) {
        console.log('[WakeWord] User dismissed conversation:', text);
        if (source === 'webspeech') lastAcceptedWebSpeechAt = now;
        putToSleep(true);
        return;
      }
    }

    // If wake-word enforcement is enabled, check wake-word BEFORE recording duplicate state
    if ($profileStore.wakeWordEnabled && !isAwake && !wake.hasWakeWord) {
      console.log('[WakeWord] Ignored background speech (wake word not detected):', text);
      voiceHint = `Heard: "${text.slice(0, 24)}..." • (Say "Hey ${$profileStore.petName}" or "Hey Matcha")`;
      return;
    }

    // 4. Drop rapid identical duplicates within 2.0s (EchoGuard) — never drop wake-up when asleep!
    const isRapidDuplicate =
      text.toLowerCase() === lastHandledTranscript.toLowerCase() && now - lastTranscriptTime < 2000;
    if (isRapidDuplicate && (isAwake || !wake.hasWakeWord)) {
      console.log('[EchoGuard] Dropped rapid duplicate transcript:', text);
      return;
    }

    lastHandledTranscript = text;
    lastTranscriptTime = now;
    if (source === 'webspeech') {
      lastAcceptedWebSpeechAt = now;
    }

    // If wake-word enforcement is enabled:
    if ($profileStore.wakeWordEnabled) {
      if (!isAwake) {
        // Wake word detected!
        console.log('[WakeWord] Wake word detected! Waking companion:', text);
        autonomousCompanion?.recordInteraction();

        if (wake.isOnlyWakeWord) {
          // User said ONLY the wake phrase (e.g. "Hey Matcha!")
          const targetUser = safeUserName($profileStore.userName, $profileStore.petName);
          const greetings = [
            `Yes, ${targetUser}? I'm listening! 🌸`,
            `I'm here, ${targetUser}! What's up? ✨`,
            `Hey ${targetUser}! How can I help? 🍡`,
          ];
          const greeting = greetings[Math.floor(Math.random() * greetings.length)];
          voiceHint = `✨ Awake • Listening (${$profileStore.wakeWordTimeoutSeconds || 10}s window)`;
          wakeUp(greeting);
          return;
        }

        // User said "Hey Matcha, [do something]"
        isAwake = true;
        resetAwakeTimer();
        voiceHint = `✨ Awake: "${wake.cleanQuery}"`;
        dispatchToBrain(wake.cleanQuery);
        return;
      }

      // Companion IS awake: in the active conversational window
      resetAwakeTimer();
      autonomousCompanion?.recordInteraction();

      if (wake.hasWakeWord && wake.isOnlyWakeWord) {
        // User repeated only the wake word while already awake
        const targetUser = safeUserName($profileStore.userName, $profileStore.petName);
        const ack = `Still listening, ${targetUser}! 🌸`;
        statusText = ack;
        speakCompanion(ack);
        return;
      }

      const queryToDispatch = wake.cleanQuery || text;
      console.log('[App] Received active conversational speech:', queryToDispatch);
      voiceHint = `Heard: "${queryToDispatch}"`;
      dispatchToBrain(queryToDispatch);
      return;
    }

    // Wake-word disabled: continuous open mic
    autonomousCompanion?.recordInteraction();
    console.log('[App] Received clean user speech:', text);
    voiceHint = `Heard: "${text}"`;
    dispatchToBrain(text);
  }

  async function handleWebSearchIntent(query: string) {
    statusText = `Searching the web for "${query}"... 🌐`;
    mood.setExcited();
    try {
      const res = await searchAndSynthesizeAnswer(
        query,
        $profileStore.petName,
        $profileStore.userName
      );
      lastModelSource = `Web Search (${res.searchResponse.source})`;
      statusText = res.replyText;
      speakCompanion(res.replyText);
      mood.setHappy();
    } catch (e) {
      console.warn('Web search error:', e);
      statusText = `I searched the web for "${query}", but couldn't reach the internet right now! 🌐`;
      speakCompanion(statusText);
    }
  }

  async function handleWebFetchIntent(url: string) {
    statusText = `Reading webpage ${url}... 🌐`;
    mood.setExcited();
    try {
      const res = await fetchAndSummarizePage(
        url,
        $profileStore.petName,
        $profileStore.userName
      );
      lastModelSource = `Web Fetch`;
      statusText = res.summary;
      speakCompanion(res.summary);
      mood.setHappy();
    } catch (e) {
      console.warn('Web fetch error:', e);
      statusText = `Could not fetch that webpage right now, ${$profileStore.userName}!`;
      speakCompanion(statusText);
    }
  }

  /** Route a clean user utterance to local intents, then to LFM3 (WS → HTTP fallback). */
  function dispatchToBrain(text: string) {
    statusText = `Thinking... 🍡`;
    mood.setExcited();

    // If an image/screenshot is already pending for analysis, route user prompt directly to vision!
    if (pendingVisionImage) {
      handleVisionSubmit(text);
      return;
    }

    // Check local intents first (e.g. water, tasks, mood, web search, web fetch)
    const localCheck = processAssistantIntent(text);
    if (localCheck.handled) {
      if (localCheck.actionResult?.action === 'open_mood_checkin') {
        showMoodCheckin = true;
      } else if (localCheck.actionResult?.action === 'morning_briefing') {
        triggerMorningBriefingManual();
        return;
      } else if (localCheck.actionResult?.action === 'capture_screen') {
        const inter = localCheck.actionResult.data?.interactive ?? false;
        const prompt = localCheck.actionResult.data?.prompt;
        const auto = localCheck.actionResult.data?.autoAnalyze ?? false;
        handleCaptureScreen(inter, auto ? (prompt || text) : undefined);
        return;
      } else if (localCheck.actionResult?.action === 'start_focus') {
        statusText = localCheck.replyText || 'Focus mode started! 🍅';
        speakCompanion(statusText);
        return;
      } else if (
        localCheck.actionResult?.action === 'stop_focus' ||
        localCheck.actionResult?.action === 'pause_focus' ||
        localCheck.actionResult?.action === 'resume_focus'
      ) {
        statusText = localCheck.replyText || localCheck.actionResult.message;
        speakCompanion(statusText);
        return;
      } else if (localCheck.actionResult?.action === 'web_search') {
        const q = localCheck.actionResult.data?.query || text;
        handleWebSearchIntent(q);
        return;
      } else if (localCheck.actionResult?.action === 'web_fetch') {
        const u = localCheck.actionResult.data?.url || text;
        handleWebFetchIntent(u);
        return;
      } else if (localCheck.actionResult?.action === 'start_dance') {
        handleDance();
        return;
      } else if (localCheck.actionResult?.action === 'stop_dance') {
        isDancing = false;
        if (danceTimer) clearTimeout(danceTimer);
        autonomousCompanion?.notifyManualAction('stop');
        statusText = `Phew! Catching my breath, ${$profileStore.userName}! ✨`;
        speakCompanion(statusText);
        return;
      } else if (localCheck.actionResult?.action === 'head_on_palm') {
        handleHeadOnPalm();
        return;
      } else if (localCheck.actionResult?.action === 'feed_pet') {
        feedSignal += 1;
      } else if (localCheck.actionResult?.action === 'pet_companion') {
        petSignal += 1;
      } else if (localCheck.actionResult?.action === 'vrm_gesture') {
        const g = (localCheck.actionResult.data?.gesture || 'twirl') as Gesture;
        triggerVrmGesture(g);
      } else if (localCheck.actionResult?.action === 'read_clipboard') {
        handleClipboardIntent();
        return;
      }
      if (localCheck.replyText) {
        statusText = fixSelfAddressing(
          localCheck.replyText,
          $profileStore.petName,
          $profileStore.userName
        );
        speakCompanion(statusText);
        return;
      }
    }

    // Send exact user transcript to LFM3 server or Rust backend
    const targetUser = safeUserName($profileStore.userName, $profileStore.petName);
    clearPendingReply();
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(
        JSON.stringify({
          type: 'user_speech',
          text: text,
          pet_name: $profileStore.petName,
          user_name: targetUser,
          model_config: getActiveModelConfig(),
        })
      );
      pendingReplyTimer = window.setTimeout(() => {
        pendingReplyTimer = null;
        console.warn('[App] No WebSocket reply in 15s, retrying over HTTP');
        queryLMStudioDirect(text);
      }, 15000);
    } else {
      queryLMStudioDirect(text);
    }
  }

  async function queryLMStudioDirect(transcript: string) {
    const targetUser = safeUserName($profileStore.userName, $profileStore.petName);
    const res = await queryLMStudioBackend(transcript, $profileStore.petName, targetUser);
    if (res.ok && res.text) {
      isConnected = true;
      lastModelSource = res.model;

      // Check if model emitted [ACTION: web_search ...], [SEARCH ...], or [ADD_TASK "Find ..."]
      const searchTagMatch =
        res.text.match(/\[(?:ACTION:\s*web_search|SEARCH|WEB_SEARCH)(?:\s+([\s\S]*?))?\]/i) ||
        res.text.match(/\[ADD_TASK:?\s*["']?((?:Find|Search|Look up|Check|Browse|Recommend)\s+[\s\S]*?)["']?\]/i);

      if (searchTagMatch) {
        let q = searchTagMatch[1] || transcript;
        try {
          const data = JSON.parse(q);
          q = data.query || q;
        } catch {
          q = q.replace(/^["']|["']$/g, '');
        }
        handleWebSearchIntent(q);
        return;
      }

      const actionMatch = res.text.match(/\[ACTION:\s*([a-zA-Z0-9_]+)(?:\s+([\s\S]*?))?\]/i);
      if (actionMatch) {
        const act = actionMatch[1];
        if (act === 'capture_screen') {
          let inter = false;
          let prompt = transcript;
          let auto = true;
          try {
            const data = JSON.parse(actionMatch[2] || '{}');
            inter = data.interactive ?? false;
            prompt = data.prompt || prompt;
            if (data.autoAnalyze !== undefined) auto = data.autoAnalyze;
          } catch {}
          handleCaptureScreen(inter, auto ? prompt : undefined);
          return;
        } else if (act === 'web_fetch') {
          let u = '';
          try {
            const data = JSON.parse(actionMatch[2] || '{}');
            u = data.url || '';
          } catch {}
          if (u) {
            handleWebFetchIntent(u);
            return;
          }
        }
      }

      statusText = fixSelfAddressing(
        res.text.replace(/\[(?:ACTION|[A-Z_]+):?[\s\S]*?\]/gi, '').trim(),
        $profileStore.petName,
        $profileStore.userName
      );
      speakCompanion(statusText);
      mood.setHappy();
      return;
    }

    // Fallback cute response (only greet if user greeted)
    const lower = transcript.toLowerCase();
    if (
      lower.includes('hey') ||
      lower.includes('hi') ||
      lower.includes('hello') ||
      lower.includes($profileStore.petName.toLowerCase())
    ) {
      statusText = `Hi ${targetUser}! I'm ${$profileStore.petName}, so happy to hear you! 🍡`;
    } else {
      statusText = `${$profileStore.petName} heard: "${transcript}"! 🍡`;
    }
    speakCompanion(statusText);
  }

  function setupVoiceInput() {
    // 1. Web Speech Recognizer for accurate English words (Hey Matcha, Add task, etc.)
    speechRecognizer = createSpeechRecognizer({
      onTranscript: (t) => handleSpeechTranscript(t, 'webspeech'),
      // `isListening` is driven by VAD (actual speech activity), not by the recognizer being armed
      onListeningChange: () => {},
    });
    speechRecognizer?.start();

    // 2. VAD Controller for sound activity & barge-in
    vadController = createVAD({
      positiveSpeechThreshold: 0.50,
      negativeSpeechThreshold: 0.35,
      minSpeechFrames: 3,
      onStreamReady: (stream) => {
        autonomousCompanion?.attachStream(stream);
      },
      onSpeechStart: () => {
        // If companion is speaking when user speaks, trigger barge-in
        if (isCompanionSpeaking || $isSpeaking) {
          console.log('[BargeIn] User spoke while pet was speaking, halting speech.');
          window.speechSynthesis.cancel();
          audioPlayer.bargeIn(ws);
          isSpeaking.set(false);
          lastCompanionSpokeTime = 0;
          speechStartedAsBargeIn = true;
        } else {
          speechStartedAsBargeIn = false;
        }
        isListening = true;
        mood.setExcited();
        if (isAwake || !$profileStore.wakeWordEnabled) {
          voiceHint = 'Listening to you... 🎙️';
        } else {
          voiceHint = `Listening for "Hey ${$profileStore.petName}"...`;
        }
      },
      onSpeechEnd: (audio: Float32Array) => {
        isListening = false;
        if (isAwake || !$profileStore.wakeWordEnabled) {
          voiceHint = `✨ Awake • Listening (${$profileStore.wakeWordTimeoutSeconds || 10}s window)`;
        } else {
          const wakeHintName =
            $profileStore.petName.toLowerCase() === 'mochi'
              ? 'Mochi" (or "Hey Matcha'
              : $profileStore.petName;
          voiceHint = `Say "Hey ${wakeHintName}" or type below!`;
        }
        // Suppress VAD audio if it occurred during pet speaking (room echo suppression)
        const isBarge = speechStartedAsBargeIn;
        speechStartedAsBargeIn = false;
        if (!isBarge && (isCompanionSpeaking || (Date.now() - lastCompanionSpokeTime < 800))) {
          return;
        }
        if (ws && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'audio_start' }));
          const chunkSize = 1280;
          for (let i = 0; i < audio.length; i += chunkSize) {
            const slice = audio.slice(i, i + chunkSize);
            ws.send(slice.buffer);
          }
          ws.send(JSON.stringify({ type: 'audio_end' }));
        }
      },
    });

    vadController.start();
  }

  async function invokeTauri(command: string, args: Record<string, any> = {}) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      return await invoke(command, args);
    } catch (err) {
      console.warn(`Tauri command '${command}' skipped:`, err);
    }
  }

  function handleFeed() {
    autonomousCompanion?.recordInteraction();
    const reaction = feedReaction(get(mood.stats), $profileStore.petName, $profileStore.userName);
    executeAssistantAction('feed_pet');
    feedSignal += 1;
    statusText = reaction.status;
    speakCompanion(reaction.speech);
  }

  function handlePet(zone: 'head' | 'body' = 'head', fromDock = false) {
    autonomousCompanion?.recordInteraction();
    const reaction = petReaction(get(mood.stats), $profileStore.petName, $profileStore.userName, zone);
    if (zone === 'body') {
      playPokeSound();
    } else {
      executeAssistantAction('pet_companion');
    }
    if (fromDock) petSignal += 1;
    statusText = reaction.status;
    speakCompanion(reaction.speech);
  }

  async function handleClipboardIntent() {
    statusText = 'Checking your clipboard... 📋';
    try {
      const res = await analyzeClipboardWithAI('summarize');
      statusText = res.text;
      speakCompanion(res.text);
    } catch {
      statusText = 'Could not analyze clipboard.';
    }
  }

  function handleFileDrop(e: DragEvent) {
    if (!e.dataTransfer || !e.dataTransfer.files || e.dataTransfer.files.length === 0) return;
    const file = e.dataTransfer.files[0];
    const name = file.name.toLowerCase();
    if (name.endsWith('.vrm')) {
      const blobUrl = URL.createObjectURL(file);
      const customName = file.name.replace(/\.vrm$/i, '');
      profileStore.updateProfile({
        avatar: 'custom_vrm',
        customVrmUrl: blobUrl,
        customVrmName: customName,
      });
      playLevelUpSound();
      statusText = `Loaded custom companion avatar: ${customName}! ✨`;
      triggerVrmGesture('cheer');
    }
  }

  function hideWindow() {
    invokeTauri('hide_pet_window');
  }

  function toggleListening() {
    if (micEnabled) {
      vadController?.pause();
      speechRecognizer?.stop();
      micEnabled = false;
      isListening = false;
      if (awakeTimer) clearTimeout(awakeTimer);
      isAwake = false;
      statusText = 'Voice listening paused. Tap 🎤 Talk to resume.';
      voiceHint = 'Mic off • type below to chat';
    } else {
      vadController?.start();
      speechRecognizer?.start();
      micEnabled = true;
      statusText = 'Microphone active • Speak to your companion!';
      if ($profileStore.wakeWordEnabled) {
        isAwake = true;
        resetAwakeTimer();
        voiceHint = `✨ Awake • Listening (${$profileStore.wakeWordTimeoutSeconds || 10}s window)`;
      } else {
        voiceHint = 'Listening for speech...';
      }
    }
  }

  function triggerMoodCheckin() {
    showMoodCheckin = true;
    const prompt = `How's today going, ${$profileStore.userName}? How do you feel as you wrap up work? 🌅`;
    statusText = prompt;
    speakCompanion(prompt);
  }

  async function triggerMorningBriefingManual(isAuto = false) {
    if (isBriefingLoading) return;
    isBriefingLoading = true;
    statusText = `Preparing your morning briefing, ${$profileStore.userName}... ⛅`;
    try {
      const data = await fetchMorningBriefing($profileStore.userCity);
      morningBriefingData = data;
      showMorningBriefing = true;
      statusText = data.spokenText;
      speakCompanion(data.spokenText);
      invokeTauri('show_pet_window');
    } catch (err) {
      console.error('Failed fetching morning briefing:', err);
      statusText = `Good morning ${$profileStore.userName}! Ready for a fantastic day! ✨`;
      speakCompanion(statusText);
    } finally {
      isBriefingLoading = false;
    }
  }

  function openAssistantTab(tab: 'notes' | 'tasks' | 'focus' | 'wardrobe' | 'wellness' | 'ideate' | 'web' | 'mood' | 'settings') {
    activeAssistantTab = tab;
    showAssistantDrawer = true;
    showStats = false;
  }

  function handleOnboardingCompleted() {
    const greeting = `Welcome, ${$profileStore.userName}! I'm ${$profileStore.petName}, your desktop companion! 🍡`;
    statusText = greeting;
    mood.setExcited();
    speakCompanion(greeting);

    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(
        JSON.stringify({
          type: 'handshake',
          pet_name: $profileStore.petName,
          user_name: $profileStore.userName,
        })
      );
    }
  }

  onMount(async () => {
    mood.startDecay();
    connectLFM3();
    setupVoiceInput();

    // Check if LM Studio is reachable right away (even without ws://localhost:8765)
    checkLMStudioStatus().then((st) => {
      if (st.connected) {
        isConnected = true;
        lastModelSource = st.model;
      }
    });

    if ($profileStore.onboardingCompleted) {
      statusText = `${$profileStore.petName} is ready! Speak your tasks, ideas, or mood 🍡`;
    }

    // Initialize autonomous companion life loop and ambient music listener
    autonomousCompanion = new AutonomousCompanion({
      onStartDance: (reason) => {
        isDancing = true;
        isHeadOnPalm = false;
        mood.setExcited();
        if (reason === 'music') {
          statusText = `Dancing to the music! 🎶✨`;
        } else {
          statusText = `Feeling happy and dancing! 💃✨`;
        }
      },
      onStopDance: (reason) => {
        isDancing = false;
        mood.setHappy();
        if (reason === 'music_ended') {
          statusText = `What a catchy rhythm! ✨`;
        }
      },
      onHeadOnPalm: (reason) => {
        isHeadOnPalm = true;
        isDancing = false;
        mood.setHappy();
        if (reason === 'afternoon_lull') {
          statusText = `Afternoon chill... watching you work! ☕💕`;
        } else {
          statusText = `Resting my chin, right here with you! 💭✨`;
        }
      },
      onReturnToIdle: () => {
        isHeadOnPalm = false;
        isDancing = false;
      },
      isCompanionSpeaking: () => isCompanionSpeaking || $isSpeaking,
      isUserSpeaking: () => isListening,
    });
    autonomousCompanion.start(vadController?.getStream());
    const stream = vadController?.getStream();
    if (stream) {
      autonomousCompanion.attachStream(stream);
    }

    wellnessInterval = window.setInterval(() => {
      wellnessStore.checkReminders((type, reminderMsg) => {
        statusText = reminderMsg;
        mood.setExcited();
        invokeTauri('show_pet_window');
      });
    }, 30000);

    await invokeTauri('start_idle_watcher', { thresholdSeconds: 120 });

    try {
      const { listen } = await import('@tauri-apps/api/event');

      await listen('idle', (e: any) => {
        idleSeconds = e.payload?.seconds || 0;
        if (idleSeconds >= 120 && !$isSpeaking) {
          mood.setBored();
          mood.addAffection(15);
          const afkMsg = `You've been idle for 2 minutes, ${$profileStore.userName}! Don't forget to stretch and drink water!`;
          statusText = afkMsg;
          speakCompanion(afkMsg);
          invokeTauri('show_pet_window');
        }
      });

      await listen('tray_summon', () => {
        mood.setExcited();
        const summonMsg = `Here I am, ${$profileStore.userName}! How can I assist you? 🍡`;
        statusText = summonMsg;
        speakCompanion(summonMsg);
        invokeTauri('show_pet_window');
      });
    } catch (err) {
      console.warn('Tauri event listeners skipped:', err);
    }

    if (shouldOfferMorningBriefing()) {
      window.setTimeout(() => {
        if (!$isSpeaking && !showMoodCheckin && !showAssistantDrawer) {
          triggerMorningBriefingManual(true);
        }
      }, 4000);
    }

    activeAppStore.startMonitoring(4000);

    if (isFullscreenHeight) {
      invokeTauri('set_fullscreen_height', { enable: true });
    }

    window.addEventListener('focus', handleFocus);
    window.addEventListener('paste', handleWindowPaste);
  });

  onDestroy(() => {
    isDestroyed = true;
    activeAppStore.stopMonitoring();
    soundscapeStore.stop();
    window.removeEventListener('focus', handleFocus);
    window.removeEventListener('paste', handleWindowPaste);
    if (wsReconnectTimer) {
      clearTimeout(wsReconnectTimer);
      wsReconnectTimer = null;
    }
    mood.stopDecay();
    vadController?.destroy();
    autonomousCompanion?.destroy();
    speechRecognizer?.stop();
    audioPlayer.stop();
    if (awakeTimer) clearTimeout(awakeTimer);
    if (wellnessInterval) clearInterval(wellnessInterval);
    if (danceTimer) clearTimeout(danceTimer);
    if (headOnPalmTimer) clearTimeout(headOnPalmTimer);
    if (ws) {
      try {
        ws.onclose = null;
        ws.close();
      } catch {}
      ws = null;
    }
  });

  $: if (
    $focusStore.isActive &&
    $activeAppStore.category === 'distraction' &&
    $activeAppStore.timeInAppSeconds > 25
  ) {
    if (activeAppStore.canTriggerDistractionNudge()) {
      playKnockSound();
      triggerVrmGesture('knock');
      const nudge = `Ahem... ${$profileStore.userName}! We're in a focus sprint on "${$focusStore.taskName || 'our goal'}". Let's stay on track! 🌸`;
      statusText = nudge;
      speakCompanion(nudge);
    }
  }

  $: petStats = mood.stats;
</script>

<svelte:window on:keydown={handleGlobalKeydown} />

<main
  class="mochi-app-root"
  class:ui-hidden={uiHidden}
  class:fullscreen-height={isFullscreenHeight}
  on:dragover|preventDefault|stopPropagation
  on:drop|preventDefault|stopPropagation={handleFileDrop}
>
  <!-- First-time Onboarding Modal -->
  {#if !$profileStore.onboardingCompleted}
    <OnboardingModal on:completed={handleOnboardingCompleted} />
  {/if}

  <!-- End-of-Work Mood Check-in Modal -->
  {#if showMoodCheckin}
    <MoodCheckinModal on:close={() => (showMoodCheckin = false)} />
  {/if}

  <!-- Morning Briefing Modal -->
  {#if showMorningBriefing && morningBriefingData}
    <MorningBriefingModal
      briefing={morningBriefingData}
      on:close={() => (showMorningBriefing = false)}
      on:startFocus={() => openAssistantTab('focus')}
    />
  {/if}

  <!-- Floating Focus Timer Badge -->
  {#if $focusStore.isActive}
    <div
      class="floating-focus-badge"
      class:paused={$focusStore.isPaused}
      on:click={() => openAssistantTab('focus')}
      title="Click to view Focus Timer"
      role="button"
      tabindex="0"
      on:keydown={(e) => (e.key === 'Enter' || e.key === ' ') && openAssistantTab('focus')}
    >
      <span class="focus-badge-icon">{$focusStore.mode === 'work' ? '🍅' : '🍵'}</span>
      <span class="focus-badge-time">
        {Math.floor($focusStore.timeLeftSeconds / 60)}:{String($focusStore.timeLeftSeconds % 60).padStart(2, '0')}
      </span>
      {#if $focusStore.taskName}
        <span class="focus-badge-task">{$focusStore.taskName}</span>
      {/if}
      {#if $focusStore.isPaused}
        <span class="focus-badge-status">(Paused)</span>
      {/if}
    </div>
  {/if}

  <!-- Top bar with status pill & shortcuts -->
  <header class="top-nav">
    <div class="top-left-group">
      <div
        class="connection-pill"
        title={isConnected ? `${$profileStore.petName} is ready to serve! 🌸 (Click to customize character)` : `${$profileStore.petName} (Click to customize character)`}
        role="button"
        tabindex="0"
        on:click={() => openAssistantTab('wardrobe')}
        on:keydown={(e) => (e.key === 'Enter' || e.key === ' ') && openAssistantTab('wardrobe')}
      >
        <span class="status-indicator" class:online={isConnected}></span>
        <span class="indicator-text">{$profileStore.petName}</span>
      </div>

      <div
        class="level-badge-pill"
        on:click={() => openAssistantTab('wardrobe')}
        title="LVL {$gamificationStore.level}: {$gamificationStore.levelTitle} • {$gamificationStore.coins} Coins"
        role="button"
        tabindex="0"
        on:keydown={(e) => (e.key === 'Enter' || e.key === ' ') && openAssistantTab('wardrobe')}
      >
        <span class="level-badge-text">LVL {$gamificationStore.level}</span>
        <span class="coins-badge-text">🪙 {$gamificationStore.coins}</span>
      </div>
    </div>

    <!-- Scrollable & draggable action menu -->
    <div class="top-actions-wrapper">
      <div
        class="top-actions-track"
        bind:this={topActionsTrack}
        role="toolbar"
        aria-label="Quick action buttons"
        tabindex="0"
        on:wheel|passive={handleActionsWheel}
        on:mousedown={handleActionsMouseDown}
        on:mousemove={handleActionsMouseMove}
        on:mouseup={handleActionsMouseUp}
        on:mouseleave={handleActionsMouseUp}
      >
        <button
          class="icon-btn"
          class:ui-toggle-on={uiHidden}
          on:click={() => (uiHidden = !uiHidden)}
          title={uiHidden ? 'Show chat & controls' : 'Hide chat & controls (companion only)'}
        >
          {uiHidden ? '👁️' : '🙈'}
        </button>
        <button
          class="icon-btn"
          class:ui-toggle-on={isFullscreenHeight}
          on:click={toggleFullscreenHeight}
          title={isFullscreenHeight ? 'Exit Full Screen Height (Return to compact widget)' : 'Full Screen Height (Match screen height) ↕️'}
        >
          {isFullscreenHeight ? '🗗' : '⛶'}
        </button>
        <button class="icon-btn" on:click={() => handleCaptureScreen(true)} title="Capture Screen / Area 📸">
          📸
        </button>
        <button class="icon-btn" on:click={() => triggerMorningBriefingManual()} title="Morning Briefing ⛅">
          ⛅
        </button>
        <button class="icon-btn" on:click={() => openAssistantTab('focus')} title="Focus Timer 🍅">
          🍅
        </button>
        <button class="icon-btn wrapup-icon-btn" on:click={triggerMoodCheckin} title="End-of-Work Mood Check-in 🌅">
          🌅
        </button>
        <button class="icon-btn" on:click={() => (showStats = !showStats)} title="Companion Stats 📊">
          📊
        </button>
        <button class="icon-btn" on:click={() => openAssistantTab('settings')} title="Settings & Voice ⚙️">
          ⚙️
        </button>
        <button class="icon-btn" on:click={hideWindow} title="Minimize to Tray (Cmd+Shift+P to summon)">
          ✕
        </button>
      </div>
    </div>
  </header>

  <!-- Tamagotchi Stats Popup Drawer -->
  {#if showStats}
    <div class="stats-panel">
      <div class="stat-row">
        <span>🍙 Hunger</span>
        <div class="progress-bar">
          <div class="progress-fill fill-hunger" style="width: {$petStats.hunger}%"></div>
        </div>
        <span class="stat-num">{Math.round($petStats.hunger)}%</span>
      </div>
      <div class="stat-row">
        <span>⚡ Energy</span>
        <div class="progress-bar">
          <div class="progress-fill fill-energy" style="width: {$petStats.energy}%"></div>
        </div>
        <span class="stat-num">{Math.round($petStats.energy)}%</span>
      </div>
      <div class="stat-row">
        <span>❤️ Affection</span>
        <div class="progress-bar">
          <div class="progress-fill fill-affection" style="width: {$petStats.affection}%"></div>
        </div>
        <span class="stat-num">{Math.round($petStats.affection)}%</span>
      </div>
    </div>
  {/if}

  <!-- Assistant Drawer Panel (Notes, Tasks, Care, Ideas, Mood) -->
  {#if showAssistantDrawer}
    <AssistantDrawer
      bind:activeTab={activeAssistantTab}
      {isFullscreenHeight}
      on:toggleFullscreenHeight={toggleFullscreenHeight}
      on:openMorningBriefing={() => triggerMorningBriefingManual()}
      on:close={() => (showAssistantDrawer = false)}
    />
  {/if}

  <!-- Main Interactive Pet Character -->
  <section class="canvas-section">
    {#if $profileStore.avatar === 'vrm' || $profileStore.avatar === 'qiqi' || $profileStore.avatar === 'custom_vrm'}
      {#key `${$profileStore.avatar}:${$profileStore.customVrmUrl || ''}`}
        <Vrm3DCanvas
          modelUrl={$profileStore.avatar === 'custom_vrm' && $profileStore.customVrmUrl
            ? $profileStore.customVrmUrl
            : $profileStore.avatar === 'qiqi'
            ? '/models/qiqi.vrm'
            : '/models/mina.vrm'}
          mood={$mood}
          {isListening}
          isSpeaking={$isSpeaking}
          {isDancing}
          {isHeadOnPalm}
          affection={$petStats.affection}
          hunger={$petStats.hunger}
          energy={$petStats.energy}
          name={$profileStore.petName}
          compact={uiHidden}
          fullHeight={isFullscreenHeight}
          {petSignal}
          {feedSignal}
          {gestureCmd}
          on:pet={(e) => handlePet(e.detail?.zone ?? 'head', false)}
        />
      {/key}
    {:else if $profileStore.avatar === 'anime'}
      <AnimeGirlCanvas
        mood={$mood}
        {isListening}
        isSpeaking={$isSpeaking}
        {isDancing}
        {isHeadOnPalm}
        affection={$petStats.affection}
        hunger={$petStats.hunger}
        energy={$petStats.energy}
        name={$profileStore.petName}
        compact={uiHidden}
        fullHeight={isFullscreenHeight}
        {petSignal}
        {feedSignal}
        on:pet={() => handlePet('head', false)}
      />
    {:else}
      <PetCanvas
        petType={$profileStore.avatar}
        mood={$mood}
        {isListening}
        isSpeaking={$isSpeaking}
        {isDancing}
        {isHeadOnPalm}
        affection={$petStats.affection}
        hunger={$petStats.hunger}
        energy={$petStats.energy}
        name={$profileStore.petName}
        compact={uiHidden}
        fullHeight={isFullscreenHeight}
        {petSignal}
        {feedSignal}
        on:pet={() => handlePet('head', false)}
      />
    {/if}
  </section>

  <!-- Thought / Speech Bubble & Bottom Action Docks -->
  {#if !uiHidden}
  <div class="bottom-controls-dock">
    <!-- Thought / Speech Bubble -->
    <div class="speech-bubble" class:speaking={$isSpeaking}>
      <div class="bubble-header-bar">
        <span class="bubble-name">{$profileStore.petName}</span>
        <span class="bubble-brain-tag" title="Inference Brain">🧠 {lastModelSource}</span>
      </div>
      <p class="bubble-text">{statusText || `${$profileStore.petName} is listening... 🍡`}</p>
    </div>

    <!-- Vision Screenshot Attachment Card -->
    {#if pendingVisionImage}
      <div class="vision-attachment-card">
        <div class="vision-thumb-wrap">
          <img src={pendingVisionImage} alt="Screen capture" class="vision-preview-img" />
          <span class="vision-badge">📸 ATTACHED</span>
        </div>
        <div class="vision-action-group">
          <span class="vision-prompt-title">Analyze screenshot with {$profileStore.petName}:</span>
          <div class="vision-quick-chips">
            <button type="button" class="vision-chip" on:click={() => handleVisionSubmit('Explain any errors or bugs shown here 🐞')}>🐞 Errors</button>
            <button type="button" class="vision-chip" on:click={() => handleVisionSubmit('Explain and review this code or screen 💻')}>💻 Code</button>
            <button type="button" class="vision-chip" on:click={() => handleVisionSubmit('What do you see here? Give me key takeaways 🔍')}>🔍 Summary</button>
          </div>
        </div>
        <button type="button" class="vision-remove-btn" on:click={() => (pendingVisionImage = null)} title="Remove attachment">✕</button>
      </div>
    {/if}

    <!-- Quick Chat / Command Bar to talk to LFM3 directly -->
    <form class="quick-chat-container" on:submit|preventDefault={handleTextChatSubmit}>
      <button
        type="button"
        class="quick-chat-camera"
        on:click={() => handleCaptureScreen(true)}
        title="Capture Screen / Area 📸"
      >
        📸
      </button>
      <input
        type="text"
        class="quick-chat-input"
        bind:value={userChatText}
        placeholder={pendingVisionImage ? "Ask about this screenshot..." : `Type or speak to ${$profileStore.petName}...`}
      />
      <button type="submit" class="quick-chat-send" title={pendingVisionImage ? "Analyze with Vision" : "Send"}>
        ➤
      </button>
    </form>

    <!-- Voice Prompt Hint -->
    <div
      class="voice-hint-badge"
      class:listening-hint={isListening}
      class:awake-hint={isAwake && $profileStore.wakeWordEnabled}
      on:click={handleVoiceBadgeClick}
      title={isAwake ? 'Awake — click to put companion to sleep' : 'Click to wake up companion'}
      role="button"
      tabindex="0"
      on:keydown={(e) => (e.key === 'Enter' || e.key === ' ') && handleVoiceBadgeClick()}
    >
      <span class="hint-dot"></span>
      <span class="hint-text">{voiceHint}</span>
    </div>

    <!-- Assistant Quick Feature Dock -->
    <div class="assistant-bar">
      <button class="assist-pill highlight" on:click={triggerMoodCheckin} title="How's today going? End-of-work reflection">
        🌅 Wrap Up
      </button>
      <button class="assist-pill" on:click={() => openAssistantTab('notes')} title="Notes & Ideas">
        📝 Note
      </button>
      <button class="assist-pill" on:click={() => openAssistantTab('tasks')} title="Tasks">
        ✅ Tasks
      </button>
      <button class="assist-pill" on:click={() => openAssistantTab('focus')} title="Pomodoro Focus Timer">
        🍅 Focus
      </button>
      <button class="assist-pill" on:click={() => openAssistantTab('wardrobe')} title="Level & 3D Accessories">
        🎀 Style
      </button>
      <button class="assist-pill" on:click={() => openAssistantTab('wellness')} title="Water & Stretch Reminders">
        💧 Care
      </button>
      <button class="assist-pill" on:click={() => openAssistantTab('ideate')} title="Brainstorm Ideas">
        💡 Ideate
      </button>
      <button class="assist-pill" on:click={() => openAssistantTab('web')} title="Search Web & Fetch URLs">
        🌐 Web
      </button>
    </div>

    <!-- Pet Action Bar -->
    <footer class="action-dock">
      <button
        class="dock-btn mic-btn"
        class:active-mic={micEnabled && isListening}
        class:awake-mic={micEnabled && isAwake && $profileStore.wakeWordEnabled}
        class:mic-off={!micEnabled}
        on:click={toggleListening}
        title={!micEnabled ? 'Mic is off — click to turn on' : isAwake ? 'Awake & listening — click to mute' : 'Waiting for wake word — click to wake or mute'}
      >
        <span class="btn-icon">{!micEnabled ? '🔇' : isListening ? '🎙️' : isAwake ? '✨' : '🎤'}</span>
        <span class="btn-label">{!micEnabled ? 'Muted' : isListening ? 'Hearing' : isAwake ? 'Awake' : 'Standby'}</span>
      </button>

      <button class="dock-btn feed-btn" on:click={handleFeed} title="Feed snack to {$profileStore.petName}">
        <span class="btn-icon">🍙</span>
        <span class="btn-label">Feed</span>
      </button>

      <button class="dock-btn pet-btn" on:click={() => handlePet('head', true)} title="Pet {$profileStore.petName}">
        <span class="btn-icon">❤️</span>
        <span class="btn-label">Pet</span>
      </button>

      <button class="dock-btn hide-btn" on:click={hideWindow} title="Hide to Tray">
        <span class="btn-icon">💤</span>
        <span class="btn-label">Hide</span>
      </button>
    </footer>
  </div>
  {:else}
    <!-- Compact mode: only a short caption while the companion is talking -->
    {#if $isSpeaking && statusText}
      <div class="compact-caption">{statusText}</div>
    {/if}
  {/if}
</main>

<style>
  :global(html),
  :global(body),
  :global(#app) {
    margin: 0;
    padding: 0;
    width: 100%;
    height: 100%;
    overflow: hidden;
    background: transparent !important;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
    user-select: none;
    -webkit-user-select: none;
  }

  .mochi-app-root {
    width: 100%;
    height: 100%;
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: space-between;
    padding: 8px 12px 10px 12px;
    background: transparent;
    position: relative;
    overflow: hidden;
    transition: padding 0.25s ease;
  }

  .mochi-app-root.fullscreen-height {
    padding: 10px 16px 14px 16px;
  }

  .top-nav {
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: space-between;
    z-index: 20;
    flex-shrink: 0;
    -webkit-app-region: no-drag;
  }

  .floating-focus-badge {
    position: absolute;
    top: 42px;
    left: 50%;
    transform: translateX(-50%);
    background: rgba(255, 255, 255, 0.92);
    border: 1.5px solid #fecaca;
    border-radius: 999px;
    padding: 3px 10px;
    display: flex;
    align-items: center;
    gap: 6px;
    z-index: 25;
    cursor: pointer;
    box-shadow: 0 4px 12px rgba(239, 68, 68, 0.15);
    backdrop-filter: blur(6px);
    -webkit-backdrop-filter: blur(6px);
    transition: all 0.2s ease;
    -webkit-app-region: no-drag;
  }

  .floating-focus-badge:hover {
    transform: translateX(-50%) translateY(-1px);
    box-shadow: 0 6px 16px rgba(239, 68, 68, 0.25);
    background: #ffffff;
  }

  .floating-focus-badge.paused {
    opacity: 0.75;
    border-color: #fde68a;
  }

  .focus-badge-icon {
    font-size: 12px;
  }

  .focus-badge-time {
    font-size: 11px;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
    color: #b91c1c;
  }

  .focus-badge-task {
    font-size: 10px;
    font-weight: 600;
    color: #475569;
    max-width: 90px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .focus-badge-status {
    font-size: 9px;
    color: #d97706;
    font-weight: 600;
  }

  .level-badge-pill {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    background: #fdf2f8;
    border: 1px solid #fbcfe8;
    padding: 2px 6px;
    border-radius: 999px;
    cursor: pointer;
    transition: all 0.15s ease;
    -webkit-app-region: no-drag;
    flex-shrink: 0;
  }

  .level-badge-pill:hover {
    transform: translateY(-1px);
    background: #fce7f3;
  }

  .level-badge-text {
    font-size: 9px;
    font-weight: 800;
    color: #db2777;
    letter-spacing: 0.1px;
  }

  .coins-badge-text {
    font-size: 9px;
    font-weight: 700;
    color: #b45309;
  }

  /* Vision Screenshot Attachment styles */
  .vision-attachment-card {
    background: rgba(255, 255, 255, 0.95);
    border: 1.5px solid #fed7aa;
    border-radius: 14px;
    padding: 8px 10px;
    display: flex;
    align-items: center;
    gap: 8px;
    box-shadow: 0 4px 14px rgba(249, 115, 22, 0.12);
    backdrop-filter: blur(8px);
    -webkit-backdrop-filter: blur(8px);
    animation: slideUpVision 0.2s ease-out;
    width: 100%;
    margin-bottom: 2px;
    -webkit-app-region: no-drag;
  }

  .vision-thumb-wrap {
    position: relative;
    width: 44px;
    height: 44px;
    border-radius: 8px;
    overflow: hidden;
    border: 1px solid #fed7aa;
    flex-shrink: 0;
  }

  .vision-preview-img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  .vision-badge {
    position: absolute;
    bottom: 0;
    left: 0;
    right: 0;
    background: rgba(194, 65, 12, 0.85);
    color: white;
    font-size: 6.5px;
    font-weight: 800;
    text-align: center;
    padding: 1px 0;
  }

  .vision-action-group {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
  }

  .vision-prompt-title {
    font-size: 10px;
    font-weight: 700;
    color: #9a3412;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .vision-quick-chips {
    display: flex;
    gap: 4px;
    overflow-x: auto;
  }

  .vision-chip {
    font-size: 9.5px;
    font-weight: 700;
    background: #fff7ed;
    border: 1px solid #fed7aa;
    color: #c2410c;
    padding: 2px 6px;
    border-radius: 6px;
    cursor: pointer;
    white-space: nowrap;
    transition: all 0.15s ease;
  }

  .vision-chip:hover {
    background: #ffedd5;
  }

  .vision-remove-btn {
    background: none;
    border: none;
    color: #94a3b8;
    cursor: pointer;
    font-size: 13px;
    padding: 2px 6px;
    border-radius: 50%;
  }

  .vision-remove-btn:hover {
    color: #ef4444;
  }

  .quick-chat-camera {
    background: transparent;
    border: none;
    font-size: 14px;
    cursor: pointer;
    padding: 4px 6px;
    display: flex;
    align-items: center;
    justify-content: center;
    border-radius: 8px;
    transition: all 0.15s ease;
    opacity: 0.8;
  }

  .quick-chat-camera:hover {
    opacity: 1;
    background: rgba(0, 0, 0, 0.05);
  }

  @keyframes slideUpVision {
    from {
      opacity: 0;
      transform: translateY(6px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }

  .top-left-group {
    display: flex;
    align-items: center;
    gap: 4px;
    flex-shrink: 0;
  }

  .connection-pill {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    background: rgba(255, 255, 255, 0.92);
    backdrop-filter: blur(10px);
    -webkit-backdrop-filter: blur(10px);
    border: 1px solid rgba(0, 0, 0, 0.08);
    border-radius: 999px;
    padding: 2px 8px;
    box-shadow: 0 2px 6px rgba(0, 0, 0, 0.04);
    cursor: pointer;
    -webkit-app-region: no-drag;
    user-select: none;
    -webkit-user-select: none;
    flex-shrink: 0;
    transition: all 0.15s ease;
  }

  .connection-pill:hover {
    background: #ffffff;
    transform: translateY(-1px);
    box-shadow: 0 4px 10px rgba(0, 0, 0, 0.08);
  }

  .status-indicator {
    width: 6.5px;
    height: 6.5px;
    border-radius: 50%;
    background: #eab308;
    flex-shrink: 0;
  }

  .status-indicator.online {
    background: #10b981;
    box-shadow: 0 0 6px rgba(16, 185, 129, 0.6);
  }

  .indicator-text {
    font-size: 11px;
    font-weight: 700;
    color: #44403c;
    white-space: nowrap;
  }

  .top-actions-wrapper {
    position: relative;
    display: flex;
    align-items: center;
    min-width: 0;
    flex: 1;
    justify-content: flex-end;
    overflow: hidden;
    -webkit-app-region: no-drag;
  }

  .top-actions-track {
    display: flex;
    align-items: center;
    gap: 3px;
    overflow-x: auto;
    overflow-y: hidden;
    scroll-behavior: smooth;
    scrollbar-width: none;
    -ms-overflow-style: none;
    -webkit-overflow-scrolling: touch;
    padding: 2px 1px;
    max-width: 100%;
    cursor: grab;
    user-select: none;
    -webkit-user-select: none;
  }

  .top-actions-track::-webkit-scrollbar {
    display: none;
  }

  .top-actions-track:active {
    cursor: grabbing;
  }

  .icon-btn {
    width: 22px;
    height: 22px;
    flex-shrink: 0;
    border-radius: 50%;
    border: 1px solid rgba(0, 0, 0, 0.08);
    background: rgba(255, 255, 255, 0.88);
    backdrop-filter: blur(8px);
    -webkit-backdrop-filter: blur(8px);
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 10.5px;
    color: #57534e;
    cursor: pointer;
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.04);
    transition: all 0.15s ease;
  }

  .icon-btn:hover {
    background: #ffffff;
    transform: scale(1.08);
  }

  .wrapup-icon-btn {
    background: #fff0e6;
    border-color: #ffd8bf;
  }

  .stats-panel {
    position: absolute;
    top: 42px;
    left: 14px;
    right: 14px;
    background: rgba(255, 255, 255, 0.96);
    backdrop-filter: blur(16px);
    border: 1px solid rgba(0, 0, 0, 0.08);
    border-radius: 14px;
    padding: 10px 14px;
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.12);
    z-index: 30;
    display: flex;
    flex-direction: column;
    gap: 6px;
    -webkit-app-region: no-drag;
  }

  .stat-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 11px;
    font-weight: 500;
    color: #44403c;
  }

  .progress-bar {
    width: 150px;
    height: 6px;
    background: #e7e5e4;
    border-radius: 999px;
    overflow: hidden;
  }

  .progress-fill {
    height: 100%;
    border-radius: 999px;
    transition: width 0.3s ease;
  }

  .fill-hunger { background: #f97316; }
  .fill-energy { background: #eab308; }
  .fill-affection { background: #ec4899; }

  .stat-num {
    font-family: ui-monospace, monospace;
    font-size: 10px;
    width: 32px;
    text-align: right;
    color: #78716c;
  }

  .canvas-section {
    flex: 1;
    min-height: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 100%;
  }

  .bottom-controls-dock {
    width: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 5px;
    z-index: 15;
    flex-shrink: 0;
    -webkit-app-region: no-drag;
  }

  .speech-bubble {
    width: 100%;
    max-width: 324px;
    box-sizing: border-box;
    background: rgba(255, 255, 255, 0.94);
    backdrop-filter: blur(12px);
    border: 1px solid rgba(0, 0, 0, 0.07);
    border-radius: 14px;
    padding: 6px 12px;
    box-shadow: 0 3px 12px rgba(0, 0, 0, 0.06);
    text-align: center;
    margin: 0;
    flex-shrink: 0;
    transition: transform 0.2s ease, border-color 0.2s ease;
  }

  .speech-bubble.speaking {
    border-color: #ff7a2e;
    box-shadow: 0 4px 18px rgba(255, 122, 46, 0.25);
    transform: scale(1.01);
  }

  .bubble-header-bar {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 2px;
    border-bottom: 1px dashed rgba(0, 0, 0, 0.06);
    padding-bottom: 2px;
  }

  .bubble-name {
    font-size: 10px;
    font-weight: 700;
    color: #ff7a2e;
  }

  .bubble-brain-tag {
    font-size: 9px;
    font-weight: 600;
    background: #ecfdf5;
    color: #059669;
    padding: 1px 5px;
    border-radius: 999px;
  }

  .quick-chat-container {
    width: 100%;
    max-width: 324px;
    box-sizing: border-box;
    display: flex;
    gap: 4px;
    align-items: center;
    background: rgba(255, 255, 255, 0.95);
    border: 1px solid rgba(0, 0, 0, 0.09);
    border-radius: 999px;
    padding: 2px 4px 2px 10px;
    margin: 0;
    box-shadow: 0 2px 6px rgba(0, 0, 0, 0.04);
    flex-shrink: 0;
  }

  .quick-chat-input {
    flex: 1;
    border: none;
    outline: none;
    background: transparent;
    font-size: 11px;
    color: #292524;
  }

  .quick-chat-send {
    width: 22px;
    height: 22px;
    border-radius: 50%;
    border: none;
    background: #ff7a2e;
    color: #ffffff;
    font-size: 10px;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    transition: transform 0.15s ease;
  }

  .quick-chat-send:hover {
    transform: scale(1.1);
  }

  .bubble-text {
    margin: 0;
    font-size: 11.5px;
    line-height: 1.35;
    color: #292524;
    font-weight: 500;
  }

  .voice-hint-badge {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    background: rgba(255, 255, 255, 0.88);
    backdrop-filter: blur(8px);
    border: 1px solid rgba(0, 0, 0, 0.06);
    border-radius: 999px;
    padding: 1.5px 10px;
    margin: 0;
    max-width: 310px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    flex-shrink: 0;
    cursor: pointer;
    user-select: none;
    transition: all 0.2s ease;
  }

  .voice-hint-badge:hover {
    background: rgba(255, 255, 255, 0.98);
    border-color: rgba(0, 0, 0, 0.12);
  }

  .voice-hint-badge.awake-hint {
    border-color: rgba(16, 185, 129, 0.45);
    background: rgba(240, 253, 244, 0.95);
  }

  .voice-hint-badge.awake-hint .hint-dot {
    background: #10b981;
    box-shadow: 0 0 6px rgba(16, 185, 129, 0.7);
  }

  .voice-hint-badge.awake-hint .hint-text {
    color: #065f46;
    font-weight: 500;
  }

  .hint-dot {
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: #ff7a2e;
    flex-shrink: 0;
  }

  .voice-hint-badge.listening-hint .hint-dot {
    background: #3b82f6;
    animation: blink 0.6s infinite alternate;
  }

  .hint-text {
    font-size: 9.5px;
    color: #78716c;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  @keyframes blink {
    0% { opacity: 0.3; }
    100% { opacity: 1; }
  }

  .assistant-bar {
    width: 100%;
    max-width: 330px;
    display: flex;
    gap: 4px;
    align-items: center;
    justify-content: center;
    margin: 0;
    padding: 1px 0;
    overflow-x: auto;
    scrollbar-width: none;
    -ms-overflow-style: none;
    flex-shrink: 0;
  }

  .assistant-bar::-webkit-scrollbar {
    display: none;
  }

  .assist-pill {
    border: 1px solid rgba(0, 0, 0, 0.08);
    background: rgba(255, 255, 255, 0.92);
    backdrop-filter: blur(8px);
    border-radius: 999px;
    padding: 3px 6.5px;
    font-size: 10px;
    font-weight: 600;
    color: #44403c;
    cursor: pointer;
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.04);
    transition: all 0.15s ease;
    white-space: nowrap;
    flex-shrink: 0;
  }

  .assist-pill:hover {
    background: #ffffff;
    border-color: #ff7a2e;
    color: #ea580c;
    transform: translateY(-1px);
  }

  .assist-pill.highlight {
    background: #fff0e6;
    border-color: #ffbd9b;
    color: #ea580c;
  }

  .action-dock {
    width: 100%;
    max-width: 330px;
    display: flex;
    gap: 6px;
    align-items: center;
    justify-content: center;
    margin: 0;
    flex-shrink: 0;
  }

  .dock-btn {
    border: 1px solid rgba(0, 0, 0, 0.07);
    background: rgba(255, 255, 255, 0.92);
    backdrop-filter: blur(10px);
    padding: 5px 12px;
    border-radius: 999px;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    cursor: pointer;
    box-shadow: 0 2px 6px rgba(0, 0, 0, 0.05);
    transition: all 0.15s ease;
    font-size: 11px;
    font-weight: 600;
    color: #44403c;
    flex-shrink: 0;
  }

  .dock-btn:hover {
    background: #ffffff;
    transform: translateY(-1px);
    box-shadow: 0 4px 10px rgba(0, 0, 0, 0.08);
  }

  .dock-btn:active {
    transform: translateY(0);
  }

  .btn-icon {
    font-size: 12px;
  }

  .active-mic {
    background: #ff7a2e !important;
    color: #ffffff !important;
    border-color: #ea580c !important;
    box-shadow: 0 4px 14px rgba(255, 122, 46, 0.4) !important;
  }

  .awake-mic {
    background: linear-gradient(135deg, rgba(236, 253, 245, 0.95), rgba(209, 250, 229, 0.95)) !important;
    border-color: rgba(16, 185, 129, 0.6) !important;
    color: #065f46 !important;
    box-shadow: 0 2px 8px rgba(16, 185, 129, 0.25) !important;
  }

  .mic-off {
    background: rgba(245, 245, 244, 0.85) !important;
    color: #a8a29e !important;
  }

  .ui-toggle-on {
    background: #fff0e6 !important;
    border-color: #ffbd9b !important;
  }

  .compact-caption {
    max-width: 290px;
    background: rgba(255, 255, 255, 0.92);
    backdrop-filter: blur(10px);
    border: 1px solid rgba(0, 0, 0, 0.08);
    border-radius: 14px;
    padding: 6px 12px;
    margin-bottom: 8px;
    font-size: 11.5px;
    line-height: 1.35;
    color: #292524;
    text-align: center;
    box-shadow: 0 4px 14px rgba(0, 0, 0, 0.08);
  }
</style>
