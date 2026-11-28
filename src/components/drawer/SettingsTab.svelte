<script lang="ts">
  import { createEventDispatcher, onMount } from 'svelte';
  import AvatarPicker from '../AvatarPicker.svelte';
  import { profileStore, type SttEngine } from '../../lib/profile';
  import { isWindowsPlatform } from '../../lib/speechRecognition';
  import {
    speakText,
    companionVoiceName,
    COMPANION_VOICE_OPTIONS,
  } from '../../lib/audio';
  import {
    checkLMStudioStatus,
    pingLMStudioInference,
    safeUserName,
  } from '../../lib/lmStudio';
  import { clipboardStore, analyzeClipboardWithAI } from '../../lib/clipboard';
  import {
    soundFxStore,
    playPokeSound,
    playPetSound,
    playFeedSound,
    playLevelUpSound,
    playFocusStartSound,
    playWaterSound,
    playKnockSound,
  } from '../../lib/soundFx';
  import { activeAppStore } from '../../lib/osContext';

  export let isFullscreenHeight = false;
  const dispatch = createEventDispatcher();

  // Voice settings
  let voiceOptions = COMPANION_VOICE_OPTIONS;
  let selectedVoice = $companionVoiceName || 'Ana';

  // Model Brain settings
  let editModelMode: 'local' | 'api' = $profileStore.modelMode || 'local';
  let editLocalUrl = $profileStore.localUrl || 'http://localhost:1234/v1';
  let editLocalModel = $profileStore.localModel || 'lfm3-audio-2b';
  let editApiPreset: 'openai' | 'groq' | 'openrouter' | 'custom' = $profileStore.apiPreset || 'openai';
  let editApiBaseUrl = $profileStore.apiBaseUrl || 'https://api.openai.com/v1';
  let editApiKey = $profileStore.apiKey || '';
  let lastSyncedApiKey = editApiKey;
  let editApiModel = $profileStore.apiModel || 'gpt-4o-mini';
  let showApiKey = false;

  // Web settings
  let editWebSearchEnabled = $profileStore.webSearchEnabled !== false;
  let editDefaultSearchEngine: 'auto' | 'news' | 'wikipedia' | 'bing' =
    ($profileStore.defaultSearchEngine as any) || 'auto';
  let editTavilyApiKey = $profileStore.tavilyApiKey || '';
  let lastSyncedTavilyKey = editTavilyApiKey;
  let showTavilyKey = false;

  // Profile & Reminders
  let editPetName = $profileStore.petName;
  let editUserName = $profileStore.userName;
  let editUserCity = $profileStore.userCity || '';
  let waterInterval = $profileStore.waterReminderMinutes;
  let stretchInterval = $profileStore.stretchReminderMinutes;
  let remindersToggle = $profileStore.remindersEnabled;
  let editWakeWordEnabled = $profileStore.wakeWordEnabled ?? true;
  let editWakeWordTimeout = $profileStore.wakeWordTimeoutSeconds ?? 10;
  let editSttEngine: SttEngine = $profileStore.sttEngine || 'auto';

  $: if ($profileStore.apiKey !== lastSyncedApiKey) {
    if (editApiKey === lastSyncedApiKey) {
      editApiKey = $profileStore.apiKey || '';
    }
    lastSyncedApiKey = $profileStore.apiKey || '';
  }

  $: if ($profileStore.tavilyApiKey !== lastSyncedTavilyKey) {
    if (editTavilyApiKey === lastSyncedTavilyKey) {
      editTavilyApiKey = $profileStore.tavilyApiKey || '';
    }
    lastSyncedTavilyKey = $profileStore.tavilyApiKey || '';
  }

  // Diagnostic & Voice Server state
  let lmStudioStatus: 'checking' | 'connected' | 'disconnected' = 'checking';
  let lmStudioModel = editModelMode === 'api' ? editApiModel : editLocalModel;
  let detectedLocalModels: string[] = [];
  let lmStudioPingResult = '';
  let isPinging = false;

  let voiceServerStatus: {
    running: boolean;
    healthy: boolean;
    managed: boolean;
    port: number;
    mode: string;
    detail: string;
  } | null = null;
  let isRestartingServer = false;

  // Clipboard Copilot state
  let isClipboardAnalyzing = false;
  let clipboardAiResult = '';
  let clipboardActionTitle = '';

  async function refreshVoiceServerStatus() {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      voiceServerStatus = await invoke('get_voice_server_status');
    } catch {
      voiceServerStatus = null;
    }
  }

  async function handleRestartVoiceServer() {
    if (isRestartingServer) return;
    isRestartingServer = true;
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      voiceServerStatus = await invoke('restart_voice_server');
      setTimeout(refreshVoiceServerStatus, 1500);
    } catch (err) {
      console.warn('Failed to restart voice server:', err);
    } finally {
      isRestartingServer = false;
    }
  }

  function applyApiPreset(preset: 'openai' | 'groq' | 'openrouter' | 'custom') {
    editApiPreset = preset;
    if (preset === 'openai') {
      editApiBaseUrl = 'https://api.openai.com/v1';
      editApiModel = 'gpt-4o-mini';
    } else if (preset === 'groq') {
      editApiBaseUrl = 'https://api.groq.com/openai/v1';
      editApiModel = 'llama-3.3-70b-versatile';
    } else if (preset === 'openrouter') {
      editApiBaseUrl = 'https://openrouter.ai/api/v1';
      editApiModel = 'meta-llama/llama-3.3-70b-instruct';
    }
  }

  async function checkLMStudioConnection() {
    lmStudioStatus = 'checking';
    const res = await checkLMStudioStatus({
      mode: editModelMode,
      baseUrl: editModelMode === 'api' ? editApiBaseUrl : editLocalUrl,
      apiKey: editApiKey,
      model: editModelMode === 'api' ? editApiModel : editLocalModel,
    });
    if (editModelMode === 'local') {
      detectedLocalModels = res.models || [];
    }
    if (res.connected) {
      lmStudioStatus = 'connected';
      lmStudioModel = res.model || (editModelMode === 'api' ? editApiModel : editLocalModel);
    } else {
      lmStudioStatus = 'disconnected';
    }
  }

  async function pingLMStudio() {
    isPinging = true;
    const targetModel = editModelMode === 'api' ? editApiModel : editLocalModel;
    lmStudioPingResult = `Querying ${editModelMode === 'api' ? '3rd Party API' : 'Local Model'} (${targetModel})...`;
    const res = await pingLMStudioInference(
      $profileStore.petName,
      $profileStore.userName,
      targetModel,
      {
        mode: editModelMode,
        baseUrl: editModelMode === 'api' ? editApiBaseUrl : editLocalUrl,
        apiKey: editModelMode === 'api' ? editApiKey : '',
        model: targetModel,
      }
    );
    if (res.ok) {
      lmStudioStatus = 'connected';
      lmStudioModel = res.model;
      lmStudioPingResult = `⚡ Inferred in ${res.elapsedSec}s via ${res.model}:\n"${res.reply}"`;
      speakText(res.reply);
    } else {
      lmStudioStatus = 'disconnected';
      lmStudioPingResult = `❌ Could not reach model (${res.error || 'offline'}). Verify endpoint URL, API key, and network.`;
    }
    isPinging = false;
  }

  async function handleClipboardAction(mode: 'explain' | 'fix' | 'summarize') {
    if (isClipboardAnalyzing) return;
    isClipboardAnalyzing = true;
    clipboardAiResult = 'Analyzing clipboard with AI... ⏳';
    try {
      const res = await analyzeClipboardWithAI(mode);
      clipboardAiResult = res.text;
      clipboardActionTitle = res.actionDescription;
      speakText(res.text.substring(0, 150));
    } catch (err: any) {
      clipboardAiResult = `Error: ${err?.message || String(err)}`;
    } finally {
      isClipboardAnalyzing = false;
    }
  }

  function handleVoiceChange() {
    companionVoiceName.set(selectedVoice);
  }

  function handleTestVoice() {
    companionVoiceName.set(selectedVoice);
    const targetUser = safeUserName($profileStore.userName, $profileStore.petName);
    speakText(`Hi ${targetUser}! I'm ${$profileStore.petName}, using the ${selectedVoice} companion voice!`);
  }

  function handleSaveSettings() {
    companionVoiceName.set(selectedVoice);
    profileStore.updateProfile({
      petName: editPetName.trim() || 'Mochi',
      userName: editUserName.trim() || 'Friend',
      avatar: $profileStore.avatar,
      userCity: editUserCity.trim(),
      waterReminderMinutes: Number(waterInterval) || 45,
      stretchReminderMinutes: Number(stretchInterval) || 60,
      remindersEnabled: remindersToggle,
      modelMode: editModelMode,
      localUrl: editLocalUrl.trim() || 'http://localhost:1234/v1',
      localModel: editLocalModel.trim() || 'lfm3-audio-2b',
      apiPreset: editApiPreset,
      apiBaseUrl: editApiBaseUrl.trim() || 'https://api.openai.com/v1',
      apiKey: editApiKey.trim(),
      apiModel: editApiModel.trim() || 'gpt-4o-mini',
      webSearchEnabled: editWebSearchEnabled,
      defaultSearchEngine: editDefaultSearchEngine,
      tavilyApiKey: editTavilyApiKey.trim(),
      wakeWordEnabled: editWakeWordEnabled,
      wakeWordTimeoutSeconds: Number(editWakeWordTimeout) || 10,
      sttEngine: editSttEngine,
    });
    dispatch('close');
  }

  onMount(() => {
    if (!voiceOptions.some((v) => v.id === selectedVoice)) {
      selectedVoice = 'Ana';
      companionVoiceName.set('Ana');
    }
    checkLMStudioConnection();
    refreshVoiceServerStatus();
  });
</script>

<div class="tab-pane settings-pane">
  <div class="setting-group">
    <span class="setting-label">Companion Character</span>
    <AvatarPicker />
  </div>

  <div class="setting-group">
    <span class="setting-label">Display & Screen Height</span>
    <div class="display-mode-card">
      <div>
        <div class="display-mode-title">Full Screen Height</div>
        <div class="display-mode-desc">Expands window to screen height (Cmd+F / Ctrl+F)</div>
      </div>
      <button
        type="button"
        class="btn-sm"
        class:primary={isFullscreenHeight}
        on:click={() => dispatch('toggleFullscreenHeight')}
      >
        {isFullscreenHeight ? '🗗 Standard' : '⛶ Full Height'}
      </button>
    </div>
  </div>

  <div class="setting-group">
    <label for="companionNameInput" class="setting-label">Companion Name</label>
    <input id="companionNameInput" type="text" bind:value={editPetName} class="setting-input" />
  </div>

  <div class="setting-group">
    <label for="userNameInput" class="setting-label">Your Name</label>
    <input id="userNameInput" type="text" bind:value={editUserName} class="setting-input" />
  </div>

  <div class="setting-group">
    <label for="userCityInput" class="setting-label">Your City (for Weather & Morning Briefing)</label>
    <input
      id="userCityInput"
      type="text"
      bind:value={editUserCity}
      placeholder="e.g. Jakarta, Bogor, Tokyo, San Francisco"
      class="setting-input"
    />
  </div>

  <div class="setting-group">
    <label for="companionVoiceSelect" class="setting-label">Companion Neural Voice</label>
    <div style="display: flex; gap: 8px; align-items: center;">
      <select
        id="companionVoiceSelect"
        bind:value={selectedVoice}
        on:change={handleVoiceChange}
        class="setting-input"
        style="flex: 1;"
      >
        {#each voiceOptions as vOpt}
          <option value={vOpt.id}>{vOpt.label}</option>
        {/each}
      </select>
      <button type="button" class="btn-sm" on:click={handleTestVoice} title="Audition voice">
        🔊 Test
      </button>
    </div>
    <span style="font-size: 11px; color: #777; margin-top: 3px;">
      Neural TTS engine • Distinct cute companion voices with pitch & prosody tuning.
    </span>
  </div>

  <div class="setting-group lm-status-card">
    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
      <span class="setting-label" style="margin: 0; font-weight: 700;">🎙️ Voice & Wake-Word Gate</span>
      <span class="status-badge" class:online={editWakeWordEnabled} class:offline={!editWakeWordEnabled}>
        {editWakeWordEnabled ? '🟢 Wake-Word Active' : '⚪ Open Mic (Always Listening)'}
      </span>
    </div>

    <div class="setting-toggle-row" style="margin-bottom: 8px;">
      <label for="wakeWordToggle" class="sub-label" style="margin: 0;">Require Wake Word ("Hey {editPetName || $profileStore.petName}")</label>
      <input id="wakeWordToggle" type="checkbox" bind:checked={editWakeWordEnabled} />
    </div>
    <span class="field-hint" style="margin-bottom: 10px; display: block;">
      When enabled, ignores background conversations, TV, and other voices until you address your companion by name.
    </span>

    {#if editWakeWordEnabled}
      <div class="sub-field" style="margin-bottom: 6px;">
        <label for="wakeWordTimeoutInput" class="sub-label">Active Conversation Window (Seconds)</label>
        <input
          id="wakeWordTimeoutInput"
          type="number"
          min="4"
          max="30"
          bind:value={editWakeWordTimeout}
          class="setting-input compact-input"
        />
        <span class="field-hint">
          After waking up or when your companion finishes speaking, stays awake for this long for natural follow-ups without repeating the wake word.
        </span>
      </div>
    {/if}

    <div style="margin-top: 8px; padding: 6px 8px; background: rgba(0,0,0,0.03); border-radius: 8px; font-size: 11px; color: #555;">
      🛡️ <strong>Noise Protection Active:</strong> Microphone Auto Gain Control (AGC) is disabled & Silero VAD sensitivity is tightened (0.65) to block distant background voices.
    </div>

    <div class="sub-field" style="margin-top: 8px;">
      <label for="sttEngineSelect" class="sub-label">Speech Recognition Engine (STT)</label>
      <select id="sttEngineSelect" bind:value={editSttEngine} class="setting-input compact-input">
        <option value="auto">
          Auto ({isWindowsPlatform() ? 'Local faster-whisper on Windows' : 'Apple Dictation + Whisper on macOS'})
        </option>
        <option value="whisper">Local faster-whisper (Recommended on Windows)</option>
        <option value="webspeech">Web Speech API (macOS Dictation)</option>
      </select>
      <span class="field-hint">
        Windows WebView2 lacks built-in Web Speech dictation, so Auto routes Windows speech through Silero VAD + faster-whisper.
      </span>
    </div>

    <div style="display: flex; justify-content: space-between; align-items: center; margin-top: 10px; padding-top: 8px; border-top: 1px dashed rgba(0,0,0,0.08);">
      <div style="font-size: 11px; color: #555;">
        <strong>Voice Server:</strong>
        {#if voiceServerStatus?.healthy}
          <span style="color: #059669; font-weight: 600;">🟢 Healthy ({voiceServerStatus.mode})</span>
        {:else if voiceServerStatus?.running}
          <span style="color: #d97706; font-weight: 600;">🟡 Starting...</span>
        {:else}
          <span style="color: #dc2626; font-weight: 600;">🔴 Offline</span>
        {/if}
      </div>
      <div style="display: flex; gap: 6px;">
        <button type="button" class="btn-sm" on:click={refreshVoiceServerStatus} title="Refresh voice server status">
          🔄
        </button>
        <button type="button" class="btn-sm" on:click={handleRestartVoiceServer} disabled={isRestartingServer}>
          {isRestartingServer ? 'Restarting...' : 'Restart Server'}
        </button>
      </div>
    </div>
  </div>

  <div class="setting-group lm-status-card">
    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
      <span class="setting-label" style="margin: 0; font-weight: 700;">🧠 Speech & LLM Brain Model</span>
      <span class="status-badge" class:online={lmStudioStatus === 'connected'} class:offline={lmStudioStatus === 'disconnected'}>
        {lmStudioStatus === 'connected' ? `🟢 Active (${lmStudioModel})` : '🔴 Offline / Unchecked'}
      </span>
    </div>

    <div class="mode-toggle-group">
      <button
        type="button"
        class="mode-toggle-btn"
        class:selected={editModelMode === 'local'}
        on:click={() => (editModelMode = 'local')}
      >
        🏠 Local Model (LM Studio / Ollama)
      </button>
      <button
        type="button"
        class="mode-toggle-btn"
        class:selected={editModelMode === 'api'}
        on:click={() => (editModelMode = 'api')}
      >
        ☁️ 3rd Party API (Cloud)
      </button>
    </div>

    {#if editModelMode === 'local'}
      <div class="model-fields-sub">
        <div class="sub-field">
          <label for="localUrlInput" class="sub-label">Local Endpoint Base URL</label>
          <input
            id="localUrlInput"
            type="text"
            bind:value={editLocalUrl}
            placeholder="http://localhost:1234/v1"
            class="setting-input compact-input"
          />
          <span class="field-hint">LM Studio: <code>http://localhost:1234/v1</code> • Ollama: <code>http://localhost:11434/v1</code></span>
        </div>

        <div class="sub-field">
          <label for="localModelInput" class="sub-label">Local Model ID</label>
          <input
            id="localModelInput"
            type="text"
            bind:value={editLocalModel}
            placeholder="lfm3-audio-2b"
            class="setting-input compact-input"
          />
          {#if detectedLocalModels.length > 0}
            <div class="preset-pill-row" style="margin-top: 4px;">
              <span class="sub-label" style="margin: 0; align-self: center;">Detected:</span>
              {#each detectedLocalModels as m}
                <button
                  type="button"
                  class="preset-pill"
                  class:active={editLocalModel === m}
                  on:click={() => (editLocalModel = m)}
                  title="Use model {m}"
                >
                  {m}
                </button>
              {/each}
            </div>
          {/if}
        </div>
      </div>
    {:else}
      <div class="model-fields-sub">
        <div class="preset-pill-row">
          <span class="sub-label" style="margin: 0; align-self: center;">Preset:</span>
          <button type="button" class="preset-pill" class:active={editApiPreset === 'openai'} on:click={() => applyApiPreset('openai')}>OpenAI</button>
          <button type="button" class="preset-pill" class:active={editApiPreset === 'groq'} on:click={() => applyApiPreset('groq')}>⚡ Groq</button>
          <button type="button" class="preset-pill" class:active={editApiPreset === 'openrouter'} on:click={() => applyApiPreset('openrouter')}>OpenRouter</button>
          <button type="button" class="preset-pill" class:active={editApiPreset === 'custom'} on:click={() => applyApiPreset('custom')}>Custom</button>
        </div>

        <div class="sub-field">
          <label for="apiBaseUrlInput" class="sub-label">API Base URL</label>
          <input
            id="apiBaseUrlInput"
            type="text"
            bind:value={editApiBaseUrl}
            placeholder="https://api.openai.com/v1"
            class="setting-input compact-input"
          />
        </div>

        <div class="sub-field">
          <label for="apiKeyInput" class="sub-label">API Key</label>
          <div style="display: flex; gap: 6px; align-items: center;">
            {#if showApiKey}
              <input id="apiKeyInput" type="text" bind:value={editApiKey} placeholder="sk-... or gsk_..." class="setting-input compact-input" style="flex: 1;" />
            {:else}
              <input id="apiKeyInput" type="password" bind:value={editApiKey} placeholder="sk-... or gsk_..." class="setting-input compact-input" style="flex: 1;" />
            {/if}
            <button type="button" class="btn-sm" on:click={() => (showApiKey = !showApiKey)} title={showApiKey ? 'Hide API key' : 'Show API key'}>
              {showApiKey ? '🙈' : '👁️'}
            </button>
          </div>
          <span class="field-hint">Stored securely in your OS Keychain / Credential Vault (never in plain-text localStorage).</span>
        </div>

        <div class="sub-field">
          <label for="apiModelInput" class="sub-label">Model Name / ID</label>
          <input
            id="apiModelInput"
            type="text"
            bind:value={editApiModel}
            placeholder="gpt-4o-mini or llama-3.3-70b-versatile"
            class="setting-input compact-input"
          />
        </div>
      </div>
    {/if}

    <div style="display: flex; gap: 8px; margin-top: 10px;">
      <button type="button" class="btn-sm primary" on:click={pingLMStudio} disabled={isPinging}>
        {isPinging ? 'Pinging Model...' : `⚡ Test ${editModelMode === 'api' ? 'API' : 'Local'} Inference`}
      </button>
      <button type="button" class="btn-sm" on:click={checkLMStudioConnection}>
        🔄 Check Status
      </button>
    </div>
    {#if lmStudioPingResult}
      <div class="ping-output-box">
        <pre>{lmStudioPingResult}</pre>
      </div>
    {/if}
  </div>

  <div class="setting-group lm-status-card">
    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
      <span class="setting-label" style="margin: 0; font-weight: 700;">🌐 Internet Access & Web Search</span>
      <span class="status-badge online">Active</span>
    </div>

    <div class="setting-toggle-row" style="margin-bottom: 8px;">
      <label for="webSearchToggle" class="sub-label" style="margin: 0;">Autonomous Web Search & Fetch</label>
      <input id="webSearchToggle" type="checkbox" bind:checked={editWebSearchEnabled} />
    </div>

    <div class="sub-field" style="margin-bottom: 6px;">
      <label for="searchEngineSelect" class="sub-label">Default Search Engine</label>
      <select id="searchEngineSelect" bind:value={editDefaultSearchEngine} class="setting-input compact-input">
        <option value="auto">Auto (Live News + Places + Wikipedia Full-Text)</option>
        <option value="news">Google News (Live Global & Local Headlines, Releases)</option>
        <option value="wikipedia">Wikipedia (Full-Text Knowledge Base)</option>
        <option value="bing">Bing Search (Web Scraper)</option>
      </select>
    </div>

    <div class="sub-field">
      <label for="tavilyKeyInput" class="sub-label">Optional Tavily API Key (For AI Agent Search)</label>
      <div style="display: flex; gap: 6px; align-items: center;">
        {#if showTavilyKey}
          <input id="tavilyKeyInput" type="text" bind:value={editTavilyApiKey} placeholder="tvly-... (optional)" class="setting-input compact-input" style="flex: 1;" />
        {:else}
          <input id="tavilyKeyInput" type="password" bind:value={editTavilyApiKey} placeholder="tvly-... (optional)" class="setting-input compact-input" style="flex: 1;" />
        {/if}
        <button type="button" class="btn-sm" on:click={() => (showTavilyKey = !showTavilyKey)} title={showTavilyKey ? 'Hide key' : 'Show key'}>
          {showTavilyKey ? '🙈' : '👁️'}
        </button>
      </div>
      <span class="field-hint">Leave blank to use built-in search engine without any API key.</span>
    </div>
  </div>

  <div class="setting-group">
    <label for="waterIntervalInput" class="setting-label">Water Reminder (Minutes)</label>
    <input id="waterIntervalInput" type="number" min="15" max="180" bind:value={waterInterval} class="setting-input" />
  </div>

  <div class="setting-group">
    <label for="stretchIntervalInput" class="setting-label">Stretch Reminder (Minutes)</label>
    <input id="stretchIntervalInput" type="number" min="15" max="180" bind:value={stretchInterval} class="setting-input" />
  </div>

  <div class="setting-toggle-row">
    <label for="remindersToggle" class="setting-label">Enable Reminders</label>
    <input id="remindersToggle" type="checkbox" bind:checked={remindersToggle} />
  </div>

  <div class="setting-group lm-status-card">
    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
      <span class="setting-label" style="margin: 0; font-weight: 700;">🔊 Sound FX & Foley</span>
      <span class="status-badge" class:online={$soundFxStore.enabled} class:offline={!$soundFxStore.enabled}>
        {$soundFxStore.enabled ? '🟢 Audio Active' : '⚪ Muted'}
      </span>
    </div>

    <div class="setting-toggle-row" style="margin-bottom: 8px;">
      <label for="sfxToggle" class="sub-label" style="margin: 0;">Play Cute Interaction Sounds</label>
      <input id="sfxToggle" type="checkbox" checked={$soundFxStore.enabled} on:change={() => soundFxStore.toggleEnabled()} />
    </div>

    {#if $soundFxStore.enabled}
      <div class="sub-field" style="margin-bottom: 8px;">
        <div style="display: flex; justify-content: space-between; align-items: center;">
          <label for="sfxVolumeSlider" class="sub-label">SFX Volume</label>
          <span style="font-size: 11px; font-weight: 700; color: #ff7aa8;">{Math.round($soundFxStore.volume * 100)}%</span>
        </div>
        <input
          id="sfxVolumeSlider"
          type="range"
          min="0"
          max="1"
          step="0.05"
          value={$soundFxStore.volume}
          on:input={(e) => soundFxStore.setVolume(parseFloat(e.currentTarget.value))}
          style="width: 100%; accent-color: #ff7aa8;"
        />
      </div>

      <div style="display: flex; gap: 4px; flex-wrap: wrap; margin-top: 6px;">
        <button type="button" class="btn-sm" on:click={playPokeSound}>👉 Poke</button>
        <button type="button" class="btn-sm" on:click={() => playPetSound($profileStore.avatar)}>❤️ Pet</button>
        <button type="button" class="btn-sm" on:click={playFeedSound}>🍙 Snack</button>
        <button type="button" class="btn-sm" on:click={playLevelUpSound}>🎺 Fanfare</button>
        <button type="button" class="btn-sm" on:click={playFocusStartSound}>🔔 Focus</button>
        <button type="button" class="btn-sm" on:click={playWaterSound}>💧 Water</button>
        <button type="button" class="btn-sm" on:click={playKnockSound}>🚪 Knock</button>
      </div>
    {/if}
  </div>

  <div class="setting-group lm-status-card">
    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
      <span class="setting-label" style="margin: 0; font-weight: 700;">🖥️ Active Desktop Context</span>
      <span class="status-badge online">
        {$activeAppStore.category.toUpperCase()}
      </span>
    </div>
    <p style="font-size: 12px; margin: 4px 0; color: #333;">
      Frontmost App: <strong>{$activeAppStore.appName}</strong>
    </p>
    {#if $activeAppStore.windowTitle}
      <p style="font-size: 11px; margin: 2px 0 6px; color: #666; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">
        Window: "{$activeAppStore.windowTitle}"
      </p>
    {/if}
    <div style="font-size: 10.5px; color: #888;">
      Mochi senses your active app to provide contextual assistance and gently alert you when distracted during focus sprints.
    </div>
  </div>

  <div class="setting-group lm-status-card">
    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
      <span class="setting-label" style="margin: 0; font-weight: 700;">📋 Clipboard Copilot</span>
      <button type="button" class="btn-sm" on:click={() => clipboardStore.refresh()} title="Refresh clipboard">
        🔄 Read
      </button>
    </div>
    {#if $clipboardStore.text}
      <div style="background: rgba(0,0,0,0.04); border-radius: 8px; padding: 6px 8px; margin-bottom: 8px; font-family: monospace; font-size: 11px; max-height: 55px; overflow-y: auto;">
        {$clipboardStore.snippet}
      </div>
      <div style="display: flex; gap: 6px; flex-wrap: wrap;">
        <button type="button" class="btn-sm" on:click={() => handleClipboardAction('explain')}>💡 Explain Code</button>
        <button type="button" class="btn-sm" on:click={() => handleClipboardAction('fix')}>🛠️ Fix Error</button>
        <button type="button" class="btn-sm" on:click={() => handleClipboardAction('summarize')}>📝 Summarize</button>
      </div>
      {#if clipboardAiResult}
        <div style="margin-top: 8px; padding: 8px; background: #fff5f8; border: 1px solid #ffd1e0; border-radius: 8px; font-size: 11.5px; color: #2d1820;">
          <div style="font-weight: 700; margin-bottom: 4px; color: #ff548e;">✨ {clipboardActionTitle}</div>
          <div style="white-space: pre-wrap;">{clipboardAiResult}</div>
        </div>
      {/if}
    {:else}
      <p style="font-size: 11.5px; color: #777; margin: 4px 0;">
        Copy code, text, or an error message, then click Read to inspect with AI!
      </p>
    {/if}
  </div>

  <div class="settings-actions">
    <button class="btn-save" on:click={handleSaveSettings}>Save Changes</button>
    <button class="btn-link" on:click={() => profileStore.resetOnboarding()}>
      Rerun Onboarding ✨
    </button>
  </div>
</div>
