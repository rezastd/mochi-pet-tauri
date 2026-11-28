<script lang="ts">
  import { notesStore } from '../../lib/assistant';
  import { profileStore } from '../../lib/profile';
  import { mood } from '../../lib/mood';

  export let noteFilter: 'all' | 'note' | 'idea' = 'all';

  let noteInput = '';
  let noteCategory: 'note' | 'idea' = 'note';

  function handleAddNote() {
    if (!noteInput.trim()) return;
    notesStore.addNote(noteInput, noteCategory);
    noteInput = '';
    mood.setHappy();
  }

  $: filteredNotes = $notesStore.filter((n) => (noteFilter === 'all' ? true : n.category === noteFilter));
</script>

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
