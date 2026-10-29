<script lang="ts">
  import { onMount, onDestroy } from 'svelte';
  import PetCanvas from './PetCanvas.svelte';
  import AnimeGirlCanvas from './AnimeGirlCanvas.svelte';
  import OnboardingModal from './components/OnboardingModal.svelte';
  import AssistantDrawer from './components/AssistantDrawer.svelte';
  import MoodCheckinModal from './components/MoodCheckinModal.svelte';
  import { mood } from './lib/mood';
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

  let ws: WebSocket | null = null;
  let isListening = false;
  let micEnabled = true;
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
  let activeAssistantTab: 'notes' | 'tasks' | 'wellness' | 'ideate' | 'mood' | 'settings' = 'notes';
  let wellnessInterval: number | null = null;
  let voiceHint = 'Say "Hey Matcha", "Add task...", or type below!';
  let userChatText = '';
  let lastModelSource = 'LFM3 (lfm3-audio-2b)';

  function handleTextChatSubmit() {
    const text = userChatText.trim();
    if (!text) return;
    userChatText = '';
    // Typed input is never an acoustic echo: skip the echo guards entirely and
    // interrupt any ongoing speech so the user always gets an answer.
    if ($isSpeaking) {
      stopSpeech();
      audioPlayer.bargeIn(ws);
    }
    lastHandledTranscript = text;
    lastTranscriptTime = Date.now();
    voiceHint = `You: "${text}"`;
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
              // Strip any action tag completely from view & speech
              const raw = msg.text || '';
              const cleaned = fixSelfAddressing(
                raw.replace(/\[ACTION:[\s\S]*?\]/gi, '').trim(),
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
              e.data.replace(/\[ACTION:[\s\S]*?\]/gi, '').trim(),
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

    console.log('[App] Received clean user speech:', text);
    voiceHint = `Heard: "${text}"`;
    dispatchToBrain(text);
  }

  /** Route a clean user utterance to local intents, then to LFM3 (WS → HTTP fallback). */
  function dispatchToBrain(text: string) {
    statusText = `Thinking... 🍡`;
    mood.setExcited();

    // Check local intents first (e.g. water, tasks, mood)
    const localCheck = processAssistantIntent(text);
    if (localCheck.handled && localCheck.replyText) {
      if (localCheck.actionResult?.action === 'open_mood_checkin') showMoodCheckin = true;
      statusText = fixSelfAddressing(
        localCheck.replyText,
        $profileStore.petName,
        $profileStore.userName
      );
      speakCompanion(statusText);
      return;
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
      statusText = res.text;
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
        voiceHint = 'Listening... Speak your task, idea, or greeting!';
      },
      onSpeechEnd: (audio: Float32Array) => {
        isListening = false;
        voiceHint = 'Listening for speech...';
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
    executeAssistantAction('feed_pet');
    const reply = `Yum! ${$profileStore.petName} loved the snack! 🍙 (+affection)`;
    statusText = reply;
    speakCompanion(`Yum! Thank you for feeding me, ${$profileStore.userName}!`);
  }

  function handlePet() {
    executeAssistantAction('pet_companion');
    const reply = `Purrr! ${$profileStore.petName} loves you, ${$profileStore.userName}! ❤️`;
    statusText = reply;
    speakCompanion(`I love spending time with you, ${$profileStore.userName}!`);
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
      statusText = 'Voice listening paused. Tap 🎤 Talk to resume.';
      voiceHint = 'Mic off • type below to chat';
    } else {
      vadController?.start();
      speechRecognizer?.start();
      micEnabled = true;
      statusText = 'Microphone active • Speak to your companion!';
      voiceHint = 'Listening for speech...';
    }
  }

  function triggerMoodCheckin() {
    showMoodCheckin = true;
    const prompt = `How's today going, ${$profileStore.userName}? How do you feel as you wrap up work? 🌅`;
    statusText = prompt;
    speakCompanion(prompt);
  }

  function openAssistantTab(tab: 'notes' | 'tasks' | 'wellness' | 'ideate' | 'mood' | 'settings') {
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
    speechRecognizer?.stop();
    audioPlayer.stop();
    if (wellnessInterval) clearInterval(wellnessInterval);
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
    {#if $profileStore.avatar === 'anime'}
      <AnimeGirlCanvas
        mood={$mood}
        {isListening}
        isSpeaking={$isSpeaking}
        affection={$petStats.affection}
        hunger={$petStats.hunger}
        energy={$petStats.energy}
        name={$profileStore.petName}
        compact={uiHidden}
        on:pet={handlePet}
      />
    {:else}
      <PetCanvas
        mood={$mood}
        {isListening}
        isSpeaking={$isSpeaking}
        affection={$petStats.affection}
        hunger={$petStats.hunger}
        energy={$petStats.energy}
        on:pet={handlePet}
      />
    {/if}
  </section>

  <!-- Thought / Speech Bubble -->
  {#if !uiHidden}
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
  <div class="voice-hint-badge" class:listening-hint={isListening}>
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
  </div>

  <!-- Pet Action Bar -->
  <footer class="action-dock">
    <button
      class="dock-btn mic-btn"
      class:active-mic={micEnabled && isListening}
      class:mic-off={!micEnabled}
      on:click={toggleListening}
      title={micEnabled ? 'Mic is on — click to mute' : 'Mic is off — click to talk'}
    >
      <span class="btn-icon">{!micEnabled ? '🔇' : isListening ? '🎙️' : '🎤'}</span>
      <span class="btn-label">{!micEnabled ? 'Muted' : isListening ? 'Listening' : 'Talk'}</span>
    </button>

    <button class="dock-btn feed-btn" on:click={handleFeed} title="Feed snack to {$profileStore.petName}">
      <span class="btn-icon">🍙</span>
      <span class="btn-label">Feed</span>
    </button>

    <button class="dock-btn pet-btn" on:click={handlePet} title="Pet {$profileStore.petName}">
      <span class="btn-icon">❤️</span>
      <span class="btn-label">Pet</span>
    </button>

    <button class="dock-btn hide-btn" on:click={hideWindow} title="Hide to Tray">
      <span class="btn-icon">💤</span>
      <span class="btn-label">Hide</span>
    </button>
  </footer>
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
    height: 460px;
    overflow: hidden;
    background: transparent !important;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
    user-select: none;
    -webkit-user-select: none;
  }

  .mochi-app-root {
    width: 360px;
    height: 460px;
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: space-between;
    padding: 10px 14px 12px 14px;
    background: transparent;
    position: relative;
  }

  .top-nav {
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: space-between;
    z-index: 20;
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
    display: flex;
    align-items: center;
    justify-content: center;
    margin-top: 4px;
  }

  .speech-bubble {
    width: 90%;
    max-width: 300px;
    background: rgba(255, 255, 255, 0.94);
    backdrop-filter: blur(12px);
    border: 1px solid rgba(0, 0, 0, 0.07);
    border-radius: 16px;
    padding: 8px 12px;
    box-shadow: 0 4px 16px rgba(0, 0, 0, 0.08);
    margin-bottom: 4px;
    text-align: center;
    -webkit-app-region: no-drag;
    transition: transform 0.2s ease, border-color 0.2s ease;
  }

  .speech-bubble.speaking {
    border-color: #ff7a2e;
    box-shadow: 0 4px 20px rgba(255, 122, 46, 0.25);
    transform: scale(1.02);
  }

  .bubble-header-bar {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 3px;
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
    width: 90%;
    max-width: 300px;
    display: flex;
    gap: 4px;
    align-items: center;
    background: rgba(255, 255, 255, 0.95);
    border: 1px solid rgba(0, 0, 0, 0.09);
    border-radius: 999px;
    padding: 2px 4px 2px 10px;
    margin-bottom: 4px;
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.05);
    -webkit-app-region: no-drag;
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
    font-size: 12px;
    line-height: 1.35;
    color: #292524;
    font-weight: 500;
  }

  .voice-hint-badge {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    background: rgba(255, 255, 255, 0.85);
    backdrop-filter: blur(8px);
    border: 1px solid rgba(0, 0, 0, 0.06);
    border-radius: 999px;
    padding: 2px 10px;
    margin-bottom: 6px;
    max-width: 290px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    -webkit-app-region: no-drag;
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
    font-size: 10px;
    color: #78716c;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  @keyframes blink {
    0% { opacity: 0.3; }
    100% { opacity: 1; }
  }

  .assistant-bar {
    display: flex;
    gap: 4px;
    margin-bottom: 8px;
    -webkit-app-region: no-drag;
    z-index: 10;
    overflow-x: auto;
  }

  .assist-pill {
    border: 1px solid rgba(0, 0, 0, 0.08);
    background: rgba(255, 255, 255, 0.9);
    backdrop-filter: blur(8px);
    border-radius: 999px;
    padding: 3px 8px;
    font-size: 10.5px;
    font-weight: 600;
    color: #44403c;
    cursor: pointer;
    box-shadow: 0 2px 6px rgba(0, 0, 0, 0.04);
    transition: all 0.15s ease;
    white-space: nowrap;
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
    display: flex;
    gap: 6px;
    -webkit-app-region: no-drag;
    z-index: 10;
  }

  .dock-btn {
    border: 1px solid rgba(0, 0, 0, 0.07);
    background: rgba(255, 255, 255, 0.9);
    backdrop-filter: blur(10px);
    padding: 5px 11px;
    border-radius: 999px;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    cursor: pointer;
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.06);
    transition: all 0.15s ease;
    font-size: 11px;
    font-weight: 600;
    color: #44403c;
  }

  .dock-btn:hover {
    background: #ffffff;
    transform: translateY(-2px);
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.1);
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

  .mic-off {
    background: rgba(245, 245, 244, 0.85) !important;
    color: #a8a29e !important;
  }

  .ui-toggle-on {
    background: #fff0e6 !important;
    border-color: #ffbd9b !important;
  }

  .compact-caption {
    max-width: 280px;
    background: rgba(255, 255, 255, 0.92);
    backdrop-filter: blur(10px);
    border: 1px solid rgba(0, 0, 0, 0.08);
    border-radius: 14px;
    padding: 6px 12px;
    margin-bottom: 6px;
    font-size: 11.5px;
    line-height: 1.35;
    color: #292524;
    text-align: center;
    box-shadow: 0 4px 14px rgba(0, 0, 0, 0.08);
  }
</style>
