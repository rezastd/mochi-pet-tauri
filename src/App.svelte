<script lang="ts">
  import { onMount, onDestroy } from 'svelte';
  import PetCanvas from './PetCanvas.svelte';
  import AnimeGirlCanvas from './AnimeGirlCanvas.svelte';
  import Vrm3DCanvas from './Vrm3DCanvas.svelte';
  import type { Gesture } from './lib/vrm/animator';
  import OnboardingModal from './components/OnboardingModal.svelte';
  import AssistantDrawer from './components/AssistantDrawer.svelte';
  import MoodCheckinModal from './components/MoodCheckinModal.svelte';
  import { mood } from './lib/mood';
  import { get } from 'svelte/store';
  import { feedReaction, petReaction } from './lib/reactions';
  import { profileStore } from './lib/profile';
  import {
    wellnessStore,
    processAssistantIntent,
    executeAssistantAction,
  } from './lib/assistant';
  import { createVAD, type VADController } from './lib/vad';
  import { createSpeechRecognizer } from './lib/speechRecognition';
  import { audioPlayer, isSpeaking, speakText, stopSpeech, companionVoiceName } from './lib/audio';
  import {
    fixSelfAddressing,
    safeUserName,
    queryLMStudioBackend,
    checkLMStudioStatus,
  } from './lib/lmStudio';
  import {
    searchAndSynthesizeAnswer,
    fetchAndSummarizePage,
  } from './lib/webSearch';
  import { AutonomousCompanion } from './lib/autonomousCompanion';
  import { evaluateWakeWord } from './lib/wakeWord';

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
  let statusText = '';
  let isConnected = false;
  let vadController: VADController | null = null;
  let speechRecognizer: any = null;
  let idleSeconds = 0;
  let showStats = false;
  let showAssistantDrawer = false;
  let showMoodCheckin = false;
  let activeAssistantTab: 'notes' | 'tasks' | 'wellness' | 'ideate' | 'web' | 'mood' | 'settings' = 'notes';
  let wellnessInterval: number | null = null;
  let voiceHint = `Say "Hey ${$profileStore?.petName || 'Matcha'}" or type below!`;
  let userChatText = '';
  let lastModelSource = 'LFM3 (lfm3-audio-2b)';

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

  function resetAwakeTimer() {
    if (awakeTimer) {
      clearTimeout(awakeTimer);
      awakeTimer = null;
    }
    const timeoutSec = $profileStore.wakeWordTimeoutSeconds || 10;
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
    voiceHint = `Say "Hey ${$profileStore.petName}" or type below!`;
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

  function handleTextChatSubmit() {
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
  let lastCompanionSpokeTime = 0;
  let recentMochiUtterances: string[] = [];
  let lastHandledTranscript = '';
  let lastTranscriptTime = 0;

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

  $: {
    isCompanionSpeaking = $isSpeaking;
    if ($isSpeaking) {
      lastCompanionSpokeTime = Date.now();
      speechRecognizer?.setMuted(true);
    } else {
      lastCompanionSpokeTime = Date.now();
      // Keep recognizer muted for 1.3s after speech to let speaker echo and room reverberation fade
      setTimeout(() => {
        if (!$isSpeaking) {
          speechRecognizer?.setMuted(false);
        }
      }, 1300);
      // Give user the full active conversation window to respond after companion finishes speaking
      if (isAwake && $profileStore.wakeWordEnabled) {
        resetAwakeTimer();
      }
    }
  }

  function recordMochiUtterance(text: string) {
    lastCompanionSpokeTime = Date.now();
    const clean = text.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').trim();
    if (clean) {
      recentMochiUtterances.push(clean);
      if (recentMochiUtterances.length > 10) recentMochiUtterances.shift();
    }
  }

  function isEchoOfMochi(transcript: string): boolean {
    const cleanUser = transcript.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').trim();
    if (!cleanUser) return true;

    const userWords = cleanUser.split(/\s+/).filter(Boolean);
    if (userWords.length === 0) return true;

    for (const mochiUtterance of recentMochiUtterances) {
      if (mochiUtterance.includes(cleanUser) || cleanUser.includes(mochiUtterance)) {
        return true;
      }
      const mochiWords = new Set(mochiUtterance.split(/\s+/).filter(Boolean));
      let matchCount = 0;
      for (const w of userWords) {
        if (mochiWords.has(w)) matchCount++;
      }
      const overlap = matchCount / Math.max(userWords.length, 1);
      if (overlap >= 0.6) {
        return true;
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
    try {
      ws = new WebSocket(LFM3_WS_URL);
      ws.binaryType = 'arraybuffer';

      ws.onopen = () => {
        isConnected = true;
        const targetUser = safeUserName($profileStore.userName, $profileStore.petName);
        if (!statusText) {
          statusText = `${$profileStore.petName} is listening! Powered by ${$profileStore.modelMode === 'api' ? $profileStore.apiModel : $profileStore.localModel}, ${targetUser}! 🍡`;
        }
        ws?.send(
          JSON.stringify({
            type: 'handshake',
            pet_name: $profileStore.petName,
            user_name: targetUser,
            model_config: getActiveModelConfig(),
          })
        );
      };

      ws.onmessage = (e) => {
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
              // Server-side Whisper transcription of VAD audio. Skip it if the
              // browser's Web Speech recognizer already delivered this utterance.
              const webSpeechAt = speechRecognizer?.lastResultAt?.() || 0;
              if (Date.now() - webSpeechAt > 4000 && msg.text) {
                handleSpeechTranscript(msg.text);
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

      ws.onclose = () => {
        setTimeout(() => {
          connectLFM3();
        }, 4000);
      };

      ws.onerror = () => {};
    } catch (e) {
      console.warn('WebSocket error:', e);
    }
  }

  function handleSpeechTranscript(transcript: string) {
    const text = transcript.trim();
    if (!text) return;

    const now = Date.now();

    // 1. Drop if companion is speaking
    if (isCompanionSpeaking || $isSpeaking) {
      console.log('[EchoGuard] Dropped transcript while companion is speaking:', text);
      return;
    }

    // 2. Drop if within reverberation cooldown window
    if (now - lastCompanionSpokeTime < 1300) {
      console.log('[EchoGuard] Dropped transcript during reverberation cooldown:', text);
      return;
    }

    // 3. Drop if transcript is an echo of something Mochi just said
    if (isEchoOfMochi(text)) {
      console.log('[EchoGuard] Dropped transcript matching recent Mochi speech:', text);
      return;
    }

    // 4. Drop rapid identical duplicates within 2.5 seconds
    if (text.toLowerCase() === lastHandledTranscript.toLowerCase() && now - lastTranscriptTime < 2500) {
      console.log('[EchoGuard] Dropped rapid duplicate transcript:', text);
      return;
    }

    lastHandledTranscript = text;
    lastTranscriptTime = now;

    // --- WAKE-WORD & CONVERSATIONAL TURN GATE ---
    const wake = evaluateWakeWord(text, $profileStore.petName);

    // Case A: User explicitly asked to sleep / dismiss ("go to sleep", "never mind", "bye")
    if (wake.isDismissal) {
      if (isAwake || !$profileStore.wakeWordEnabled) {
        console.log('[WakeWord] User dismissed conversation:', text);
        putToSleep(true);
        return;
      }
    }

    // If wake-word enforcement is enabled:
    if ($profileStore.wakeWordEnabled) {
      if (!isAwake) {
        // Companion is resting: MUST contain the pet's name or wake phrase
        if (!wake.hasWakeWord) {
          console.log('[WakeWord] Ignored background speech (wake word not detected):', text);
          voiceHint = `Heard: "${text.slice(0, 24)}..." • (Say "Hey ${$profileStore.petName}" first)`;
          return;
        }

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

    // Check local intents first (e.g. water, tasks, mood, web search, web fetch)
    const localCheck = processAssistantIntent(text);
    if (localCheck.handled) {
      if (localCheck.actionResult?.action === 'open_mood_checkin') {
        showMoodCheckin = true;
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
        if (act === 'web_fetch') {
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
      onTranscript: handleSpeechTranscript,
      // `isListening` is driven by VAD (actual speech activity), not by the recognizer being armed
      onListeningChange: () => {},
    });
    speechRecognizer?.start();

    // 2. VAD Controller for sound activity & barge-in
    vadController = createVAD({
      positiveSpeechThreshold: 0.65,
      negativeSpeechThreshold: 0.40,
      minSpeechFrames: 5,
      onSpeechStart: () => {
        // If companion is speaking when user speaks, trigger barge-in
        if (isCompanionSpeaking || $isSpeaking) {
          console.log('[BargeIn] User spoke while pet was speaking, halting speech.');
          window.speechSynthesis.cancel();
          audioPlayer.bargeIn(ws);
          isSpeaking.set(false);
          lastCompanionSpokeTime = Date.now();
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
          voiceHint = `Say "Hey ${$profileStore.petName}" or type below!`;
        }
        // Suppress VAD audio if it occurred during/right after pet speaking (room echo suppression)
        if (isCompanionSpeaking || (Date.now() - lastCompanionSpokeTime < 1200)) {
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
    executeAssistantAction('pet_companion');
    if (fromDock) petSignal += 1;
    statusText = reaction.status;
    speakCompanion(reaction.speech);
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

  function openAssistantTab(tab: 'notes' | 'tasks' | 'wellness' | 'ideate' | 'web' | 'mood' | 'settings') {
    activeAssistantTab = tab;
    showAssistantDrawer = true;
    showStats = false;
  }

  function handleOnboardingCompleted() {
    const greeting = `Welcome, ${$profileStore.userName}! I'm ${$profileStore.petName}, your LFM3 desktop assistant! 🍡`;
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
    autonomousCompanion.start();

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
  });

  onDestroy(() => {
    mood.stopDecay();
    vadController?.destroy();
    autonomousCompanion?.destroy();
    speechRecognizer?.stop();
    audioPlayer.stop();
    if (awakeTimer) clearTimeout(awakeTimer);
    if (wellnessInterval) clearInterval(wellnessInterval);
    if (danceTimer) clearTimeout(danceTimer);
    if (headOnPalmTimer) clearTimeout(headOnPalmTimer);
    if (ws) ws.close();
  });

  $: petStats = mood.stats;
</script>

<main class="mochi-app-root" class:ui-hidden={uiHidden}>
  <!-- First-time Onboarding Modal -->
  {#if !$profileStore.onboardingCompleted}
    <OnboardingModal on:completed={handleOnboardingCompleted} />
  {/if}

  <!-- End-of-Work Mood Check-in Modal -->
  {#if showMoodCheckin}
    <MoodCheckinModal on:close={() => (showMoodCheckin = false)} />
  {/if}

  <!-- Top bar with status pill & shortcuts -->
  <header class="top-nav">
    <div class="connection-pill" title={isConnected ? 'Connected to LFM3-Audio-2B via LM Studio' : 'Local LM Studio / Voice Mode'}>
      <span class="status-indicator" class:online={isConnected}></span>
      <span class="indicator-text">{$profileStore.petName}</span>
      <span class="badge-role">LFM3</span>
    </div>

    <div class="top-actions">
      <button
        class="icon-btn"
        class:ui-toggle-on={uiHidden}
        on:click={() => (uiHidden = !uiHidden)}
        title={uiHidden ? 'Show chat & controls' : 'Hide chat & controls (companion only)'}
      >
        {uiHidden ? '👁️' : '🙈'}
      </button>
      <button class="icon-btn wrapup-icon-btn" on:click={triggerMoodCheckin} title="End-of-Work Mood Check-in 🌅">
        🌅
      </button>
      <button class="icon-btn" on:click={() => (showStats = !showStats)} title="Companion Stats">
        📊
      </button>
      <button class="icon-btn" on:click={() => openAssistantTab('settings')} title="Settings & Voice">
        ⚙️
      </button>
      <button class="icon-btn" on:click={hideWindow} title="Minimize to Tray (Cmd+Shift+P to summon)">
        ✕
      </button>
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
    <AssistantDrawer bind:activeTab={activeAssistantTab} on:close={() => (showAssistantDrawer = false)} />
  {/if}

  <!-- Main Interactive Pet Character -->
  <section class="canvas-section">
    {#if $profileStore.avatar === 'vrm'}
      <Vrm3DCanvas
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
        {petSignal}
        {feedSignal}
        {gestureCmd}
        on:pet={(e) => handlePet(e.detail?.zone ?? 'head', false)}
      />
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
        {petSignal}
        {feedSignal}
        on:pet={() => handlePet('head', false)}
      />
    {:else}
      <PetCanvas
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
      <p class="bubble-text">{statusText || `${$profileStore.petName} is listening with LFM3... 🍡`}</p>
    </div>

    <!-- Quick Chat / Command Bar to talk to LFM3 directly -->
    <form class="quick-chat-container" on:submit|preventDefault={handleTextChatSubmit}>
      <input
        type="text"
        class="quick-chat-input"
        bind:value={userChatText}
        placeholder="Type or speak to {$profileStore.petName}..."
      />
      <button type="submit" class="quick-chat-send" title="Send to LFM3">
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
    width: 360px;
    height: 520px;
    overflow: hidden;
    background: transparent !important;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
    user-select: none;
    -webkit-user-select: none;
  }

  .mochi-app-root {
    width: 360px;
    height: 520px;
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: space-between;
    padding: 8px 12px 10px 12px;
    background: transparent;
    position: relative;
    overflow: hidden;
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

  .connection-pill {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    background: rgba(255, 255, 255, 0.88);
    backdrop-filter: blur(10px);
    border: 1px solid rgba(0, 0, 0, 0.08);
    border-radius: 999px;
    padding: 3px 9px;
    box-shadow: 0 2px 6px rgba(0, 0, 0, 0.04);
    cursor: grab;
    -webkit-app-region: drag;
  }

  .status-indicator {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: #eab308;
  }

  .status-indicator.online {
    background: #10b981;
    box-shadow: 0 0 6px rgba(16, 185, 129, 0.6);
  }

  .indicator-text {
    font-size: 11px;
    font-weight: 700;
    color: #44403c;
  }

  .badge-role {
    font-size: 9.5px;
    color: #ff7a2e;
    font-weight: 600;
    background: #fff0e6;
    padding: 1px 5px;
    border-radius: 999px;
  }

  .top-actions {
    display: flex;
    gap: 4px;
  }

  .icon-btn {
    width: 24px;
    height: 24px;
    border-radius: 50%;
    border: 1px solid rgba(0, 0, 0, 0.08);
    background: rgba(255, 255, 255, 0.85);
    backdrop-filter: blur(8px);
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 11px;
    color: #57534e;
    cursor: pointer;
    box-shadow: 0 2px 5px rgba(0, 0, 0, 0.05);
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
