<script lang="ts">
  import { createEventDispatcher } from 'svelte';
  import { profileStore } from '../lib/profile';
  import { tasksStore, wellnessStore } from '../lib/assistant';
  import { focusStore } from '../lib/focus';
  import { speakText } from '../lib/audio';
  import type { MorningBriefingData } from '../lib/morningBriefing';

  export let briefing: MorningBriefingData;

  const dispatch = createEventDispatcher<{
    close: void;
    startFocus: void;
  }>();

  let waterAdded = false;

  function handleWater() {
    wellnessStore.logWater(1);
    waterAdded = true;
    speakText(`Hydration logged! Way to start the morning, ${$profileStore.userName}! 💧`);
  }

  function handleStartFocus() {
    focusStore.start(25, briefing.pendingTasks[0] || 'Morning Focus');
    dispatch('startFocus');
    dispatch('close');
  }

  function close() {
    dispatch('close');
  }
</script>

<div class="briefing-overlay">
  <div class="briefing-card">
    <div class="card-header">
      <div class="header-pill">🌅 Morning Briefing</div>
      <button class="close-icon-btn" on:click={close} title="Close">✕</button>
    </div>

    <div class="briefing-body">
      <div class="date-badge">{briefing.dateStr}</div>
      <h2 class="greeting-title">Good morning, {$profileStore.userName}! ⛅</h2>

      <!-- Weather Card -->
      <div class="weather-box">
        <div class="weather-top">
          <span class="weather-city">📍 {briefing.city}</span>
          <span class="weather-temp">{briefing.temperature}</span>
        </div>
        <p class="weather-desc">{briefing.weatherSummary}</p>
      </div>

      <!-- Pending Tasks Box -->
      <div class="tasks-box">
        <div class="tasks-header">
          <span class="tasks-title">📝 Today's Queue ({briefing.totalTasksCount})</span>
        </div>
        {#if briefing.pendingTasks.length === 0}
          <p class="empty-tasks">✨ All clear! No pending tasks right now.</p>
        {:else}
          <div class="tasks-list">
            {#each briefing.pendingTasks.slice(0, 3) as task}
              <div class="task-item">
                <span class="bullet">•</span>
                <span class="task-text">{task}</span>
              </div>
            {/each}
            {#if briefing.pendingTasks.length > 3}
              <span class="more-tasks">+{briefing.pendingTasks.length - 3} more in your drawer</span>
            {/if}
          </div>
        {/if}
      </div>

      <!-- Mindful Spark / Quote -->
      <div class="quote-box">
        <span class="quote-icon">💡</span>
        <p class="quote-text">{briefing.quote}</p>
      </div>

      <!-- Quick Action Buttons -->
      <div class="action-buttons">
        <button
          type="button"
          class="action-btn water-btn"
          disabled={waterAdded}
          on:click={handleWater}
        >
          {waterAdded ? '💧 Water Logged!' : '💧 Drink Water'}
        </button>

        <button
          type="button"
          class="action-btn focus-btn"
          on:click={handleStartFocus}
        >
          🍅 Start 25m Focus
        </button>
      </div>

      <button type="button" class="dismiss-btn" on:click={close}>
        Let's do this! ✨
      </button>
    </div>
  </div>
</div>

<style>
  .briefing-overlay {
    position: fixed;
    top: 0;
    left: 0;
    width: 100vw;
    height: 100vh;
    background: rgba(20, 16, 24, 0.65);
    backdrop-filter: blur(8px);
    -webkit-backdrop-filter: blur(8px);
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 9999;
    padding: 16px;
    animation: fadeIn 0.25s ease-out;
  }

  .briefing-card {
    background: linear-gradient(175deg, #ffffff 0%, #fff6f8 100%);
    border: 1.5px solid rgba(255, 182, 193, 0.6);
    border-radius: 24px;
    padding: 20px 20px 18px;
    width: 100%;
    max-width: 330px;
    box-shadow: 0 16px 40px rgba(0, 0, 0, 0.22);
    animation: slideUp 0.3s cubic-bezier(0.16, 1, 0.3, 1);
  }

  .card-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 12px;
  }

  .header-pill {
    font-size: 11.5px;
    font-weight: 700;
    color: #e06d53;
    background: #ffebe6;
    padding: 4px 10px;
    border-radius: 999px;
    letter-spacing: 0.2px;
  }

  .close-icon-btn {
    background: none;
    border: none;
    font-size: 15px;
    color: #9c8a86;
    cursor: pointer;
    width: 28px;
    height: 28px;
    display: flex;
    align-items: center;
    justify-content: center;
    border-radius: 50%;
    transition: all 0.15s ease;
  }

  .close-icon-btn:hover {
    background: rgba(0, 0, 0, 0.06);
    color: #333;
  }

  .briefing-body {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .date-badge {
    font-size: 11px;
    font-weight: 600;
    color: #b08d85;
    text-transform: uppercase;
    letter-spacing: 0.5px;
  }

  .greeting-title {
    font-size: 17px;
    font-weight: 800;
    color: #2e2624;
    margin: -4px 0 2px 0;
    line-height: 1.25;
  }

  .weather-box {
    background: rgba(255, 255, 255, 0.9);
    border: 1px solid rgba(255, 200, 210, 0.6);
    border-radius: 14px;
    padding: 10px 12px;
    box-shadow: 0 2px 6px rgba(0, 0, 0, 0.03);
  }

  .weather-top {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 4px;
  }

  .weather-city {
    font-size: 11.5px;
    font-weight: 700;
    color: #554440;
  }

  .weather-temp {
    font-size: 14px;
    font-weight: 800;
    color: #e06d53;
  }

  .weather-desc {
    font-size: 11px;
    color: #7a6864;
    margin: 0;
    line-height: 1.3;
  }

  .tasks-box {
    background: rgba(255, 255, 255, 0.9);
    border: 1px solid rgba(255, 200, 210, 0.6);
    border-radius: 14px;
    padding: 10px 12px;
  }

  .tasks-header {
    display: flex;
    justify-content: space-between;
    margin-bottom: 6px;
  }

  .tasks-title {
    font-size: 11.5px;
    font-weight: 700;
    color: #554440;
  }

  .empty-tasks {
    font-size: 11.5px;
    color: #8b7974;
    margin: 0;
    font-style: italic;
  }

  .tasks-list {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .task-item {
    display: flex;
    align-items: flex-start;
    gap: 6px;
    font-size: 11.5px;
    color: #3f3330;
    line-height: 1.3;
  }

  .bullet {
    color: #ff7aa8;
    font-weight: bold;
  }

  .task-text {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .more-tasks {
    font-size: 10px;
    color: #a08c87;
    margin-top: 2px;
  }

  .quote-box {
    background: #fff8eb;
    border: 1px dashed #fbd38d;
    border-radius: 12px;
    padding: 8px 10px;
    display: flex;
    align-items: flex-start;
    gap: 8px;
  }

  .quote-icon {
    font-size: 14px;
  }

  .quote-text {
    font-size: 10.5px;
    line-height: 1.35;
    color: #744210;
    margin: 0;
    font-style: italic;
  }

  .action-buttons {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
    margin-top: 2px;
  }

  .action-btn {
    padding: 8px 6px;
    border-radius: 12px;
    font-size: 11px;
    font-weight: 700;
    cursor: pointer;
    border: none;
    transition: all 0.15s ease;
    display: flex;
    align-items: center;
    justify-content: center;
    font-family: inherit;
  }

  .water-btn {
    background: #e6f6ff;
    color: #0369a1;
    border: 1px solid #bae6fd;
  }

  .water-btn:hover:not(:disabled) {
    background: #bae6fd;
  }

  .water-btn:disabled {
    opacity: 0.6;
    cursor: default;
  }

  .focus-btn {
    background: #ffebe6;
    color: #c2410c;
    border: 1px solid #fed7aa;
  }

  .focus-btn:hover {
    background: #fed7aa;
  }

  .dismiss-btn {
    width: 100%;
    padding: 9px;
    border-radius: 12px;
    font-size: 12px;
    font-weight: 700;
    background: linear-gradient(135deg, #ff7aa8, #ff8fa3);
    color: white;
    border: none;
    cursor: pointer;
    box-shadow: 0 4px 12px rgba(255, 122, 168, 0.35);
    transition: all 0.15s ease;
    font-family: inherit;
    margin-top: 2px;
  }

  .dismiss-btn:hover {
    transform: translateY(-1px);
    box-shadow: 0 6px 16px rgba(255, 122, 168, 0.45);
  }

  @keyframes fadeIn {
    from { opacity: 0; }
    to { opacity: 1; }
  }

  @keyframes slideUp {
    from {
      opacity: 0;
      transform: translateY(18px) scale(0.96);
    }
    to {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
  }
</style>
