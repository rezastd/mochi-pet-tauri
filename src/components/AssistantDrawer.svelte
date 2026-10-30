<script lang="ts">
  import { createEventDispatcher } from 'svelte';
  import {
    notesStore,
    tasksStore,
    wellnessStore,
  } from '../lib/assistant';
  import {
    moodTrackerStore,
    MOOD_CONFIG,
    type UserMoodRating,
  } from '../lib/moodTracker';
  import { profileStore } from '../lib/profile';
  import { mood } from '../lib/mood';
  import {
    speakText,
    companionVoiceName,
    COMPANION_VOICE_OPTIONS,
  } from '../lib/audio';
  import {
    checkLMStudioStatus,
    pingLMStudioInference,
    queryLMStudioBackend,
    safeUserName,
  } from '../lib/lmStudio';
  import {
    performWebSearch,
    performWebFetch,
    searchAndSynthesizeAnswer,
    fetchAndSummarizePage,
    type WebSearchResponse,
    type WebFetchResult,
  } from '../lib/webSearch';
  import { onMount } from 'svelte';
  import AvatarPicker from './AvatarPicker.svelte';
  import { focusStore } from '../lib/focus';
  import { gamificationStore, COSMETICS_CATALOG } from '../lib/gamification';
  import { memoryStore, type MemoryCategory } from '../lib/memory';
  import { clipboardStore, analyzeClipboardWithAI, readSystemClipboard } from '../lib/clipboard';
  import {
    soundFxStore,
    playPokeSound,
    playPetSound,
    playFeedSound,
    playLevelUpSound,
    playFocusStartSound,
    playWaterSound,
    playKnockSound,
  } from '../lib/soundFx';
  import { soundscapeStore, type SoundscapePreset } from '../lib/soundscape';
  import { activeAppStore } from '../lib/osContext';

  export let activeTab: 'notes' | 'tasks' | 'focus' | 'wardrobe' | 'wellness' | 'ideate' | 'web' | 'mood' | 'memory' | 'settings' = 'notes';
  export let isFullscreenHeight = false;

  let focusTaskInput = '';

  // Episodic Memory state
  let memorySearchQuery = '';
  let selectedMemoryCategory: MemoryCategory | 'all' = 'all';
  let newMemoryContent = '';
  let newMemoryCategory: MemoryCategory = 'fact';

  $: filteredMemories = $memoryStore.filter((m) => {
    const matchCat = selectedMemoryCategory === 'all' || m.category === selectedMemoryCategory;
    const matchQ =
      !memorySearchQuery.trim() ||
      m.content.toLowerCase().includes(memorySearchQuery.toLowerCase()) ||
      m.tags.some((t) => t.toLowerCase().includes(memorySearchQuery.toLowerCase()));
    return matchCat && matchQ;
  });

  function handleAddMemory() {
    if (!newMemoryContent.trim()) return;
    memoryStore.addMemory(newMemoryContent.trim(), newMemoryCategory, ['manual'], 4, 'manual');
    newMemoryContent = '';
    playLevelUpSound();
  }

  function handleDeleteMemory(id: string) {
    memoryStore.removeMemory(id);
  }

  function setMemoryCategory(cat: string) {
    selectedMemoryCategory = cat as any;
  }

  function handleClearMemories() {
    if (confirm('Clear all long-term memories? This cannot be undone.')) {
      memoryStore.clearAll();
    }
  }

  // Clipboard Copilot state
  let isClipboardAnalyzing = false;
  let clipboardAiResult = '';
  let clipboardActionTitle = '';

  async function handleClipboardAction(mode: 'explain' | 'fix' | 'summarize') {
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

  function formatMinutes(seconds: number): string {
    return String(Math.floor(seconds / 60)).padStart(2, '0');
  }

  function formatSeconds(seconds: number): string {
    return String(seconds % 60).padStart(2, '0');
  }

  const dispatch = createEventDispatcher();

  // Voice settings
  let voiceOptions = COMPANION_VOICE_OPTIONS;
  let selectedVoice = $companionVoiceName || 'Ana';

  // Model Brain settings (Local vs 3rd Party API)
  let editModelMode: 'local' | 'api' = $profileStore.modelMode || 'local';
  let editLocalUrl = $profileStore.localUrl || 'http://localhost:1234/v1';
  let editLocalModel = $profileStore.localModel || 'lfm3-audio-2b';
  let editApiPreset: 'openai' | 'groq' | 'openrouter' | 'custom' = $profileStore.apiPreset || 'openai';
  let editApiBaseUrl = $profileStore.apiBaseUrl || 'https://api.openai.com/v1';
  let editApiKey = $profileStore.apiKey || '';
  let editApiModel = $profileStore.apiModel || 'gpt-4o-mini';
  let showApiKey = false;

  // Web & Internet Access state
  let webInput = '';
  let isWebSearching = false;
  let isWebFetching = false;
  let webSearchResponse: WebSearchResponse | null = null;
  let webFetchResult: WebFetchResult | null = null;
  let webSynthesizedReply = '';
  let webSummaryResult = '';

  // Web Settings state
  let editWebSearchEnabled = $profileStore.webSearchEnabled !== false;
  let editDefaultSearchEngine: 'auto' | 'news' | 'wikipedia' | 'bing' = ($profileStore.defaultSearchEngine as any) || 'auto';
  let editTavilyApiKey = $profileStore.tavilyApiKey || '';
  let showTavilyKey = false;

  // Diagnostic & Test state
  let lmStudioStatus: 'checking' | 'connected' | 'disconnected' = 'checking';
  let lmStudioModel = editModelMode === 'api' ? editApiModel : editLocalModel;
  let lmStudioPingResult = '';
  let isPinging = false;
  let isGeneratingIdea = false;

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

  onMount(async () => {
    if (!voiceOptions.some((v) => v.id === selectedVoice)) {
      selectedVoice = 'Ana';
      companionVoiceName.set('Ana');
    }
    checkLMStudioConnection();
  });

  function handleVoiceChange() {
    companionVoiceName.set(selectedVoice);
  }

  function handleTestVoice() {
    companionVoiceName.set(selectedVoice);
    const targetUser = safeUserName($profileStore.userName, $profileStore.petName);
    speakText(`Hi ${targetUser}! I'm ${$profileStore.petName}, using the ${selectedVoice} companion voice!`);
  }

  // Notes state
  let noteInput = '';
  let noteCategory: 'note' | 'idea' = 'note';
  let noteFilter: 'all' | 'note' | 'idea' = 'all';

  // Tasks state
  let taskInput = '';

  // Ideation state
  let ideationInput = '';
  let brainstormResult = '';
  const brainstormPrompts = [
    'How can we make this experience 10x more delightful?',
    'What if this was zero-UI or voice-first?',
    'Can we turn this chore into a fun mini-game?',
    'What would a calm, cozy version of this look like?',
    'How would a Tamagotchi handle this problem?',
  ];

  // Mood wrap-up state
  let selectedMoodRating: UserMoodRating = 'calm';
  let moodReflectionInput = '';
  const moodRatings: UserMoodRating[] = ['great', 'calm', 'tired', 'stressed', 'overwhelmed'];

  // Settings state
  let editPetName = $profileStore.petName;
  let editUserName = $profileStore.userName;
  let editUserCity = $profileStore.userCity || '';
  let waterInterval = $profileStore.waterReminderMinutes;
  let stretchInterval = $profileStore.stretchReminderMinutes;
  let remindersToggle = $profileStore.remindersEnabled;
  let editWakeWordEnabled = $profileStore.wakeWordEnabled ?? true;
  let editWakeWordTimeout = $profileStore.wakeWordTimeoutSeconds ?? 10;

  function handleAddNote() {
    if (!noteInput.trim()) return;
    notesStore.addNote(noteInput, noteCategory);
    noteInput = '';
    mood.setHappy();
  }

  function handleAddTask() {
    if (!taskInput.trim()) return;
    tasksStore.addTask(taskInput);
    taskInput = '';
    mood.setHappy();
  }

  async function handleGenerateIdea(customPrompt?: string) {
    const topic = (customPrompt || ideationInput).trim() || 'a creative desktop pet feature';
    isGeneratingIdea = true;
    brainstormResult = `Brainstorming with ${$profileStore.petName}... 💡`;
    mood.setExcited();

    const targetUser = safeUserName($profileStore.userName, $profileStore.petName);
    const sysPrompt = `Your name is ${$profileStore.petName}, a cute, creative personal companion for ${targetUser}. Give 2 brief, delightfully clever, actionable ideas for ${targetUser}'s prompt. Keep it concise, inspiring, and lovable!`;

    const res = await queryLMStudioBackend(
      `Brainstorm creative ideas for: ${topic}`,
      $profileStore.petName,
      targetUser,
      sysPrompt,
      120
    );

    if (res.ok && res.text) {
      brainstormResult = res.text;
      speakText(`Here's an idea brainstormed for you!`);
      isGeneratingIdea = false;
      return;
    }

    const sparks = [
      `How about a micro-habit tracker that rewards you with dumpling stickers?`,
      `What if "${topic}" had an ambient audio mode with rain & lo-fi chimes?`,
      `Could we simplify "${topic}" to just one physical button or voice shortcut?`,
      `Imagine if "${topic}" synchronized with your calendar to protect your focus blocks!`,
      `What if you collaborated with a friend or pet buddy on "${topic}"?`,
    ];
    brainstormResult = sparks[Math.floor(Math.random() * sparks.length)];
    isGeneratingIdea = false;
  }

  function saveBrainstormAsIdea() {
    if (!brainstormResult) return;
    notesStore.addNote(brainstormResult, 'idea');
    brainstormResult = '';
    activeTab = 'notes';
    noteFilter = 'idea';
    mood.setExcited();
  }

  function handleLogMood() {
    const entry = moodTrackerStore.logMood(selectedMoodRating, moodReflectionInput);
    const cfg = MOOD_CONFIG[selectedMoodRating];
    const reply = `Logged your mood as ${cfg.emoji} ${cfg.label}! ${cfg.empatheticResponse}`;
    speakText(reply);
    moodReflectionInput = '';
  }

  async function handleWebSearchAction(customQuery?: string) {
    const q = (customQuery || webInput).trim();
    if (!q) return;
    if (q.startsWith('http://') || q.startsWith('https://')) {
      handleWebFetchAction(q);
      return;
    }
    webInput = q;
    isWebSearching = true;
    webFetchResult = null;
    webSummaryResult = '';
    webSynthesizedReply = `Searching the live web for "${q}"... 🌐`;
    mood.setExcited();

    try {
      const res = await searchAndSynthesizeAnswer(
        q,
        $profileStore.petName,
        $profileStore.userName
      );
      webSearchResponse = res.searchResponse;
      webSynthesizedReply = res.replyText;
      speakText(res.replyText);
      mood.setHappy();
    } catch (err) {
      console.warn('Web search error:', err);
      webSynthesizedReply = 'Could not reach search engine right now.';
    } finally {
      isWebSearching = false;
    }
  }

  async function handleWebFetchAction(customUrl?: string) {
    const u = (customUrl || webInput).trim();
    if (!u) return;
    webInput = u;
    isWebFetching = true;
    webSearchResponse = null;
    webSynthesizedReply = '';
    webSummaryResult = `Fetching and reading webpage at ${u}... 🌐`;
    mood.setExcited();

    try {
      const res = await fetchAndSummarizePage(
        u,
        $profileStore.petName,
        $profileStore.userName
      );
      webFetchResult = res.fetchResult;
      webSummaryResult = res.summary;
      speakText(res.summary);
      mood.setHappy();
    } catch (err) {
      console.warn('Web fetch error:', err);
      webSummaryResult = 'Could not fetch webpage.';
    } finally {
      isWebFetching = false;
    }
  }

  async function handleSummarizeResult(url: string) {
    isWebFetching = true;
    webSummaryResult = `Reading ${url}... 🌐`;
    mood.setExcited();
    try {
      const res = await fetchAndSummarizePage(
        url,
        $profileStore.petName,
        $profileStore.userName
      );
      webFetchResult = res.fetchResult;
      webSummaryResult = res.summary;
      speakText(res.summary);
      mood.setHappy();
    } catch (err) {
      webSummaryResult = 'Could not summarize page.';
    } finally {
      isWebFetching = false;
    }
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
    });
    dispatch('close');
  }

  function close() {
    dispatch('close');
  }

  $: filteredNotes = $notesStore.filter((n) => (noteFilter === 'all' ? true : n.category === noteFilter));
  $: completedTasks = $tasksStore.filter((t) => t.completed).length;
  $: todayMoodEntry = moodTrackerStore.getTodayEntry();
</script>

<div class="drawer-container">
  <!-- Header Bar -->
  <div class="drawer-header">
    <div class="nav-tabs">
      <button
        class="tab-btn"
        class:active={activeTab === 'notes'}
        on:click={() => (activeTab = 'notes')}
        title="Notes & Ideas"
      >
        📝 Notes
      </button>
      <button
        class="tab-btn"
        class:active={activeTab === 'tasks'}
        on:click={() => (activeTab = 'tasks')}
        title="Tasks"
      >
        ✅ Tasks
      </button>
      <button
        class="tab-btn"
        class:active={activeTab === 'focus'}
        on:click={() => (activeTab = 'focus')}
        title="Pomodoro & Focus Timer"
      >
        🍅 Focus
      </button>
      <button
        class="tab-btn"
        class:active={activeTab === 'wardrobe'}
        on:click={() => (activeTab = 'wardrobe')}
        title="Level, Rewards & 3D Accessories"
      >
        🎀 Wardrobe
      </button>
      <button
        class="tab-btn"
        class:active={activeTab === 'wellness'}
        on:click={() => (activeTab = 'wellness')}
        title="Drink & Stretch"
      >
        💧 Care
      </button>
      <button
        class="tab-btn"
        class:active={activeTab === 'ideate'}
        on:click={() => (activeTab = 'ideate')}
        title="Ideation"
      >
        💡 Ideas
      </button>
      <button
        class="tab-btn"
        class:active={activeTab === 'web'}
        on:click={() => (activeTab = 'web')}
        title="Search Web & Fetch URLs"
      >
        🌐 Web
      </button>
      <button
        class="tab-btn"
        class:active={activeTab === 'mood'}
        on:click={() => (activeTab = 'mood')}
        title="End-of-Work Mood Check-in"
      >
        🌅 Mood
      </button>
      <button
        class="tab-btn"
        class:active={activeTab === 'memory'}
        on:click={() => (activeTab = 'memory')}
        title="Long-Term Episodic Memory"
      >
        🧠 Memory
      </button>
      <button
        class="tab-btn icon-only"
        class:active={activeTab === 'settings'}
        on:click={() => (activeTab = 'settings')}
        title="Settings"
      >
        ⚙️
      </button>
    </div>

    <button class="close-btn" on:click={close} title="Close Assistant Drawer">✕</button>
  </div>

  <!-- Content Section -->
  <div class="drawer-body">
    <!-- TAB: NOTES & IDEAS -->
    {#if activeTab === 'notes'}
      <div class="tab-pane">
        <div class="sub-filter-row">
          <button class="pill" class:active={noteFilter === 'all'} on:click={() => (noteFilter = 'all')}>
            All ({$notesStore.length})
          </button>
          <button class="pill" class:active={noteFilter === 'note'} on:click={() => (noteFilter = 'note')}>
            📝 Notes
          </button>
          <button class="pill" class:active={noteFilter === 'idea'} on:click={() => (noteFilter = 'idea')}>
            💡 Ideas
          </button>
        </div>

        <div class="input-card">
          <input
            type="text"
            bind:value={noteInput}
            placeholder={noteCategory === 'idea' ? 'Spark a new idea...' : 'Jot a quick note...'}
            class="clean-input"
            on:keydown={(e) => e.key === 'Enter' && handleAddNote()}
          />
          <div class="input-actions">
            <button
              class="type-toggle"
              class:is-idea={noteCategory === 'idea'}
              on:click={() => (noteCategory = noteCategory === 'idea' ? 'note' : 'idea')}
            >
              {noteCategory === 'idea' ? '💡 Idea' : '📝 Note'}
            </button>
            <button class="btn-sm" on:click={handleAddNote}>+ Add</button>
          </div>
        </div>

        <div class="items-list">
          {#if filteredNotes.length === 0}
            <div class="empty-state">No notes found. Jot one down or speak to {$profileStore.petName}!</div>
          {:else}
            {#each filteredNotes as note (note.id)}
              <div class="item-card" class:idea-card={note.category === 'idea'}>
                <div class="item-header">
                  <span class="category-tag">{note.category === 'idea' ? '💡 Idea' : '📝 Note'}</span>
                  <button class="del-btn" on:click={() => notesStore.deleteNote(note.id)}>✕</button>
                </div>
                <p class="item-content">{note.content}</p>
              </div>
            {/each}
          {/if}
        </div>
      </div>

    <!-- TAB: TASKS -->
    {:else if activeTab === 'tasks'}
      <div class="tab-pane">
        <div class="task-summary-row">
          <span>{completedTasks} of {$tasksStore.length} completed</span>
          <div style="display: flex; gap: 6px; align-items: center;">
            <button class="briefing-pill-btn" on:click={() => dispatch('openMorningBriefing')} title="Open Morning Briefing">
              🌅 Briefing
            </button>
            {#if completedTasks > 0}
              <button class="link-btn" on:click={tasksStore.clearCompleted}>Clear completed</button>
            {/if}
          </div>
        </div>

        <div class="input-card">
          <input
            type="text"
            bind:value={taskInput}
            placeholder="Add task or say 'Add task ...'..."
            class="clean-input"
            on:keydown={(e) => e.key === 'Enter' && handleAddTask()}
          />
          <button class="btn-sm" on:click={handleAddTask}>+ Add</button>
        </div>

        <div class="items-list">
          {#if $tasksStore.length === 0}
            <div class="empty-state">All caught up! Nothing on your to-do list 🎉</div>
          {:else}
            {#each $tasksStore as task (task.id)}
              <div class="task-card" class:done={task.completed}>
                <label class="task-checkbox-label">
                  <input
                    type="checkbox"
                    checked={task.completed}
                    on:change={() => tasksStore.toggleTask(task.id)}
                  />
                  <span class="task-text">{task.text}</span>
                </label>
                <button class="del-btn" on:click={() => tasksStore.deleteTask(task.id)}>✕</button>
              </div>
            {/each}
          {/if}
        </div>
      </div>

    <!-- TAB: FOCUS / POMODORO -->
    {:else if activeTab === 'focus'}
      <div class="tab-pane focus-pane">
        <div class="focus-card">
          <div class="focus-mode-badge" class:break={$focusStore.mode !== 'work'}>
            {$focusStore.mode === 'work' ? '🍅 WORK SPRINT' : $focusStore.mode === 'longBreak' ? '☕ LONG BREAK' : '🍵 SHORT BREAK'}
          </div>

          <div class="focus-timer-display" class:paused={$focusStore.isPaused}>
            {formatMinutes($focusStore.timeLeftSeconds)}:{formatSeconds($focusStore.timeLeftSeconds)}
          </div>

          {#if $focusStore.taskName}
            <div class="focus-current-task">
              <span class="focus-task-label">Goal:</span>
              <span class="focus-task-name">{$focusStore.taskName}</span>
            </div>
          {/if}

          <!-- Duration presets -->
          {#if !$focusStore.isActive}
            <div class="duration-presets">
              <button class="preset-pill" class:active={$focusStore.durationMinutes === 25 && $focusStore.mode === 'work'} on:click={() => focusStore.reset(25, 'work')}>25m</button>
              <button class="preset-pill" class:active={$focusStore.durationMinutes === 50 && $focusStore.mode === 'work'} on:click={() => focusStore.reset(50, 'work')}>50m</button>
              <button class="preset-pill" class:active={$focusStore.durationMinutes === 15 && $focusStore.mode === 'work'} on:click={() => focusStore.reset(15, 'work')}>15m</button>
              <button class="preset-pill" class:active={$focusStore.mode === 'shortBreak'} on:click={() => focusStore.reset(5, 'shortBreak')}>5m Break</button>
            </div>

            <!-- Task input -->
            <div class="focus-input-group">
              <input
                type="text"
                bind:value={focusTaskInput}
                placeholder="What are you focusing on?"
                class="clean-input"
              />
              {#if $tasksStore.filter((t) => !t.completed).length > 0}
                <div class="quick-tasks-row">
                  <span class="quick-tasks-label">Select:</span>
                  {#each $tasksStore.filter((t) => !t.completed).slice(0, 2) as t}
                    <button class="quick-task-chip" on:click={() => (focusTaskInput = t.text)}>
                      {t.text}
                    </button>
                  {/each}
                </div>
              {/if}
            </div>
          {/if}

          <!-- Controls -->
          <div class="focus-controls">
            {#if !$focusStore.isActive}
              <button
                class="focus-btn-action start"
                on:click={() => focusStore.start($focusStore.durationMinutes, focusTaskInput || $focusStore.taskName, $focusStore.mode)}
              >
                ▶ Start Focus
              </button>
            {:else if $focusStore.isPaused}
              <button class="focus-btn-action resume" on:click={() => focusStore.resume()}>
                ▶ Resume
              </button>
              <button class="focus-btn-action stop" on:click={() => focusStore.stop()}>
                ⏹ Stop
              </button>
            {:else}
              <button class="focus-btn-action pause" on:click={() => focusStore.pause()}>
                ⏸ Pause
              </button>
              <button class="focus-btn-action skip" on:click={() => focusStore.skip()} title="Finish / Skip">
                ⏭ Skip
              </button>
            {/if}
          </div>

          <!-- Stats footer -->
          <div class="focus-stats-row">
            <div class="stat-pill">
              <span class="stat-icon">🍅</span>
              <span><strong>{$focusStore.completedPomodoros}</strong> today</span>
            </div>
            <div class="stat-pill">
              <span class="stat-icon">⏱️</span>
              <span><strong>{$focusStore.totalFocusMinutesToday}</strong>m focused</span>
            </div>
          </div>
        </div>

        <!-- Focus Ambient Soundscape Card -->
        <div class="soundscape-card">
          <div class="soundscape-header">
            <span class="soundscape-title">🎧 Ambient Focus Soundscape</span>
            <button
              type="button"
              class="soundscape-toggle-btn"
              class:playing={$soundscapeStore.isPlaying}
              on:click={() => soundscapeStore.togglePlay()}
            >
              {$soundscapeStore.isPlaying ? '⏸ Pause Ambient' : '▶ Play Ambient'}
            </button>
          </div>
          <div class="soundscape-presets">
            <button
              type="button"
              class="soundscape-preset-btn"
              class:active={$soundscapeStore.preset === 'rain'}
              on:click={() => soundscapeStore.setPreset('rain')}
            >
              🌧️ Rain
            </button>
            <button
              type="button"
              class="soundscape-preset-btn"
              class:active={$soundscapeStore.preset === 'ocean'}
              on:click={() => soundscapeStore.setPreset('ocean')}
            >
              🌊 Waves
            </button>
            <button
              type="button"
              class="soundscape-preset-btn"
              class:active={$soundscapeStore.preset === 'lofi_pad'}
              on:click={() => soundscapeStore.setPreset('lofi_pad')}
            >
              ☕ Lo-Fi Pad
            </button>
          </div>
          <div class="soundscape-volume-row">
            <span class="volume-label">Volume:</span>
            <input
              type="range"
              min="0"
              max="1"
              step="0.05"
              value={$soundscapeStore.volume}
              on:input={(e) => soundscapeStore.setVolume(parseFloat(e.currentTarget.value))}
              class="volume-slider"
            />
            <span class="volume-pct">{Math.round($soundscapeStore.volume * 100)}%</span>
          </div>
        </div>
      </div>

    <!-- TAB: WARDROBE & GAMIFICATION -->
    {:else if activeTab === 'wardrobe'}
      <div class="tab-pane wardrobe-pane">
        <!-- Player Level & Coin Card -->
        <div class="level-card">
          <div class="level-card-top">
            <div class="level-title-group">
              <span class="level-pill">LVL {$gamificationStore.level}</span>
              <span class="level-title-text">{$gamificationStore.levelTitle}</span>
            </div>
            <div class="coins-badge" title="Mochi Coins earned by completing tasks & focus">
              <span class="coin-icon">🪙</span>
              <span class="coin-count">{$gamificationStore.coins}</span>
            </div>
          </div>

          <!-- EXP Bar -->
          <div class="exp-bar-wrapper">
            <div
              class="exp-bar-fill"
              style="width: {Math.min(100, Math.round(($gamificationStore.currentLevelExp / Math.max(1, $gamificationStore.nextLevelExp)) * 100))}%"
            ></div>
          </div>
          <div class="exp-labels">
            <span>EXP</span>
            <span>{$gamificationStore.currentLevelExp} / {$gamificationStore.nextLevelExp}</span>
          </div>

          <div class="streak-row">
            <span>🔥 <strong>{$gamificationStore.streakDays} Day</strong> Streak!</span>
            {#if $gamificationStore.recentGain}
              <span class="recent-gain">+{$gamificationStore.recentGain.amount} EXP ({$gamificationStore.recentGain.reason})</span>
            {/if}
          </div>
        </div>

        <!-- Companion Character Switcher -->
        <div class="accessories-section-header" style="margin-top: 6px;">
          <span class="section-title">🎭 Companion Character</span>
          <span class="section-subtitle">Choose your companion: 3D VRM models, Anime Girl, or Mochi!</span>
        </div>
        <div style="margin-bottom: 12px;">
          <AvatarPicker />
        </div>

        <!-- 3D Accessories Catalog -->
        <div class="accessories-section-header">
          <span class="section-title">✨ 3D Companion Accessories</span>
          <span class="section-subtitle">Real-time attachments for Mina 3D & Qiqi 3D</span>
        </div>

        <div class="accessories-grid">
          {#each COSMETICS_CATALOG as item (item.id)}
            {@const isUnlocked = $gamificationStore.unlockedCosmetics.includes(item.id)}
            {@const isEquipped = $gamificationStore.equippedCosmetics.includes(item.id)}
            <div class="accessory-card" class:equipped={isEquipped} class:locked={!isUnlocked}>
              <div class="accessory-icon-wrap">
                <span class="accessory-icon">{item.icon}</span>
                {#if isEquipped}
                  <span class="equipped-tag">ON</span>
                {/if}
              </div>

              <div class="accessory-info">
                <div class="accessory-name-row">
                  <span class="accessory-name">{item.name}</span>
                  {#if !isUnlocked}
                    <span class="accessory-price">🪙 {item.cost}</span>
                  {/if}
                </div>
                <p class="accessory-desc">{item.description}</p>
              </div>

              <div class="accessory-action">
                {#if isUnlocked}
                  <button
                    type="button"
                    class="cosmetic-btn"
                    class:equipped-btn={isEquipped}
                    on:click={() => gamificationStore.toggleEquipCosmetic(item.id)}
                  >
                    {isEquipped ? '✓ Worn' : 'Equip'}
                  </button>
                {:else}
                  <button
                    type="button"
                    class="cosmetic-btn unlock-btn"
                    disabled={$gamificationStore.coins < item.cost}
                    on:click={() => gamificationStore.buyCosmetic(item.id)}
                  >
                    {$gamificationStore.coins >= item.cost ? 'Unlock' : 'Need Coins'}
                  </button>
                {/if}
              </div>
            </div>
          {/each}
        </div>
      </div>

    <!-- TAB: WELLNESS & REMINDERS -->
    {:else if activeTab === 'wellness'}
      <div class="tab-pane">
        <div class="wellness-card">
          <div class="card-top">
            <span class="card-title">💧 Hydration Tracker</span>
            <span class="card-count">{$wellnessStore.waterCount} / {$wellnessStore.waterGoal} glasses</span>
          </div>
          <div class="glasses-row">
            {#each Array($wellnessStore.waterGoal) as _, i}
              <span class="glass-icon" class:filled={i < $wellnessStore.waterCount}>
                {i < $wellnessStore.waterCount ? '💧' : '⚪'}
              </span>
            {/each}
          </div>
          <div class="card-actions">
            <button class="btn-action water-btn" on:click={() => wellnessStore.logWater()}>
              +1 Glass Drank 💧
            </button>
            <button class="btn-link" on:click={wellnessStore.resetDailyWater}>Reset</button>
          </div>
        </div>

        <div class="wellness-card">
          <div class="card-top">
            <span class="card-title">🧘 Stretch & Posture</span>
            <span class="badge-pill">Every {$profileStore.stretchReminderMinutes}m</span>
          </div>
          <p class="wellness-tip">Roll your shoulders back, stretch your arms, and unclamp your jaw.</p>
          <button class="btn-action stretch-btn" on:click={wellnessStore.logStretch}>
            ✓ Done Stretching! (+affection)
          </button>
        </div>
      </div>

    <!-- TAB: IDEATION -->
    {:else if activeTab === 'ideate'}
      <div class="tab-pane">
        <div class="ideate-hero">
          <div class="ideate-icon">💡</div>
          <p class="ideate-desc">Brainstorm creative sparks with {$profileStore.petName}!</p>
        </div>

        <div class="input-card">
          <input
            type="text"
            bind:value={ideationInput}
            placeholder="Topic (e.g. coffee shop app, portfolio)..."
            class="clean-input"
            on:keydown={(e) => e.key === 'Enter' && handleGenerateIdea()}
          />
          <button class="btn-sm" on:click={() => handleGenerateIdea()}>Spark ✨</button>
        </div>

        {#if brainstormResult}
          <div class="spark-result-card">
            <div class="spark-label">✨ {$profileStore.petName}'s Spark:</div>
            <p class="spark-text">{brainstormResult}</p>
            <div class="spark-actions">
              <button class="btn-sm primary" on:click={saveBrainstormAsIdea}>Save to Ideas 💡</button>
              <button class="btn-sm" on:click={() => handleGenerateIdea()}>Another Spark 🔄</button>
            </div>
          </div>
        {:else}
          <div class="prompt-chips">
            <span class="chip-label">Try asking:</span>
            {#each brainstormPrompts as prompt}
              <button class="prompt-chip" on:click={() => { ideationInput = prompt; handleGenerateIdea(); }}>
                {prompt}
              </button>
            {/each}
          </div>
        {/if}
      </div>

    <!-- TAB: WEB SEARCH & INTERNET ACCESS -->
    {:else if activeTab === 'web'}
      <div class="tab-pane">
        <div class="web-hero">
          <div class="web-icon">🌐</div>
          <div class="web-hero-text">
            <span class="web-hero-title">Live Internet & Web Access</span>
            <span class="web-hero-desc">Search the live web or fetch and read any URL with {$profileStore.petName}!</span>
          </div>
        </div>

        <div class="input-card">
          <input
            type="text"
            bind:value={webInput}
            placeholder="Search query (e.g. latest tech news) or URL..."
            class="clean-input"
            on:keydown={(e) => e.key === 'Enter' && handleWebSearchAction()}
          />
          <div class="input-actions">
            <button
              class="btn-sm primary"
              on:click={() => handleWebSearchAction()}
              disabled={isWebSearching || isWebFetching}
            >
              {isWebSearching ? 'Searching...' : '🔍 Search'}
            </button>
            <button
              class="btn-sm"
              on:click={() => handleWebFetchAction()}
              disabled={isWebSearching || isWebFetching}
              title="Fetch and extract readable text from URL"
            >
              {isWebFetching ? 'Reading...' : '📄 Fetch URL'}
            </button>
          </div>
        </div>

        <!-- Suggestion Chips -->
        <div class="prompt-chips" style="margin-bottom: 4px;">
          <span class="chip-label">Quick:</span>
          <button class="prompt-chip" on:click={() => handleWebSearchAction('latest AI tech news')}>
            🤖 AI News
          </button>
          <button class="prompt-chip" on:click={() => handleWebSearchAction('weather today')}>
            ⛅ Weather
          </button>
          <button class="prompt-chip" on:click={() => handleWebSearchAction('what is Svelte 5 runes')}>
            ⚡ Svelte 5
          </button>
          <button class="prompt-chip" on:click={() => handleWebFetchAction('https://news.ycombinator.com')}>
            📰 HackerNews
          </button>
        </div>

        <!-- Synthesized Companion Answer -->
        {#if webSynthesizedReply}
          <div class="spark-result-card" style="margin-bottom: 8px;">
            <div class="spark-label">✨ {$profileStore.petName}'s Web Insight:</div>
            <p class="spark-text">{webSynthesizedReply}</p>
            <div class="spark-actions">
              <button class="btn-sm" on:click={() => speakText(webSynthesizedReply)}>🔊 Speak Again</button>
            </div>
          </div>
        {/if}

        <!-- Web Fetch Summary / Content Result -->
        {#if webFetchResult}
          <div class="fetch-result-card">
            <div class="fetch-header">
              <span class="fetch-title">{webFetchResult.title}</span>
              <span class="badge-pill">{webFetchResult.length} chars</span>
            </div>
            {#if webSummaryResult}
              <div class="fetch-summary-box">
                <strong>📝 Summary:</strong>
                <p>{webSummaryResult}</p>
              </div>
            {/if}
            <div class="fetch-preview-box">
              <pre>{webFetchResult.content.slice(0, 800)}{webFetchResult.content.length > 800 ? '...' : ''}</pre>
            </div>
            <div class="card-actions" style="margin-top: 6px;">
              <button class="btn-sm primary" on:click={() => webFetchResult && handleSummarizeResult(webFetchResult.url)}>
                💬 Re-summarize with {$profileStore.petName}
              </button>
              <a href={webFetchResult.url} target="_blank" rel="noreferrer" class="link-btn" style="font-size: 11px;">
                Open in Browser ↗
              </a>
            </div>
          </div>
        {/if}

        <!-- Search Results List -->
        {#if webSearchResponse}
          <div class="search-results-container">
            <div class="search-meta-bar">
              <span>Results for "<strong>{webSearchResponse.query}</strong>"</span>
              <span class="badge-pill source-pill">Engine: {webSearchResponse.source}</span>
            </div>

            {#if webSearchResponse.results.length === 0}
              <div class="empty-state">No web results found for this search.</div>
            {:else}
              <div class="items-list">
                {#each webSearchResponse.results as item}
                  <div class="search-item-card">
                    <div class="item-header">
                      <a href={item.url} target="_blank" rel="noreferrer" class="search-item-title">
                        {item.title} ↗
                      </a>
                    </div>
                    <p class="search-item-snippet">{item.snippet}</p>
                    <div class="search-item-actions">
                      <button
                        class="btn-xs"
                        on:click={() => handleSummarizeResult(item.url)}
                        title="Fetch and summarize this page with Mochi"
                      >
                        📄 Read & Summarize
                      </button>
                      <span class="search-item-domain">
                        {item.url.replace(/^https?:\/\//, '').split('/')[0]}
                      </span>
                    </div>
                  </div>
                {/each}
              </div>
            {/if}
          </div>
        {/if}
      </div>

    <!-- TAB: MOOD & END-OF-WORK CHECK-IN -->
    {:else if activeTab === 'mood'}
      <div class="tab-pane">
        <div class="mood-tab-header">
          <div class="tab-badge">🌅 Work Wrap-Up</div>
          <h4 class="mood-tab-title">How's today going, {$profileStore.userName}?</h4>
          <p class="mood-tab-subtitle">Take a moment to check in with how you feel.</p>
        </div>

        <!-- Rating selection -->
        <div class="mood-pill-grid">
          {#each moodRatings as r}
            {@const cfg = MOOD_CONFIG[r]}
            <button
              type="button"
              class="mood-select-pill"
              class:active={selectedMoodRating === r}
              on:click={() => (selectedMoodRating = r)}
            >
              <span>{cfg.emoji}</span>
              <span>{cfg.label}</span>
            </button>
          {/each}
        </div>

        <div class="input-card">
          <input
            type="text"
            bind:value={moodReflectionInput}
            placeholder="How are you feeling today? (e.g. shipped PR, relaxed)..."
            class="clean-input"
            on:keydown={(e) => e.key === 'Enter' && handleLogMood()}
          />
          <button class="btn-sm primary" on:click={handleLogMood}>Log 🌅</button>
        </div>

        <!-- Past reflections -->
        <div class="journal-history-box">
          <div class="journal-hdr">Recent Reflections</div>
          {#if $moodTrackerStore.length === 0}
            <div class="empty-state">No mood logs yet. Check in when you wrap up work! ✨</div>
          {:else}
            {#each $moodTrackerStore.slice(0, 5) as entry (entry.id)}
              <div class="journal-card">
                <span class="j-emoji">{entry.emoji}</span>
                <div class="j-body">
                  <div class="j-top">
                    <strong>{entry.label}</strong>
                    <span class="j-date">{entry.dateStr}</span>
                  </div>
                  {#if entry.note}
                    <p class="j-note">"{entry.note}"</p>
                  {/if}
                </div>
              </div>
            {/each}
          {/if}
        </div>
      </div>

    <!-- TAB: EPISODIC MEMORY -->
    {:else if activeTab === 'memory'}
      <div class="tab-pane memory-pane">
        <div class="memory-header-card">
          <div style="display: flex; justify-content: space-between; align-items: center;">
            <div>
              <div class="tab-badge">🧠 Long-Term Memory</div>
              <h4 style="margin: 4px 0; font-size: 15px; color: #2d1820;">Things {editPetName || $profileStore.petName} Remembers</h4>
              <p style="margin: 0; font-size: 11px; color: #777;">
                Facts, preferences & projects remembered across conversations and desktop sessions.
              </p>
            </div>
            <button
              type="button"
              class="btn-clear-memories"
              on:click={handleClearMemories}
              title="Clear all stored memories"
            >
              🧹 Clear All
            </button>
          </div>

          <!-- Add new memory input -->
          <div class="add-memory-box" style="margin-top: 12px;">
            <div style="display: flex; gap: 6px;">
              <select bind:value={newMemoryCategory} class="memory-cat-select">
                <option value="fact">Fact</option>
                <option value="preference">Preference</option>
                <option value="project">Project</option>
                <option value="habit">Habit</option>
                <option value="achievement">Achievement</option>
              </select>
              <input
                type="text"
                bind:value={newMemoryContent}
                placeholder="Teach a fact (e.g. 'I like green tea over coffee')"
                class="clean-input memory-input"
                on:keydown={(e) => e.key === 'Enter' && handleAddMemory()}
              />
              <button type="button" class="btn-add-memory" on:click={handleAddMemory}>
                + Add
              </button>
            </div>
          </div>
        </div>

        <!-- Filter bar -->
        <div class="memory-filter-row">
          <input
            type="text"
            bind:value={memorySearchQuery}
            placeholder="🔍 Search memories..."
            class="clean-input memory-search"
          />
          <div class="memory-category-pills">
            {#each ['all', 'preference', 'project', 'fact', 'habit', 'achievement'] as cat}
              <button
                type="button"
                class="memory-cat-pill"
                class:active={selectedMemoryCategory === cat}
                on:click={() => setMemoryCategory(cat)}
              >
                {cat === 'all' ? 'All' : cat}
              </button>
            {/each}
          </div>
        </div>

        <!-- Memories List -->
        <div class="memories-list">
          {#if filteredMemories.length === 0}
            <div class="empty-state">
              <span class="empty-icon">💭</span>
              <p>No matching memories found.</p>
              <span class="empty-sub">Say "Remember that..." or type a memory above!</span>
            </div>
          {:else}
            {#each filteredMemories as mem (mem.id)}
              <div class="memory-item-card">
                <div class="memory-card-header">
                  <span class="memory-tag-badge {mem.category}">{mem.category}</span>
                  <div class="memory-card-actions">
                    <span class="memory-recalled-text" title="Times injected in dialogue">
                      ⚡ Recalled {mem.recallCount}x
                    </span>
                    <button
                      type="button"
                      class="delete-btn"
                      on:click={() => handleDeleteMemory(mem.id)}
                      title="Forget this memory"
                    >
                      ✕
                    </button>
                  </div>
                </div>
                <p class="memory-content-text">{mem.content}</p>
                {#if mem.tags && mem.tags.length > 0}
                  <div class="memory-tags-row">
                    {#each mem.tags as tag}
                      <span class="memory-inline-tag">#{tag}</span>
                    {/each}
                  </div>
                {/if}
              </div>
            {/each}
          {/if}
        </div>
      </div>

    <!-- TAB: SETTINGS -->
    {:else if activeTab === 'settings'}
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

        <!-- Voice Listening & Wake-Word Settings -->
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
        </div>

        <!-- Speech & LLM Brain Model Configuration -->
        <div class="setting-group lm-status-card">
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
            <span class="setting-label" style="margin: 0; font-weight: 700;">🧠 Speech & LLM Brain Model</span>
            <span class="status-badge" class:online={lmStudioStatus === 'connected'} class:offline={lmStudioStatus === 'disconnected'}>
              {lmStudioStatus === 'connected' ? `🟢 Active (${lmStudioModel})` : '🔴 Offline / Unchecked'}
            </span>
          </div>

          <!-- Mode Toggle: Local Model vs 3rd Party API -->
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
            <!-- Local Model Fields -->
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
              </div>
            </div>
          {:else}
            <!-- 3rd Party API Fields -->
            <div class="model-fields-sub">
              <div class="preset-pill-row">
                <span class="sub-label" style="margin: 0; align-self: center;">Preset:</span>
                <button
                  type="button"
                  class="preset-pill"
                  class:active={editApiPreset === 'openai'}
                  on:click={() => applyApiPreset('openai')}
                >
                  OpenAI
                </button>
                <button
                  type="button"
                  class="preset-pill"
                  class:active={editApiPreset === 'groq'}
                  on:click={() => applyApiPreset('groq')}
                >
                  ⚡ Groq
                </button>
                <button
                  type="button"
                  class="preset-pill"
                  class:active={editApiPreset === 'openrouter'}
                  on:click={() => applyApiPreset('openrouter')}
                >
                  OpenRouter
                </button>
                <button
                  type="button"
                  class="preset-pill"
                  class:active={editApiPreset === 'custom'}
                  on:click={() => applyApiPreset('custom')}
                >
                  Custom
                </button>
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
                    <input
                      id="apiKeyInput"
                      type="text"
                      bind:value={editApiKey}
                      placeholder="sk-... or gsk_..."
                      class="setting-input compact-input"
                      style="flex: 1;"
                    />
                  {:else}
                    <input
                      id="apiKeyInput"
                      type="password"
                      bind:value={editApiKey}
                      placeholder="sk-... or gsk_..."
                      class="setting-input compact-input"
                      style="flex: 1;"
                    />
                  {/if}
                  <button
                    type="button"
                    class="btn-sm"
                    on:click={() => (showApiKey = !showApiKey)}
                    title={showApiKey ? 'Hide API key' : 'Show API key'}
                  >
                    {showApiKey ? '🙈' : '👁️'}
                  </button>
                </div>
                <span class="field-hint">Stored locally on your Mac. Never transmitted to third parties.</span>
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

          <!-- Diagnostic & Test action bar -->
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

        <!-- Internet Access & Web Search Settings -->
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
                <input
                  id="tavilyKeyInput"
                  type="text"
                  bind:value={editTavilyApiKey}
                  placeholder="tvly-... (optional)"
                  class="setting-input compact-input"
                  style="flex: 1;"
                />
              {:else}
                <input
                  id="tavilyKeyInput"
                  type="password"
                  bind:value={editTavilyApiKey}
                  placeholder="tvly-... (optional)"
                  class="setting-input compact-input"
                  style="flex: 1;"
                />
              {/if}
              <button
                type="button"
                class="btn-sm"
                on:click={() => (showTavilyKey = !showTavilyKey)}
                title={showTavilyKey ? 'Hide key' : 'Show key'}
              >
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

        <!-- Sound FX Settings -->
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
              <button type="button" class="btn-sm" on:click={playPetSound}>❤️ Pet</button>
              <button type="button" class="btn-sm" on:click={playFeedSound}>🍙 Snack</button>
              <button type="button" class="btn-sm" on:click={playLevelUpSound}>🎺 Fanfare</button>
              <button type="button" class="btn-sm" on:click={playFocusStartSound}>🔔 Focus</button>
              <button type="button" class="btn-sm" on:click={playWaterSound}>💧 Water</button>
              <button type="button" class="btn-sm" on:click={playKnockSound}>🚪 Knock</button>
            </div>
          {/if}
        </div>

        <!-- Ambient Desktop & OS Context -->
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

        <!-- Clipboard Copilot -->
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
              <button type="button" class="btn-sm" on:click={() => handleClipboardAction('explain')}>
                💡 Explain Code
              </button>
              <button type="button" class="btn-sm" on:click={() => handleClipboardAction('fix')}>
                🛠️ Fix Error
              </button>
              <button type="button" class="btn-sm" on:click={() => handleClipboardAction('summarize')}>
                📝 Summarize
              </button>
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
    {/if}
  </div>
</div>

<style>
  .drawer-container {
    position: absolute;
    top: 40px;
    left: 10px;
    right: 10px;
    bottom: 48px;
    background: rgba(255, 255, 255, 0.96);
    backdrop-filter: blur(20px);
    border: 1px solid rgba(0, 0, 0, 0.09);
    border-radius: 18px;
    box-shadow: 0 12px 32px rgba(0, 0, 0, 0.14);
    display: flex;
    flex-direction: column;
    z-index: 50;
    overflow: hidden;
    animation: slideUp 0.22s cubic-bezier(0.16, 1, 0.3, 1);
    -webkit-app-region: no-drag;
  }

  @keyframes slideUp {
    0% { transform: translateY(12px); opacity: 0; }
    100% { transform: translateY(0); opacity: 1; }
  }

  .drawer-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 8px 10px;
    border-bottom: 1px solid rgba(0, 0, 0, 0.06);
    background: rgba(255, 255, 255, 0.85);
  }

  .nav-tabs {
    display: flex;
    gap: 4px;
    overflow-x: auto;
  }

  .tab-btn {
    border: none;
    background: transparent;
    padding: 4px 7px;
    border-radius: 8px;
    font-size: 11px;
    font-weight: 600;
    color: #78716c;
    cursor: pointer;
    white-space: nowrap;
    transition: all 0.15s ease;
  }

  .tab-btn:hover {
    background: #f5f5f4;
    color: #292524;
  }

  .tab-btn.active {
    background: #fff0e6;
    color: #ff7a2e;
  }

  .tab-btn.icon-only {
    padding: 4px 6px;
  }

  .close-btn {
    border: none;
    background: #f5f5f4;
    width: 22px;
    height: 22px;
    border-radius: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 11px;
    color: #78716c;
    cursor: pointer;
    transition: all 0.15s ease;
  }

  .close-btn:hover {
    background: #e7e5e4;
    color: #1c1917;
  }

  .drawer-body {
    flex: 1;
    overflow-y: auto;
    padding: 10px;
  }

  .tab-pane {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .sub-filter-row {
    display: flex;
    gap: 6px;
  }

  .pill {
    border: 1px solid #e7e5e4;
    background: #fafaf9;
    border-radius: 999px;
    padding: 2px 8px;
    font-size: 10.5px;
    font-weight: 600;
    color: #78716c;
    cursor: pointer;
  }

  .pill.active {
    background: #ff7a2e;
    color: #ffffff;
    border-color: #ea580c;
  }

  .input-card {
    display: flex;
    align-items: center;
    gap: 6px;
    background: #fafaf9;
    border: 1px solid #e7e5e4;
    border-radius: 12px;
    padding: 4px 8px;
  }

  .clean-input {
    flex: 1;
    border: none;
    background: transparent;
    font-size: 12px;
    color: #292524;
    outline: none;
  }

  .input-actions {
    display: flex;
    gap: 4px;
    align-items: center;
  }

  .type-toggle {
    border: 1px solid #e7e5e4;
    background: #ffffff;
    border-radius: 6px;
    padding: 2px 6px;
    font-size: 10px;
    font-weight: 600;
    cursor: pointer;
    color: #57534e;
  }

  .type-toggle.is-idea {
    background: #fef08a;
    border-color: #facc15;
    color: #854d0e;
  }

  .btn-sm {
    border: none;
    background: #ff7a2e;
    color: #ffffff;
    border-radius: 8px;
    padding: 4px 8px;
    font-size: 11px;
    font-weight: 600;
    cursor: pointer;
    white-space: nowrap;
  }

  .btn-sm.primary {
    background: #ff7a2e;
  }

  .items-list {
    display: flex;
    flex-direction: column;
    gap: 6px;
    max-height: 180px;
    overflow-y: auto;
  }

  .empty-state {
    text-align: center;
    font-size: 11px;
    color: #a8a29e;
    padding: 14px 8px;
  }

  .item-card {
    background: #ffffff;
    border: 1px solid #e7e5e4;
    border-radius: 10px;
    padding: 6px 8px;
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  .item-card.idea-card {
    border-left: 3px solid #facc15;
    background: #fffdf5;
  }

  .item-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .category-tag {
    font-size: 9.5px;
    font-weight: 700;
    color: #78716c;
  }

  .del-btn {
    border: none;
    background: transparent;
    font-size: 10px;
    color: #a8a29e;
    cursor: pointer;
  }

  .del-btn:hover {
    color: #ef4444;
  }

  .item-content {
    margin: 0;
    font-size: 11.5px;
    color: #292524;
    line-height: 1.35;
    word-break: break-word;
  }

  .task-summary-row {
    display: flex;
    justify-content: space-between;
    font-size: 10.5px;
    color: #78716c;
  }

  .link-btn {
    border: none;
    background: transparent;
    color: #ff7a2e;
    font-size: 10.5px;
    font-weight: 600;
    cursor: pointer;
    padding: 0;
  }

  .task-card {
    background: #ffffff;
    border: 1px solid #e7e5e4;
    border-radius: 10px;
    padding: 6px 8px;
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .task-card.done {
    opacity: 0.6;
    background: #f5f5f4;
  }

  .task-checkbox-label {
    display: flex;
    align-items: center;
    gap: 6px;
    cursor: pointer;
    flex: 1;
  }

  .task-text {
    font-size: 11.5px;
    color: #292524;
  }

  .task-card.done .task-text {
    text-decoration: line-through;
    color: #78716c;
  }

  /* Wellness */
  .wellness-card {
    background: #ffffff;
    border: 1px solid #e7e5e4;
    border-radius: 12px;
    padding: 8px 10px;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .card-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .card-title {
    font-size: 11.5px;
    font-weight: 700;
    color: #292524;
  }

  .card-count {
    font-size: 10px;
    font-family: ui-monospace, monospace;
    font-weight: 600;
    color: #3b82f6;
  }

  .glasses-row {
    display: flex;
    gap: 4px;
    font-size: 15px;
  }

  .glass-icon.filled {
    animation: popIn 0.2s ease;
  }

  .card-actions {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-top: 2px;
  }

  .btn-action {
    border: none;
    border-radius: 8px;
    padding: 5px 10px;
    font-size: 11px;
    font-weight: 600;
    cursor: pointer;
    transition: all 0.15s ease;
  }

  .water-btn {
    background: #3b82f6;
    color: #ffffff;
  }

  .water-btn:hover {
    background: #2563eb;
  }

  .stretch-btn {
    background: #10b981;
    color: #ffffff;
    width: 100%;
  }

  .stretch-btn:hover {
    background: #059669;
  }

  .wellness-tip {
    margin: 0;
    font-size: 11px;
    color: #78716c;
    line-height: 1.35;
  }

  .badge-pill {
    font-size: 9.5px;
    background: #f0fdf4;
    color: #16a34a;
    padding: 1px 6px;
    border-radius: 999px;
    font-weight: 600;
  }

  .btn-link {
    border: none;
    background: transparent;
    font-size: 10.5px;
    color: #78716c;
    cursor: pointer;
  }

  .btn-link:hover {
    color: #ff7a2e;
  }

  /* Ideation */
  .ideate-hero {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 4px 0;
  }

  .ideate-icon {
    font-size: 22px;
  }

  .ideate-desc {
    margin: 0;
    font-size: 11.5px;
    color: #57534e;
  }

  .spark-result-card {
    background: #fffdf5;
    border: 1px solid #fef08a;
    border-radius: 12px;
    padding: 8px 10px;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .spark-label {
    font-size: 10px;
    font-weight: 700;
    color: #ca8a04;
  }

  .spark-text {
    margin: 0;
    font-size: 12px;
    font-weight: 500;
    color: #292524;
    line-height: 1.4;
  }

  .spark-actions {
    display: flex;
    gap: 6px;
  }

  .prompt-chips {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .chip-label {
    font-size: 10px;
    color: #a8a29e;
    font-weight: 600;
  }

  .prompt-chip {
    text-align: left;
    border: 1px solid #e7e5e4;
    background: #fafaf9;
    border-radius: 8px;
    padding: 4px 8px;
    font-size: 10.5px;
    color: #57534e;
    cursor: pointer;
    transition: all 0.15s ease;
  }

  .prompt-chip:hover {
    border-color: #facc15;
    background: #fffdf5;
    color: #854d0e;
  }

  /* Mood Tab */
  .mood-tab-header {
    text-align: center;
  }

  .tab-badge {
    font-size: 9.5px;
    font-weight: 700;
    text-transform: uppercase;
    color: #ea580c;
    background: #fff0e6;
    display: inline-block;
    padding: 1px 8px;
    border-radius: 999px;
  }

  .mood-tab-title {
    margin: 4px 0 2px 0;
    font-size: 13.5px;
    color: #292524;
  }

  .mood-tab-subtitle {
    margin: 0 0 8px 0;
    font-size: 11px;
    color: #78716c;
  }

  .mood-pill-grid {
    display: grid;
    grid-template-columns: repeat(5, 1fr);
    gap: 4px;
  }

  .mood-select-pill {
    display: flex;
    flex-direction: column;
    align-items: center;
    border: 1px solid #e7e5e4;
    background: #fafaf9;
    border-radius: 10px;
    padding: 6px 2px;
    font-size: 10px;
    font-weight: 600;
    cursor: pointer;
    color: #44403c;
    transition: all 0.15s ease;
  }

  .mood-select-pill:hover,
  .mood-select-pill.active {
    border-color: #ff7a2e;
    background: #fff0e6;
    color: #ea580c;
  }

  .journal-history-box {
    display: flex;
    flex-direction: column;
    gap: 4px;
    margin-top: 4px;
  }

  .journal-hdr {
    font-size: 10px;
    font-weight: 700;
    color: #a8a29e;
    text-transform: uppercase;
  }

  .journal-card {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    background: #fafaf9;
    border: 1px solid #f0eeec;
    border-radius: 8px;
    padding: 5px 8px;
  }

  .j-emoji {
    font-size: 15px;
  }

  .j-body {
    flex: 1;
    display: flex;
    flex-direction: column;
  }

  .j-top {
    display: flex;
    justify-content: space-between;
    font-size: 10.5px;
    color: #292524;
  }

  .j-date {
    font-size: 9.5px;
    color: #a8a29e;
  }

  .j-note {
    margin: 2px 0 0 0;
    font-size: 10.5px;
    color: #78716c;
    font-style: italic;
  }

  /* Settings */
  .settings-pane {
    gap: 8px;
  }

  .setting-group {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .display-mode-card {
    display: flex;
    gap: 8px;
    align-items: center;
    justify-content: space-between;
    background: rgba(0, 0, 0, 0.03);
    padding: 8px 12px;
    border-radius: 10px;
    border: 1px solid rgba(0, 0, 0, 0.05);
  }

  .display-mode-title {
    font-weight: 600;
    font-size: 11.5px;
    color: #333;
  }

  .display-mode-desc {
    font-size: 10px;
    color: #777;
    margin-top: 1px;
  }

  .setting-label {
    font-size: 10.5px;
    font-weight: 600;
    color: #57534e;
  }

  .setting-input {
    border: 1px solid #e7e5e4;
    background: #fafaf9;
    border-radius: 8px;
    padding: 5px 8px;
    font-size: 11.5px;
    color: #292524;
    outline: none;
  }

  .setting-input:focus {
    border-color: #ff7a2e;
  }

  .setting-toggle-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 4px 0;
  }

  .settings-actions {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-top: 6px;
  }

  .btn-save {
    border: none;
    background: #ff7a2e;
    color: #ffffff;
    font-size: 11px;
    font-weight: 700;
    padding: 5px 14px;
    border-radius: 999px;
    cursor: pointer;
  }

  .lm-status-card {
    background: #fdfaf7;
    border: 1px solid #fed7aa;
    border-radius: 12px;
    padding: 10px;
    margin-top: 4px;
  }

  .mode-toggle-group {
    display: flex;
    gap: 6px;
    background: #f3f4f6;
    padding: 3px;
    border-radius: 8px;
    margin-bottom: 10px;
  }

  .mode-toggle-btn {
    flex: 1;
    border: none;
    background: transparent;
    padding: 5px 8px;
    font-size: 10px;
    font-weight: 600;
    color: #4b5563;
    border-radius: 6px;
    cursor: pointer;
    transition: all 0.15s ease;
  }

  .mode-toggle-btn.selected {
    background: #ffffff;
    color: #ff7a2e;
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.08);
  }

  .model-fields-sub {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .sub-field {
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  .sub-label {
    font-size: 10.5px;
    font-weight: 600;
    color: #4b5563;
  }

  .field-hint {
    font-size: 9.5px;
    color: #9ca3af;
  }

  .field-hint code {
    background: #f3f4f6;
    padding: 1px 4px;
    border-radius: 3px;
    color: #374151;
  }

  .compact-input {
    font-size: 11px !important;
    padding: 4px 8px !important;
  }

  .preset-pill-row {
    display: flex;
    gap: 5px;
    align-items: center;
    flex-wrap: wrap;
    margin-bottom: 2px;
  }

  .preset-pill {
    border: 1px solid #e5e7eb;
    background: #ffffff;
    border-radius: 999px;
    padding: 2px 8px;
    font-size: 10px;
    font-weight: 600;
    color: #4b5563;
    cursor: pointer;
    transition: all 0.15s ease;
  }

  .preset-pill:hover {
    border-color: #fed7aa;
    color: #ea580c;
  }

  .preset-pill.active {
    background: #fff7ed;
    border-color: #ff7a2e;
    color: #ea580c;
  }

  .status-badge {
    font-size: 10px;
    font-weight: 700;
    padding: 2px 8px;
    border-radius: 999px;
    background: #e5e7eb;
    color: #4b5563;
  }

  .status-badge.online {
    background: #dcfce7;
    color: #15803d;
  }

  .status-badge.offline {
    background: #fee2e2;
    color: #b91c1c;
  }

  .ping-output-box {
    margin-top: 8px;
    background: #ffffff;
    border: 1px solid #fed7aa;
    border-radius: 8px;
    padding: 6px 8px;
    max-height: 80px;
    overflow-y: auto;
  }

  .ping-output-box pre {
    margin: 0;
    font-family: inherit;
    font-size: 10.5px;
    color: #374151;
    white-space: pre-wrap;
    word-break: break-word;
  }

  .web-hero {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 6px 10px;
    background: #eff6ff;
    border: 1px solid #dbeafe;
    border-radius: 12px;
  }

  .web-icon {
    font-size: 20px;
  }

  .web-hero-text {
    display: flex;
    flex-direction: column;
  }

  .web-hero-title {
    font-size: 11.5px;
    font-weight: 700;
    color: #1e40af;
  }

  .web-hero-desc {
    font-size: 10px;
    color: #3b82f6;
  }

  .search-results-container {
    display: flex;
    flex-direction: column;
    gap: 6px;
    margin-top: 4px;
  }

  .search-meta-bar {
    display: flex;
    justify-content: space-between;
    align-items: center;
    font-size: 10.5px;
    color: #57534e;
    padding: 0 2px;
  }

  .source-pill {
    background: #ecfdf5;
    color: #059669;
    font-weight: 600;
  }

  .search-item-card {
    background: #ffffff;
    border: 1px solid #e7e5e4;
    border-radius: 10px;
    padding: 8px 10px;
    display: flex;
    flex-direction: column;
    gap: 4px;
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.03);
  }

  .search-item-title {
    font-size: 11.5px;
    font-weight: 700;
    color: #1d4ed8;
    text-decoration: none;
    line-height: 1.3;
  }

  .search-item-title:hover {
    text-decoration: underline;
  }

  .search-item-snippet {
    margin: 0;
    font-size: 10.5px;
    color: #44403c;
    line-height: 1.35;
  }

  .search-item-actions {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-top: 2px;
  }

  .btn-xs {
    border: 1px solid #cbd5e1;
    background: #f8fafc;
    color: #334155;
    border-radius: 6px;
    padding: 2px 6px;
    font-size: 9.5px;
    font-weight: 600;
    cursor: pointer;
    transition: all 0.15s ease;
  }

  .btn-xs:hover {
    background: #ffffff;
    border-color: #ff7a2e;
    color: #ea580c;
  }

  .search-item-domain {
    font-size: 9.5px;
    color: #94a3b8;
  }

  .fetch-result-card {
    background: #ffffff;
    border: 1px solid #dbeafe;
    border-radius: 10px;
    padding: 8px 10px;
    display: flex;
    flex-direction: column;
    gap: 4px;
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.04);
  }

  .fetch-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
  }

  .fetch-title {
    font-size: 11.5px;
    font-weight: 700;
    color: #1e3a8a;
  }

  .fetch-summary-box {
    background: #f0fdf4;
    border: 1px solid #bbf7d0;
    border-radius: 8px;
    padding: 6px 8px;
    font-size: 10.5px;
    color: #166534;
    line-height: 1.35;
  }

  .fetch-summary-box p {
    margin: 2px 0 0 0;
  }

  .fetch-preview-box {
    max-height: 100px;
    overflow-y: auto;
    background: #f8fafc;
    border: 1px solid #e2e8f0;
    border-radius: 6px;
    padding: 6px;
  }

  .fetch-preview-box pre {
    margin: 0;
    font-family: inherit;
    font-size: 10px;
    white-space: pre-wrap;
    word-break: break-word;
    color: #475569;
  }

  /* Wardrobe & Gamification styles */
  .wardrobe-pane {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .level-card {
    background: linear-gradient(135deg, #fdf2f8 0%, #fff1f2 100%);
    border: 1px solid #fbcfe8;
    border-radius: 16px;
    padding: 12px 14px;
    display: flex;
    flex-direction: column;
    gap: 6px;
    box-shadow: 0 2px 8px rgba(244, 114, 182, 0.08);
  }

  .level-card-top {
    display: flex;
    justify-content: space-between;
    align-items: center;
  }

  .level-title-group {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .level-pill {
    background: #ec4899;
    color: white;
    font-size: 10px;
    font-weight: 800;
    padding: 2px 6px;
    border-radius: 999px;
    letter-spacing: 0.3px;
  }

  .level-title-text {
    font-size: 12.5px;
    font-weight: 700;
    color: #831843;
  }

  .coins-badge {
    display: flex;
    align-items: center;
    gap: 3px;
    background: #fffbeb;
    border: 1px solid #fef3c7;
    padding: 3px 8px;
    border-radius: 999px;
  }

  .coin-icon {
    font-size: 13px;
  }

  .coin-count {
    font-size: 12px;
    font-weight: 800;
    color: #b45309;
  }

  .exp-bar-wrapper {
    height: 6px;
    background: rgba(244, 114, 182, 0.2);
    border-radius: 999px;
    overflow: hidden;
    margin-top: 2px;
  }

  .exp-bar-fill {
    height: 100%;
    background: linear-gradient(90deg, #ec4899, #f43f5e);
    border-radius: 999px;
    transition: width 0.3s ease;
  }

  .exp-labels {
    display: flex;
    justify-content: space-between;
    font-size: 9.5px;
    color: #9d174d;
    font-weight: 600;
  }

  .streak-row {
    display: flex;
    justify-content: space-between;
    align-items: center;
    font-size: 10.5px;
    color: #9f1239;
    padding-top: 4px;
    border-top: 1px dashed rgba(244, 114, 182, 0.3);
  }

  .recent-gain {
    font-size: 9.5px;
    color: #059669;
    font-weight: 700;
  }

  .accessories-section-header {
    display: flex;
    flex-direction: column;
    gap: 2px;
    margin-top: 4px;
  }

  .accessories-section-header .section-title {
    font-size: 12px;
    font-weight: 700;
    color: #334155;
  }

  .accessories-section-header .section-subtitle {
    font-size: 10px;
    color: #94a3b8;
  }

  .accessories-grid {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .accessory-card {
    background: #ffffff;
    border: 1px solid #f1f5f9;
    border-radius: 12px;
    padding: 8px 10px;
    display: flex;
    align-items: center;
    gap: 10px;
    transition: all 0.15s ease;
  }

  .accessory-card.equipped {
    border-color: #f472b6;
    background: #fff5f9;
  }

  .accessory-card.locked {
    opacity: 0.85;
  }

  .accessory-icon-wrap {
    position: relative;
    width: 38px;
    height: 38px;
    background: #f8fafc;
    border-radius: 10px;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .accessory-icon {
    font-size: 20px;
  }

  .equipped-tag {
    position: absolute;
    bottom: -2px;
    right: -2px;
    background: #ec4899;
    color: white;
    font-size: 7.5px;
    font-weight: 800;
    padding: 1px 3px;
    border-radius: 4px;
  }

  .accessory-info {
    flex: 1;
    min-width: 0;
  }

  .accessory-name-row {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .accessory-name {
    font-size: 11.5px;
    font-weight: 700;
    color: #1e293b;
  }

  .accessory-price {
    font-size: 10px;
    font-weight: 700;
    color: #d97706;
  }

  .accessory-desc {
    font-size: 10px;
    color: #64748b;
    margin: 1px 0 0 0;
    line-height: 1.25;
  }

  .cosmetic-btn {
    border: 1px solid #cbd5e1;
    background: #f8fafc;
    color: #475569;
    font-size: 10.5px;
    font-weight: 700;
    padding: 5px 9px;
    border-radius: 8px;
    cursor: pointer;
    transition: all 0.15s ease;
    white-space: nowrap;
    font-family: inherit;
  }

  .cosmetic-btn:hover:not(:disabled) {
    background: #f1f5f9;
  }

  .cosmetic-btn.equipped-btn {
    background: #fdf2f8;
    color: #db2777;
    border-color: #fbcfe8;
  }

  .cosmetic-btn.unlock-btn {
    background: #fef3c7;
    color: #b45309;
    border-color: #fde68a;
  }

  .cosmetic-btn:disabled {
    opacity: 0.5;
    cursor: default;
  }

  /* Focus / Pomodoro styles */
  .focus-pane {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
  }

  .focus-card {
    width: 100%;
    background: #ffffff;
    border: 1px solid #fee2e2;
    border-radius: 18px;
    padding: 16px 14px 14px;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
    box-shadow: 0 4px 14px rgba(239, 68, 68, 0.06);
  }

  .focus-mode-badge {
    font-size: 10px;
    font-weight: 800;
    letter-spacing: 0.8px;
    color: #dc2626;
    background: #fee2e2;
    padding: 3px 10px;
    border-radius: 999px;
  }

  .focus-mode-badge.break {
    color: #059669;
    background: #d1fae5;
  }

  .focus-timer-display {
    font-size: 44px;
    font-weight: 900;
    font-variant-numeric: tabular-nums;
    color: #1e293b;
    line-height: 1;
    letter-spacing: -1px;
    margin: 4px 0;
    transition: opacity 0.2s ease;
  }

  .focus-timer-display.paused {
    opacity: 0.45;
  }

  .focus-current-task {
    font-size: 11.5px;
    color: #475569;
    background: #f8fafc;
    border: 1px solid #e2e8f0;
    padding: 4px 10px;
    border-radius: 8px;
    max-width: 90%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .focus-task-label {
    font-weight: 700;
    color: #94a3b8;
    margin-right: 4px;
  }

  .focus-task-name {
    font-weight: 600;
  }

  .duration-presets {
    display: flex;
    gap: 6px;
    width: 100%;
    justify-content: center;
  }

  .preset-pill {
    background: #f1f5f9;
    border: 1px solid #e2e8f0;
    color: #475569;
    font-size: 11px;
    font-weight: 700;
    padding: 5px 9px;
    border-radius: 8px;
    cursor: pointer;
    transition: all 0.15s ease;
    font-family: inherit;
  }

  .preset-pill:hover {
    background: #e2e8f0;
  }

  .preset-pill.active {
    background: #ef4444;
    color: #ffffff;
    border-color: #dc2626;
  }

  .focus-input-group {
    width: 100%;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .quick-tasks-row {
    display: flex;
    align-items: center;
    gap: 4px;
    overflow-x: auto;
    width: 100%;
  }

  .quick-tasks-label {
    font-size: 10px;
    color: #94a3b8;
    white-space: nowrap;
  }

  .quick-task-chip {
    font-size: 10px;
    background: #f8fafc;
    border: 1px solid #e2e8f0;
    color: #64748b;
    border-radius: 6px;
    padding: 2px 6px;
    cursor: pointer;
    white-space: nowrap;
    max-width: 120px;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .quick-task-chip:hover {
    background: #fee2e2;
    color: #dc2626;
  }

  .focus-controls {
    display: flex;
    gap: 8px;
    width: 100%;
  }

  .focus-btn-action {
    flex: 1;
    padding: 10px;
    border-radius: 12px;
    font-size: 12px;
    font-weight: 800;
    border: none;
    cursor: pointer;
    transition: all 0.15s ease;
    font-family: inherit;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
  }

  .focus-btn-action.start,
  .focus-btn-action.resume {
    background: linear-gradient(135deg, #ef4444, #f87171);
    color: white;
    box-shadow: 0 4px 12px rgba(239, 68, 68, 0.3);
  }

  .focus-btn-action.pause {
    background: #fef3c7;
    color: #b45309;
    border: 1px solid #fde68a;
  }

  .focus-btn-action.stop {
    background: #f1f5f9;
    color: #64748b;
    border: 1px solid #e2e8f0;
  }

  .focus-btn-action.skip {
    background: #ecfdf5;
    color: #047857;
    border: 1px solid #a7f3d0;
  }

  .focus-btn-action:hover {
    transform: translateY(-1px);
  }

  .focus-stats-row {
    display: flex;
    gap: 12px;
    width: 100%;
    justify-content: space-around;
    padding-top: 8px;
    border-top: 1px dashed #f1f5f9;
  }

  .stat-pill {
    display: flex;
    align-items: center;
    gap: 4px;
    font-size: 11px;
    color: #64748b;
  }

  .stat-icon {
    font-size: 13px;
  }

  .briefing-pill-btn {
    background: #fff7ed;
    color: #c2410c;
    border: 1px solid #fed7aa;
    font-size: 10.5px;
    font-weight: 700;
    padding: 2px 8px;
    border-radius: 8px;
    cursor: pointer;
    transition: all 0.15s ease;
  }

  .briefing-pill-btn:hover {
    background: #ffedd5;
    transform: translateY(-1px);
  }

  /* Soundscape Card */
  .soundscape-card {
    background: #ffffff;
    border-radius: 16px;
    padding: 12px 14px;
    box-shadow: 0 4px 14px rgba(0, 0, 0, 0.04);
    border: 1px solid rgba(0, 0, 0, 0.05);
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin-top: 10px;
  }

  .soundscape-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
  }

  .soundscape-title {
    font-size: 12px;
    font-weight: 700;
    color: #1e293b;
  }

  .soundscape-toggle-btn {
    background: #f1f5f9;
    border: 1px solid #cbd5e1;
    border-radius: 999px;
    padding: 3px 10px;
    font-size: 11px;
    font-weight: 700;
    color: #475569;
    cursor: pointer;
    transition: all 0.15s ease;
  }

  .soundscape-toggle-btn.playing {
    background: linear-gradient(135deg, #10b981, #059669);
    border-color: #059669;
    color: #ffffff;
  }

  .soundscape-presets {
    display: flex;
    gap: 6px;
  }

  .soundscape-preset-btn {
    flex: 1;
    background: #f8fafc;
    border: 1px solid #e2e8f0;
    border-radius: 10px;
    padding: 5px 6px;
    font-size: 10.5px;
    font-weight: 600;
    color: #64748b;
    cursor: pointer;
    transition: all 0.15s ease;
    text-align: center;
  }

  .soundscape-preset-btn.active {
    background: #eff6ff;
    border-color: #93c5fd;
    color: #1d4ed8;
    font-weight: 700;
  }

  .soundscape-volume-row {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 11px;
    color: #64748b;
  }

  .volume-slider {
    flex: 1;
    accent-color: #3b82f6;
  }

  .volume-pct {
    font-weight: 700;
    min-width: 28px;
    text-align: right;
  }

  /* Episodic Memory Pane */
  .memory-pane {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .memory-header-card {
    background: #ffffff;
    border-radius: 16px;
    padding: 12px 14px;
    box-shadow: 0 4px 14px rgba(0, 0, 0, 0.04);
    border: 1px solid rgba(0, 0, 0, 0.05);
  }

  .btn-clear-memories {
    background: #fff1f2;
    color: #e11d48;
    border: 1px solid #fecdd3;
    border-radius: 8px;
    font-size: 10.5px;
    font-weight: 700;
    padding: 3px 8px;
    cursor: pointer;
    transition: all 0.15s ease;
  }

  .btn-clear-memories:hover {
    background: #ffe4e6;
  }

  .memory-cat-select {
    padding: 6px 8px;
    border-radius: 10px;
    border: 1px solid #e2e8f0;
    font-size: 11px;
    font-weight: 600;
    background: #f8fafc;
    color: #334155;
  }

  .memory-input {
    flex: 1;
    font-size: 11.5px;
    padding: 6px 10px;
    border-radius: 10px;
    border: 1px solid #e2e8f0;
  }

  .btn-add-memory {
    background: linear-gradient(135deg, #ff7aa8, #ec4899);
    color: white;
    border: none;
    padding: 6px 12px;
    border-radius: 10px;
    font-size: 11px;
    font-weight: 700;
    cursor: pointer;
    white-space: nowrap;
    transition: transform 0.15s ease;
  }

  .btn-add-memory:hover {
    transform: scale(1.02);
  }

  .memory-filter-row {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .memory-search {
    font-size: 11px;
    padding: 6px 10px;
    border-radius: 10px;
    border: 1px solid #e2e8f0;
  }

  .memory-category-pills {
    display: flex;
    gap: 4px;
    overflow-x: auto;
    padding-bottom: 2px;
  }

  .memory-cat-pill {
    background: #f1f5f9;
    border: 1px solid #e2e8f0;
    border-radius: 999px;
    padding: 3px 8px;
    font-size: 10px;
    font-weight: 600;
    color: #64748b;
    cursor: pointer;
    white-space: nowrap;
    text-transform: capitalize;
  }

  .memory-cat-pill.active {
    background: #ff7aa8;
    border-color: #ff7aa8;
    color: white;
  }

  .memories-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .memory-item-card {
    background: #ffffff;
    border-radius: 14px;
    padding: 10px 12px;
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.04);
    border: 1px solid rgba(0, 0, 0, 0.05);
  }

  .memory-card-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 4px;
  }

  .memory-tag-badge {
    font-size: 9px;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.4px;
    padding: 1px 6px;
    border-radius: 6px;
  }

  .memory-tag-badge.fact {
    background: #e0f2fe;
    color: #0369a1;
  }
  .memory-tag-badge.preference {
    background: #fdf2f8;
    color: #db2777;
  }
  .memory-tag-badge.project {
    background: #fef3c7;
    color: #b45309;
  }
  .memory-tag-badge.habit {
    background: #dcfce7;
    color: #15803d;
  }
  .memory-tag-badge.achievement {
    background: #ede9fe;
    color: #6d28d9;
  }

  .memory-card-actions {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .memory-recalled-text {
    font-size: 9.5px;
    color: #94a3b8;
    font-weight: 600;
  }

  .memory-content-text {
    font-size: 12px;
    line-height: 1.4;
    color: #1e293b;
    margin: 4px 0;
  }

  .memory-tags-row {
    display: flex;
    gap: 4px;
    flex-wrap: wrap;
    margin-top: 4px;
  }

  .memory-inline-tag {
    font-size: 9.5px;
    color: #ff7aa8;
    background: rgba(255, 122, 168, 0.08);
    padding: 1px 5px;
    border-radius: 4px;
    font-weight: 600;
  }
</style>
