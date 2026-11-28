<script lang="ts">
  import { memoryStore, type MemoryCategory } from '../../lib/memory';
  import { profileStore } from '../../lib/profile';
  import { playLevelUpSound } from '../../lib/soundFx';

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
</script>

<div class="tab-pane memory-pane">
  <div class="memory-header-card">
    <div style="display: flex; justify-content: space-between; align-items: center;">
      <div>
        <div class="tab-badge">🧠 Long-Term Memory</div>
        <h4 style="margin: 4px 0; font-size: 15px; color: #2d1820;">Things {$profileStore.petName} Remembers</h4>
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
