<script lang="ts">
  import { createEventDispatcher } from 'svelte';
  import {
    moodTrackerStore,
    MOOD_CONFIG,
    type UserMoodRating,
    type UserMoodEntry,
  } from '../lib/moodTracker';
  import { profileStore } from '../lib/profile';
  import { speakText } from '../lib/audio';
  import { mood } from '../lib/mood';

  const dispatch = createEventDispatcher();

  let selectedRating: UserMoodRating = 'calm';
  let reflectionNote = '';
  let showHistory = false;
  let savedSuccess = false;

  const ratings: UserMoodRating[] = ['great', 'calm', 'tired', 'stressed', 'overwhelmed'];

  function handleSave() {
    const entry = moodTrackerStore.logMood(selectedRating, reflectionNote);
    const cfg = MOOD_CONFIG[selectedRating];
    const reply = `Logged your mood as ${cfg.emoji} ${cfg.label}! ${cfg.empatheticResponse}`;
    speakText(reply);
    savedSuccess = true;
    dispatch('logged', entry);

    setTimeout(() => {
      dispatch('close');
    }, 1800);
  }

  function close() {
    dispatch('close');
  }
</script>

<div class="mood-overlay">
  <div class="mood-card">
    <div class="card-header">
      <div class="header-pill">🌅 End-of-Work Check-in</div>
      <button class="close-icon-btn" on:click={close} title="Close">✕</button>
    </div>

    {#if savedSuccess}
      <div class="success-view">
        <div class="success-emoji">{MOOD_CONFIG[selectedRating].emoji}</div>
        <h3 class="success-title">Reflection Saved!</h3>
        <p class="success-msg">{MOOD_CONFIG[selectedRating].empatheticResponse}</p>
        <div class="success-points">+20 Affection ❤️</div>
      </div>
    {:else}
      <div class="checkin-content">
        <h2 class="question-title">How's today going, {$profileStore.userName}?</h2>
        <p class="question-subtitle">How do you feel as you wrap up work today?</p>

        <!-- Mood Rating Grid -->
        <div class="moods-grid">
          {#each ratings as r}
            {@const cfg = MOOD_CONFIG[r]}
            <button
              type="button"
              class="mood-btn"
              class:selected={selectedRating === r}
              on:click={() => (selectedRating = r)}
            >
              <span class="mood-emoji">{cfg.emoji}</span>
              <span class="mood-label">{cfg.label}</span>
            </button>
          {/each}
        </div>

        <!-- Selected Mood Preview Quote -->
        <div class="empathy-box">
          <p class="empathy-text">{MOOD_CONFIG[selectedRating].empatheticResponse}</p>
        </div>

        <!-- Reflection Note Input -->
        <div class="note-input-wrapper">
          <input
            type="text"
            bind:value={reflectionNote}
            placeholder="Add a quick note or reflection (optional)..."
            class="note-input"
            on:keydown={(e) => e.key === 'Enter' && handleSave()}
          />
        </div>

        <!-- Action buttons -->
        <div class="card-actions">
          <button type="button" class="history-toggle-btn" on:click={() => (showHistory = !showHistory)}>
            {showHistory ? 'Hide Journal' : '📖 View Past Logs'}
          </button>
          <button type="button" class="btn-save-mood" on:click={handleSave}>
            Log Mood 🌅
          </button>
        </div>

        <!-- Mood History Journal Drawer -->
        {#if showHistory}
          <div class="history-drawer">
            <div class="history-title">Your Reflection History</div>
            {#if $moodTrackerStore.length === 0}
              <div class="empty-history">No reflections yet. This is your first! ✨</div>
            {:else}
              <div class="history-list">
                {#each $moodTrackerStore as entry (entry.id)}
                  <div class="history-item">
                    <span class="hist-emoji">{entry.emoji}</span>
                    <div class="hist-info">
                      <div class="hist-top">
                        <strong>{entry.label}</strong>
                        <span class="hist-date">{entry.dateStr}</span>
                      </div>
                      {#if entry.note}
                        <p class="hist-note">"{entry.note}"</p>
                      {/if}
                    </div>
                  </div>
                {/each}
              </div>
            {/if}
          </div>
        {/if}
      </div>
    {/if}
  </div>
</div>

<style>
  .mood-overlay {
    position: absolute;
    inset: 0;
    z-index: 90;
    background: rgba(0, 0, 0, 0.4);
    backdrop-filter: blur(10px);
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 12px;
    -webkit-app-region: no-drag;
  }

  .mood-card {
    width: 100%;
    max-width: 330px;
    max-height: 420px;
    background: rgba(255, 255, 255, 0.98);
    border: 1px solid rgba(0, 0, 0, 0.08);
    border-radius: 20px;
    padding: 14px;
    box-shadow: 0 16px 36px rgba(0, 0, 0, 0.2);
    display: flex;
    flex-direction: column;
    overflow-y: auto;
    animation: popIn 0.2s cubic-bezier(0.34, 1.56, 0.64, 1);
  }

  @keyframes popIn {
    0% { transform: scale(0.93); opacity: 0; }
    100% { transform: scale(1); opacity: 1; }
  }

  .card-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 8px;
  }

  .header-pill {
    font-size: 10px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: #ea580c;
    background: #fff0e6;
    padding: 2px 8px;
    border-radius: 999px;
  }

  .close-icon-btn {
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
  }

  .checkin-content {
    display: flex;
    flex-direction: column;
    text-align: center;
  }

  .question-title {
    margin: 0;
    font-size: 15px;
    font-weight: 700;
    color: #292524;
  }

  .question-subtitle {
    margin: 3px 0 10px 0;
    font-size: 11.5px;
    color: #78716c;
  }

  .moods-grid {
    display: grid;
    grid-template-columns: repeat(5, 1fr);
    gap: 6px;
    margin-bottom: 10px;
  }

  .mood-btn {
    display: flex;
    flex-direction: column;
    align-items: center;
    padding: 8px 4px;
    border-radius: 12px;
    border: 1.5px solid #e7e5e4;
    background: #fafaf9;
    cursor: pointer;
    transition: all 0.15s ease;
  }

  .mood-btn:hover {
    transform: translateY(-2px);
    background: #ffffff;
    border-color: #ff7a2e;
  }

  .mood-btn.selected {
    border-color: #ff7a2e;
    background: #fff0e6;
    box-shadow: 0 4px 12px rgba(255, 122, 46, 0.2);
    transform: scale(1.05);
  }

  .mood-emoji {
    font-size: 22px;
    line-height: 1;
    margin-bottom: 3px;
  }

  .mood-label {
    font-size: 10px;
    font-weight: 600;
    color: #44403c;
  }

  .empathy-box {
    background: #fdfaf7;
    border: 1px solid #f5ebe1;
    border-radius: 10px;
    padding: 6px 10px;
    margin-bottom: 10px;
  }

  .empathy-text {
    margin: 0;
    font-size: 11px;
    color: #57534e;
    line-height: 1.35;
    font-style: italic;
  }

  .note-input-wrapper {
    margin-bottom: 10px;
  }

  .note-input {
    width: 100%;
    box-sizing: border-box;
    border: 1px solid #e7e5e4;
    background: #fafaf9;
    border-radius: 10px;
    padding: 7px 10px;
    font-size: 11.5px;
    color: #292524;
    outline: none;
  }

  .note-input:focus {
    border-color: #ff7a2e;
    background: #ffffff;
  }

  .card-actions {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .history-toggle-btn {
    border: none;
    background: transparent;
    font-size: 11px;
    font-weight: 600;
    color: #78716c;
    cursor: pointer;
    padding: 0;
  }

  .history-toggle-btn:hover {
    color: #ff7a2e;
  }

  .btn-save-mood {
    border: none;
    background: #ff7a2e;
    color: #ffffff;
    font-size: 11.5px;
    font-weight: 700;
    padding: 6px 16px;
    border-radius: 999px;
    cursor: pointer;
    box-shadow: 0 4px 12px rgba(255, 122, 46, 0.3);
    transition: all 0.15s ease;
  }

  .btn-save-mood:hover {
    background: #ea580c;
    transform: translateY(-1px);
  }

  /* History Drawer */
  .history-drawer {
    margin-top: 10px;
    border-top: 1px solid #e7e5e4;
    padding-top: 8px;
    text-align: left;
  }

  .history-title {
    font-size: 10px;
    font-weight: 700;
    text-transform: uppercase;
    color: #a8a29e;
    margin-bottom: 6px;
  }

  .history-list {
    display: flex;
    flex-direction: column;
    gap: 6px;
    max-height: 120px;
    overflow-y: auto;
  }

  .history-item {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    background: #fafaf9;
    border: 1px solid #f0eeec;
    border-radius: 8px;
    padding: 5px 8px;
  }

  .hist-emoji {
    font-size: 16px;
  }

  .hist-info {
    flex: 1;
    display: flex;
    flex-direction: column;
  }

  .hist-top {
    display: flex;
    justify-content: space-between;
    font-size: 10.5px;
    color: #292524;
  }

  .hist-date {
    font-size: 9.5px;
    color: #a8a29e;
  }

  .hist-note {
    margin: 2px 0 0 0;
    font-size: 10.5px;
    color: #78716c;
    font-style: italic;
  }

  .empty-history {
    font-size: 11px;
    color: #a8a29e;
    text-align: center;
    padding: 8px 0;
  }

  /* Success View */
  .success-view {
    display: flex;
    flex-direction: column;
    align-items: center;
    padding: 16px 8px;
    text-align: center;
  }

  .success-emoji {
    font-size: 40px;
    margin-bottom: 6px;
  }

  .success-title {
    margin: 0;
    font-size: 16px;
    font-weight: 700;
    color: #292524;
  }

  .success-msg {
    margin: 6px 0 10px 0;
    font-size: 12px;
    color: #57534e;
    line-height: 1.4;
  }

  .success-points {
    font-size: 11px;
    font-weight: 700;
    color: #ec4899;
    background: #fdf2f8;
    padding: 3px 10px;
    border-radius: 999px;
  }
</style>
