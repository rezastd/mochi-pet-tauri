<script lang="ts">
  import { createEventDispatcher } from 'svelte';
  import './drawer/drawer.css';
  import NotesTab from './drawer/NotesTab.svelte';
  import TasksTab from './drawer/TasksTab.svelte';
  import FocusTab from './drawer/FocusTab.svelte';
  import WardrobeTab from './drawer/WardrobeTab.svelte';
  import WellnessTab from './drawer/WellnessTab.svelte';
  import IdeateTab from './drawer/IdeateTab.svelte';
  import WebTab from './drawer/WebTab.svelte';
  import MoodTab from './drawer/MoodTab.svelte';
  import MemoryTab from './drawer/MemoryTab.svelte';
  import SettingsTab from './drawer/SettingsTab.svelte';

  export let activeTab:
    | 'notes'
    | 'tasks'
    | 'focus'
    | 'wardrobe'
    | 'wellness'
    | 'ideate'
    | 'web'
    | 'mood'
    | 'memory'
    | 'settings' = 'notes';
  export let isFullscreenHeight = false;

  const dispatch = createEventDispatcher();
  let noteFilter: 'all' | 'note' | 'idea' = 'all';

  function close() {
    dispatch('close');
  }
</script>

<div class="drawer-container">
  <div class="drawer-header">
    <div class="nav-tabs">
      <button class="tab-btn" class:active={activeTab === 'notes'} on:click={() => (activeTab = 'notes')} title="Notes & Ideas">
        📝 Notes
      </button>
      <button class="tab-btn" class:active={activeTab === 'tasks'} on:click={() => (activeTab = 'tasks')} title="Tasks">
        ✅ Tasks
      </button>
      <button class="tab-btn" class:active={activeTab === 'focus'} on:click={() => (activeTab = 'focus')} title="Pomodoro & Focus Timer">
        🍅 Focus
      </button>
      <button class="tab-btn" class:active={activeTab === 'wardrobe'} on:click={() => (activeTab = 'wardrobe')} title="Level, Rewards & 3D Accessories">
        🎀 Wardrobe
      </button>
      <button class="tab-btn" class:active={activeTab === 'wellness'} on:click={() => (activeTab = 'wellness')} title="Drink & Stretch">
        💧 Care
      </button>
      <button class="tab-btn" class:active={activeTab === 'ideate'} on:click={() => (activeTab = 'ideate')} title="Ideation">
        💡 Ideas
      </button>
      <button class="tab-btn" class:active={activeTab === 'web'} on:click={() => (activeTab = 'web')} title="Search Web & Fetch URLs">
        🌐 Web
      </button>
      <button class="tab-btn" class:active={activeTab === 'mood'} on:click={() => (activeTab = 'mood')} title="End-of-Work Mood Check-in">
        🌅 Mood
      </button>
      <button class="tab-btn" class:active={activeTab === 'memory'} on:click={() => (activeTab = 'memory')} title="Long-Term Episodic Memory">
        🧠 Memory
      </button>
      <button class="tab-btn icon-only" class:active={activeTab === 'settings'} on:click={() => (activeTab = 'settings')} title="Settings">
        ⚙️
      </button>
    </div>

    <button class="close-btn" on:click={close} title="Close Assistant Drawer">✕</button>
  </div>

  <div class="drawer-body">
    {#if activeTab === 'notes'}
      <NotesTab bind:noteFilter />
    {:else if activeTab === 'tasks'}
      <TasksTab on:openMorningBriefing={() => dispatch('openMorningBriefing')} />
    {:else if activeTab === 'focus'}
      <FocusTab />
    {:else if activeTab === 'wardrobe'}
      <WardrobeTab />
    {:else if activeTab === 'wellness'}
      <WellnessTab />
    {:else if activeTab === 'ideate'}
      <IdeateTab
        on:savedToIdeas={() => {
          activeTab = 'notes';
          noteFilter = 'idea';
        }}
      />
    {:else if activeTab === 'web'}
      <WebTab />
    {:else if activeTab === 'mood'}
      <MoodTab />
    {:else if activeTab === 'memory'}
      <MemoryTab />
    {:else if activeTab === 'settings'}
      <SettingsTab
        {isFullscreenHeight}
        on:toggleFullscreenHeight={() => dispatch('toggleFullscreenHeight')}
        on:close={close}
      />
    {/if}
  </div>
</div>
