<script lang="ts">
  import { tasksStore } from '../../lib/assistant';
  import { focusStore } from '../../lib/focus';
  import { soundscapeStore } from '../../lib/soundscape';

  let focusTaskInput = '';

  function formatMinutes(seconds: number): string {
    return String(Math.floor(seconds / 60)).padStart(2, '0');
  }

  function formatSeconds(seconds: number): string {
    return String(seconds % 60).padStart(2, '0');
  }
</script>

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

    {#if !$focusStore.isActive}
      <div class="duration-presets">
        <button class="preset-pill" class:active={$focusStore.durationMinutes === 25 && $focusStore.mode === 'work'} on:click={() => focusStore.reset(25, 'work')}>25m</button>
        <button class="preset-pill" class:active={$focusStore.durationMinutes === 50 && $focusStore.mode === 'work'} on:click={() => focusStore.reset(50, 'work')}>50m</button>
        <button class="preset-pill" class:active={$focusStore.durationMinutes === 15 && $focusStore.mode === 'work'} on:click={() => focusStore.reset(15, 'work')}>15m</button>
        <button class="preset-pill" class:active={$focusStore.mode === 'shortBreak'} on:click={() => focusStore.reset(5, 'shortBreak')}>5m Break</button>
      </div>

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
