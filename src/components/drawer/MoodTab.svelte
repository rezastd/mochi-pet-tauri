<script lang="ts">
  import { moodTrackerStore, MOOD_CONFIG, type UserMoodRating } from '../../lib/moodTracker';
  import { profileStore } from '../../lib/profile';
  import { speakText } from '../../lib/audio';

  let selectedMoodRating: UserMoodRating = 'calm';
  let moodReflectionInput = '';
  const moodRatings: UserMoodRating[] = ['great', 'calm', 'tired', 'stressed', 'overwhelmed'];

  function handleLogMood() {
    moodTrackerStore.logMood(selectedMoodRating, moodReflectionInput);
    const cfg = MOOD_CONFIG[selectedMoodRating];
    speakText(`Logged your mood as ${cfg.emoji} ${cfg.label}! ${cfg.empatheticResponse}`);
    moodReflectionInput = '';
  }
</script>

<div class="tab-pane">
  <div class="mood-tab-header">
    <div class="tab-badge">🌅 Work Wrap-Up</div>
    <h4 class="mood-tab-title">How's today going, {$profileStore.userName}?</h4>
    <p class="mood-tab-subtitle">Take a moment to check in with how you feel.</p>
  </div>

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
