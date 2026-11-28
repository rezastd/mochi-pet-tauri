<script lang="ts">
  import { wellnessStore } from '../../lib/assistant';
  import { profileStore } from '../../lib/profile';
</script>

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
