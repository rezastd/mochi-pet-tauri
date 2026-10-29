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

  export let activeTab: 'notes' | 'tasks' | 'wellness' | 'ideate' | 'web' | 'mood' | 'settings' = 'notes';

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
  let editDefaultSearchEngine: 'auto' | 'bing' | 'wikipedia' = $profileStore.defaultSearchEngine || 'auto';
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
    brainstormResult = 'Brainstorming with LFM3... 💡';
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
      speakText(`Here's an idea brainstormed with LFM3!`);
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
          {#if completedTasks > 0}
            <button class="link-btn" on:click={tasksStore.clearCompleted}>Clear completed</button>
          {/if}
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
          <button class="btn-sm" on:click={handleGenerateIdea}>Spark ✨</button>
        </div>

        {#if brainstormResult}
          <div class="spark-result-card">
            <div class="spark-label">✨ {$profileStore.petName}'s Spark:</div>
            <p class="spark-text">{brainstormResult}</p>
            <div class="spark-actions">
              <button class="btn-sm primary" on:click={saveBrainstormAsIdea}>Save to Ideas 💡</button>
              <button class="btn-sm" on:click={handleGenerateIdea}>Another Spark 🔄</button>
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
              <button class="btn-sm primary" on:click={() => handleSummarizeResult(webFetchResult.url)}>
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

    <!-- TAB: SETTINGS -->
    {:else if activeTab === 'settings'}
      <div class="tab-pane settings-pane">
        <div class="setting-group">
          <span class="setting-label">Companion Character</span>
          <AvatarPicker
            value={$profileStore.avatar}
            on:change={(e) => profileStore.updateProfile({ avatar: e.detail })}
          />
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
              <option value="auto">Auto (Bing Web Scraper + Live Weather + Wikipedia)</option>
              <option value="bing">Bing (Global Web Search, Zero API Key Needed)</option>
              <option value="wikipedia">Wikipedia (Encyclopedia & Fast Summaries)</option>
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
</style>
